/** Pseudo-instructions, puis codage d'une instruction réelle en un mot de 32 bits. */

import { AsmError, evalExpr, parseNumber, regNum } from "./expr.ts";
import { code, HILO, IMM_OPS, MEM_OPS, MULDIV, R3, REGIMM, SHIFT_IMM, SHIFT_VAR, u32 } from "./isa.ts";

export interface Instr { mn: string; args: string[] }

/** Opérande mémoire `décalage($reg)`. */
const MEM_OPERAND = /^(.*)\(\s*(\$?[\p{L}\p{N}_]+)\s*\)$/u;

/** slt ou sltu, opérandes échangés ?, branchement. */
const BRANCH_PSEUDO: Readonly<Record<string, [string, boolean, string]>> = {
  blt: ["slt", false, "bne"], bgt: ["slt", true, "bne"], ble: ["slt", true, "beq"], bge: ["slt", false, "beq"],
  bltu: ["sltu", false, "bne"], bgtu: ["sltu", true, "bne"], bleu: ["sltu", true, "beq"], bgeu: ["sltu", false, "beq"]
};

function need(mn: string, args: readonly string[], n: number): void {
  if (args.length !== n) throw new AsmError(`'${mn}' attend ${n} opérande(s), ${args.length} trouvé(s)`);
}

const ins = (mn: string, ...args: string[]): Instr => ({ mn, args });

/** Les instructions réelles correspondant à une instruction écrite (elle-même si elle n'est pas une pseudo). */
export function expand(mn: string, args: string[]): Instr[] {
  const [a0 = "", a1 = "", a2 = ""] = args;
  const Z = "$zero";
  switch (mn) {
    case "nop": need(mn, args, 0); return [ins("sll", Z, Z, "0")];
    case "move": need(mn, args, 2); return [ins("addu", a0, Z, a1)];
    case "clear": need(mn, args, 1); return [ins("addu", a0, Z, Z)];
    case "not": need(mn, args, 2); return [ins("nor", a0, a1, Z)];
    case "neg":
    case "negu": need(mn, args, 2); return [ins(mn === "neg" ? "sub" : "subu", a0, Z, a1)];
    case "li": {
      need(mn, args, 2);
      const v = parseNumber(a1);
      if (v === null) throw new AsmError("li attend une valeur numérique (utilise 'la' pour un label)");
      if (v >= -32768 && v <= 32767) return [ins("addiu", a0, Z, String(v))];
      if (v >= 0 && v <= 65535) return [ins("ori", a0, Z, String(v))];
      if (v < -0x80000000 || v > 0xffffffff) throw new AsmError(`Valeur hors limites 32 bits : ${v}`);
      const u = u32(v);
      const ops = [ins("lui", a0, String(u >>> 16))];
      if (u & 0xffff) ops.push(ins("ori", a0, a0, String(u & 0xffff)));
      return ops;
    }
    case "la": need(mn, args, 2); return [ins("lui", a0, `@hi:${a1}`), ins("ori", a0, a0, `@lo:${a1}`)];
    case "b": need(mn, args, 1); return [ins("beq", Z, Z, a0)];
    case "beqz":
    case "bnez": need(mn, args, 2); return [ins(mn === "beqz" ? "beq" : "bne", a0, Z, a1)];
  }
  if (Object.hasOwn(BRANCH_PSEUDO, mn)) {
    need(mn, args, 3);
    const [slt, swap, branch] = BRANCH_PSEUDO[mn]!;
    return [ins(slt, "$at", swap ? a1 : a0, swap ? a0 : a1), ins(branch, "$at", Z, a2)];
  }
  if ((mn === "div" || mn === "rem") && args.length === 3) return [ins("div", a1, a2), ins(mn === "div" ? "mflo" : "mfhi", a0)];
  if (code(MEM_OPS, mn) !== undefined && args.length === 2) {
    const m = MEM_OPERAND.exec(a1.trim());
    // lw $t0, label  →  lui $at, haut / lw $t0, bas($at)
    if (!m) return [ins("lui", "$at", `@hia:${a1}`), ins(mn, a0, `@loa:${a1}($at)`)];
    const offset = m[1]!.trim() || "0";
    // lw $t0, label($t1)
    if (parseNumber(offset) === null) return [ins("lui", "$at", `@hia:${offset}`), ins("addu", "$at", "$at", m[2]!), ins(mn, a0, `@loa:${offset}($at)`)];
  }
  return [{ mn, args }];
}

function chk16(v: number, lo = -32768, hi = 65535): number {
  if (!(v >= lo && v <= hi)) throw new AsmError(`Immédiat hors limites (${v}) : doit être dans [${lo}, ${hi}]`);
  return v & 0xffff;
}

