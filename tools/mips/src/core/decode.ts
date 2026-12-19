/** Lecture d'un mot machine : son écriture assembleur et les registres qu'il lit et écrit (pour le pipeline). */

import { hex8, HILO, IMM_OPS, MEM_OPS, MULDIV, R3, REGIMM, SHIFT_IMM, SHIFT_VAR } from "./isa.ts";

/** Étage au début duquel la valeur lue doit être disponible. */
export type UseStage = "DEC" | "EXE";

export interface Decoded {
  /** Écriture assembleur, registres en r0..r31. */
  text: string;
  reads: { reg: number; stage: UseStage }[];
  /** Registre écrit (jamais r0). */
  write: number | null;
  /** La valeur écrite n'est connue qu'après le (dernier) étage MEM. */
  load: boolean;
  /** Accès à la mémoire des données (chargement ou rangement). */
  memory?: boolean;
  /** Branchement ou saut (pour le delay slot du superscalaire). */
  branch?: boolean;
}

const byCode = (table: Readonly<Record<string, number>>) => new Map(Object.entries(table).map(([mn, c]) => [c, mn]));
const R3_BY = byCode(R3), SHIFT_IMM_BY = byCode(SHIFT_IMM), SHIFT_VAR_BY = byCode(SHIFT_VAR), MULDIV_BY = byCode(MULDIV);
const HILO_BY = byCode(HILO), IMM_BY = byCode(IMM_OPS), MEM_BY = byCode(MEM_OPS), REGIMM_BY = byCode(REGIMM);

/** Registre écrit par un appel système, et registres lus, selon son numéro. */
const SYSCALL_ARGS: Readonly<Record<number, number[]>> = { 1: [4], 4: [4], 8: [4, 5], 11: [4], 17: [4], 34: [4], 35: [4], 36: [4] };

export function decode(w: number, pc: number, options: { v0?: number; label?: (addr: number) => string | undefined } = {}): Decoded {
  const op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31;
  const sa = (w >>> 6) & 31, fn = w & 63, imm = w & 0xffff, simm = (w << 16) >> 16;
  const r = (n: number) => `r${n}`;
  const target = (addr: number) => options.label?.(addr) ?? `0x${hex8(addr)}`;
  const make = (text: string, reads: number[] = [], write: number | null = null, stage: UseStage = "EXE", load = false): Decoded =>
    ({ text, reads: [...new Set(reads)].filter(n => n).map(reg => ({ reg, stage })), write: write || null, load });
  const unknown = () => make(`.word 0x${hex8(w)}`);
  let mn: string | undefined;
  const jump = (d: Decoded): Decoded => ({ ...d, branch: true });

  if (op === 0) {
    if (w === 0) return make("nop");
    if ((mn = R3_BY.get(fn))) return make(`${mn} ${r(rd)}, ${r(rs)}, ${r(rt)}`, [rs, rt], rd);
    if ((mn = SHIFT_IMM_BY.get(fn))) return make(`${mn} ${r(rd)}, ${r(rt)}, ${sa}`, [rt], rd);
    if ((mn = SHIFT_VAR_BY.get(fn))) return make(`${mn} ${r(rd)}, ${r(rt)}, ${r(rs)}`, [rt, rs], rd);
    if ((mn = MULDIV_BY.get(fn))) return make(`${mn} ${r(rs)}, ${r(rt)}`, [rs, rt]);
    if ((mn = HILO_BY.get(fn))) return mn.startsWith("mf") ? make(`${mn} ${r(rd)}`, [], rd) : make(`${mn} ${r(rs)}`, [rs]);
    if (fn === 0x08) return jump(make(`jr ${r(rs)}`, [rs], null, "DEC"));
    if (fn === 0x09) return jump(make(rd === 31 ? `jalr ${r(rs)}` : `jalr ${r(rd)}, ${r(rs)}`, [rs], rd, "DEC"));
    if (fn === 0x0c) {
      const v0 = options.v0 ?? 0;
      return make("syscall", [2, ...(SYSCALL_ARGS[v0] ?? [])], v0 === 5 || v0 === 12 ? 2 : null);
    }
    if (fn === 0x0d) return make("break");
    return unknown();
  }
  if (op === 0x1c && fn === 0x02) return make(`mul ${r(rd)}, ${r(rs)}, ${r(rt)}`, [rs, rt], rd);
  if (op === 1) {
    if (!(mn = REGIMM_BY.get(rt))) return unknown();
    return jump(make(`${mn} ${r(rs)}, ${target((pc + 4 + simm * 4) >>> 0)}`, [rs], rt >= 16 ? 31 : null, "DEC"));
  }
  if (op === 2 || op === 3) {
    const addr = ((((pc + 4) & 0xf0000000) >>> 0) + (w & 0x3ffffff) * 4) >>> 0;
    return jump(make(`${op === 2 ? "j" : "jal"} ${target(addr)}`, [], op === 3 ? 31 : null));
  }
  if (op >= 4 && op <= 7) {
    const to = target((pc + 4 + simm * 4) >>> 0);
    if (op <= 5) return jump(make(`${op === 4 ? "beq" : "bne"} ${r(rs)}, ${r(rt)}, ${to}`, [rs, rt], null, "DEC"));
    return jump(make(`${op === 6 ? "blez" : "bgtz"} ${r(rs)}, ${to}`, [rs], null, "DEC"));
  }
  if (op === 0xf) return make(`lui ${r(rt)}, 0x${imm.toString(16).padStart(4, "0")}`, [], rt);
  if ((mn = IMM_BY.get(op))) {
    const value = op >= 0xc ? `0x${imm.toString(16).padStart(4, "0")}` : String(simm);
    return make(`${mn} ${r(rt)}, ${r(rs)}, ${value}`, [rs], rt);
  }
  if ((mn = MEM_BY.get(op))) {
    const text = `${mn} ${r(rt)}, ${simm}(${r(rs)})`;
    return { ...(mn.startsWith("s") ? make(text, [rs, rt]) : make(text, [rs], rt, "EXE", true)), memory: true };
  }
  return unknown();
}
