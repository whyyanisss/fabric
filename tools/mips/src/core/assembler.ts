/** Assembleur en deux passes : sections .text / .data, directives, labels, pseudo-instructions. */

import { encode, expand, type Instr } from "./encode.ts";
import { AsmError, evalExpr, parseNumber, requireNumber, splitArgs, unescape } from "./expr.ts";
import { DATA_BASE, TEXT_BASE, u32 } from "./isa.ts";

export interface SourceLine { label: string; op: string; params: string }

export interface Program {
  words: number[];
  data: Uint8Array;
  labels: Map<string, number>;
  /** Ligne source de chaque mot de code. */
  rows: number[];
  entry: number;
  /** Première adresse après le code. */
  textEnd: number;
}

/** Ligne source de l'instruction à l'adresse `addr`, si elle est dans le code. */
export function rowAt(program: Program, addr: number): number | undefined {
  return program.rows[(addr - TEXT_BASE) / 4];
}

const IGNORED = new Set([".globl", ".global", ".ent", ".end", ".set", ".extern", ".align"]);
const MAX_SPACE = 1 << 24, MAX_ALIGN = 16;

export function assemble(lines: readonly SourceLine[]): Program {
  const labels = new Map<string, number>();
  const text: (Instr & { row: number })[] = [];
  const data: number[] = [];
  const fixups: { offset: number; expr: string; row: number }[] = [];
  /** Labels seuls sur leur ligne, pas encore suivis d'une donnée : l'alignement de celle-ci les déplace avec elle. */
  let pending: string[] = [];
  let inData = false;

  const here = () => (inData ? DATA_BASE + data.length : TEXT_BASE + 4 * text.length);
  const align = (k: number) => {
    while (data.length % k) data.push(0);
    for (const name of pending) labels.set(name, here());
  };
  const emit = (value: number, size: number) => {
    for (let i = 0; i < size; i++) data.push((u32(value) >>> (8 * i)) & 0xff);
  };
  const inRange = (op: string, v: number, lo: number, hi: number) => {
    if (!(v >= lo && v <= hi)) throw new AsmError(`${op} hors limites : ${v}`);
    return v;
  };

  const directive = (op: string, params: string, row: number) => {
    const args = splitArgs(params);
    if (op === ".word") {
      for (const t of args) {
        const v = parseNumber(t);
        if (v === null) fixups.push({ offset: data.length, expr: t, row });
        emit(inRange(op, v ?? 0, -0x80000000, 0xffffffff), 4);
      }
    } else if (op === ".half") {
      for (const t of args) emit(inRange(op, requireNumber(t), -32768, 65535), 2);
    } else if (op === ".byte") {
      for (const t of args) emit(inRange(op, requireNumber(t), -128, 255), 1);
    } else if (op === ".ascii" || op === ".asciiz") {
      if (!args.length) throw new AsmError(`'${op}' attend une chaîne entre guillemets`);
      for (const t of args) {
        if (t.length < 2 || !t.startsWith('"') || !t.endsWith('"')) throw new AsmError(`Chaîne invalide (guillemets attendus) : ${t}`);
        for (const b of new TextEncoder().encode(unescape(t.slice(1, -1)))) data.push(b);
        if (op === ".asciiz") data.push(0);
      }
    } else if (op === ".space") {
      const n = requireNumber(params);
      if (n < 0) throw new AsmError(".space attend un nombre positif");
      if (n > MAX_SPACE) throw new AsmError(`.space trop grand (maximum ${MAX_SPACE} octets)`);
      for (let i = 0; i < n; i++) data.push(0);
    } else throw new AsmError(`Directive inconnue : '${op}'`);
  };

  lines.forEach((line, row) => {
    try {
      const label = line.label.trim(), op = line.op.trim().toLowerCase(), params = line.params.trim();
      if (inData && (op === ".word" || op === ".half")) align(op === ".word" ? 4 : 2);
      if (inData && op === ".align" && params) {
        const n = Math.max(0, requireNumber(params));
        if (n > MAX_ALIGN) throw new AsmError(`.align trop grand (maximum ${MAX_ALIGN})`);
        align(1 << n);
      }
      if (label) {
        if (labels.has(label)) throw new AsmError(`Label déjà défini : '${label}'`);
        labels.set(label, here());
        if (inData) pending.push(label);
      }
      if (!op) return;
      if (op === ".text" || op === ".data") {
        inData = op === ".data";
        pending = [];
      } else if (IGNORED.has(op)) {
        return;
      } else if (op.startsWith(".")) {
        if (!inData) throw new AsmError(`Directive '${op}' autorisée seulement dans .data`);
        directive(op, params, row);
        pending = [];
      } else {
        if (inData) throw new AsmError("Instruction dans .data : ajoute '.text' avant");
        for (const i of expand(op, splitArgs(params))) text.push({ ...i, row });
      }
    } catch (e) {
      if (e instanceof AsmError) e.row ??= row;
      throw e;
    }
  });

  if (!text.length) throw new AsmError("Aucune instruction à assembler", Math.max(0, lines.length - 1));

  const located = <T>(row: number, fn: () => T): T => {
    try { return fn(); }
    catch (e) {
      if (e instanceof AsmError) e.row = row;
      throw e;
    }
  };
  const words = text.map((i, n) => located(i.row, () => encode(i.mn, i.args, TEXT_BASE + 4 * n, labels)));
  for (const f of fixups) {
    const v = located(f.row, () => u32(evalExpr(f.expr, labels)));
    for (let i = 0; i < 4; i++) data[f.offset + i] = (v >>> (8 * i)) & 0xff;
  }

  return {
    words, data: Uint8Array.from(data), labels, rows: text.map(i => i.row),
    entry: labels.get("main") ?? TEXT_BASE, textEnd: TEXT_BASE + 4 * text.length
  };
}

/** Image hexadécimale ($readmemh) : un mot de 32 bits par ligne, données complétées à un multiple de 4 octets. */
export function hexImage(program: Program, kind: "code" | "data"): string {
  let words = program.words;
  if (kind === "data") {
    const d = program.data;
    words = Array.from({ length: Math.ceil(d.length / 4) }, (_, i) =>
      (((d[4 * i + 3] ?? 0) << 24) | ((d[4 * i + 2] ?? 0) << 16) | ((d[4 * i + 1] ?? 0) << 8) | (d[4 * i] ?? 0)) >>> 0);
  }
  return words.map(w => w.toString(16).padStart(8, "0")).join("\n") + (words.length ? "\n" : "");
}