const encR = (rs: number, rt: number, rd: number, sa: number, fn: number, op = 0): number =>
  ((op << 26) | (rs << 21) | (rt << 16) | (rd << 11) | (sa << 6) | fn) >>> 0;
const encI = (op: number, rs: number, rt: number, imm: number): number => ((op << 26) | (rs << 21) | (rt << 16) | (imm & 0xffff)) >>> 0;

/** Mot machine d'une instruction réelle placée à l'adresse `addr`. */
export function encode(mn: string, args: readonly string[], addr: number, labels: ReadonlyMap<string, number>): number {
  const R = (i: number) => regNum(args[i]!);
  const branchOffset = (i: number): number => {
    const diff = evalExpr(args[i]!, labels) - (addr + 4);
    if (diff % 4) throw new AsmError("Cible de branchement non alignée");
    const offset = diff / 4;
    if (offset < -32768 || offset > 32767) throw new AsmError("Branchement trop éloigné");
    return offset & 0xffff;
  };
  let c: number | undefined;

  if ((c = code(R3, mn)) !== undefined) { need(mn, args, 3); return encR(R(1), R(2), R(0), 0, c); }
  if (mn === "mul") { need(mn, args, 3); return encR(R(1), R(2), R(0), 0, 0x02, 0x1c); }
  if ((c = code(SHIFT_IMM, mn)) !== undefined) {
    need(mn, args, 3);
    const sa = evalExpr(args[2]!, labels);
    if (!(sa >= 0 && sa <= 31)) throw new AsmError("Décalage hors limites (0..31)");
    return encR(0, R(1), R(0), sa, c);
  }
  if ((c = code(SHIFT_VAR, mn)) !== undefined) { need(mn, args, 3); return encR(R(2), R(1), R(0), 0, c); }
  if (mn === "jr") { need(mn, args, 1); return encR(R(0), 0, 0, 0, 0x08); }
  if (mn === "jalr") {
    if (args.length === 1) return encR(R(0), 0, 31, 0, 0x09);
    need(mn, args, 2);
    return encR(R(1), 0, R(0), 0, 0x09);
  }
  if ((c = code(MULDIV, mn)) !== undefined) { need(mn, args, 2); return encR(R(0), R(1), 0, 0, c); }
  if ((c = code(HILO, mn)) !== undefined) {
    need(mn, args, 1);
    return mn.startsWith("mf") ? encR(0, 0, R(0), 0, c) : encR(R(0), 0, 0, 0, c);
  }
  if (mn === "syscall") { need(mn, args, 0); return 0x0000000c; }
  if (mn === "break") { need(mn, args, 0); return 0x0000000d; }
  if ((c = code(IMM_OPS, mn)) !== undefined) { need(mn, args, 3); return encI(c, R(1), R(0), chk16(evalExpr(args[2]!, labels))); }
  if (mn === "lui") { need(mn, args, 2); return encI(0xf, 0, R(0), chk16(evalExpr(args[1]!, labels))); }
  if ((c = code(MEM_OPS, mn)) !== undefined) {
    need(mn, args, 2);
    const m = MEM_OPERAND.exec(args[1]!.trim());
    if (!m) throw new AsmError(`Opérande mémoire invalide : '${args[1]}' (attendu : décalage($reg))`);
    const offset = evalExpr(m[1] || "0", labels);
    return encI(c, regNum(m[2]!), R(0), chk16(offset, -32768, 32767));
  }
  if (mn === "beq" || mn === "bne") { need(mn, args, 3); return encI(mn === "beq" ? 4 : 5, R(0), R(1), branchOffset(2)); }
  if (mn === "blez" || mn === "bgtz") { need(mn, args, 2); return encI(mn === "blez" ? 6 : 7, R(0), 0, branchOffset(1)); }
  if ((c = code(REGIMM, mn)) !== undefined) { need(mn, args, 2); return encI(1, R(0), c, branchOffset(1)); }
  if (mn === "j" || mn === "jal") {
    need(mn, args, 1);
    const target = u32(evalExpr(args[0]!, labels));
    if (target % 4) throw new AsmError("Cible de saut non alignée");
    if (target >>> 28 !== u32(addr + 4) >>> 28) throw new AsmError("Cible de saut hors de la région de 256 Mo");
    return (((mn === "j" ? 2 : 3) << 26) | ((target >>> 2) & 0x3ffffff)) >>> 0;
  }
  throw new AsmError(`Instruction inconnue : '${mn}'`);
}
