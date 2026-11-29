/** Lecture des opérandes : nombres, caractères, registres, expressions sur les labels. */

import { REG_ALIASES, u32 } from "./isa.ts";

export class AsmError extends Error {
  /** Index (à partir de 0) de la ligne source fautive. */
  row: number | null;
  constructor(message: string, row: number | null = null) {
    super(message);
    this.name = "AsmError";
    this.row = row;
  }
}

const ESCAPES: ReadonlyMap<string, string> = new Map([["n", "\n"], ["t", "\t"], ["r", "\r"], ["0", "\0"], ["\\", "\\"], ['"', '"'], ["'", "'"]]);

export function unescape(s: string): string {
  let out = "";
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (c === "\\" && i + 1 < chars.length) {
      const n = chars[++i]!, v = ESCAPES.get(n);
      if (v === undefined) throw new AsmError(`Séquence d'échappement inconnue : \\${n}`);
      out += v;
    } else out += c;
  }
  return out;
}

const PREFIXED = /^[+-]?(0[xX](_?[0-9a-fA-F])+|0[oO](_?[0-7])+|0[bB](_?[01])+)$/;
const DECIMAL = /^[+-]?[0-9](_?[0-9])*$/;

/** Entier décimal (« 010 » vaut 10), 0x, 0o, 0b, ou caractère `'a'` ; null si ce n'est pas un nombre. */
export function parseNumber(token: string): number | null {
  const t = token.trim();
  if (t.length >= 3 && t.startsWith("'") && t.endsWith("'")) {
    const s = [...unescape(t.slice(1, -1))];
    return s.length === 1 ? s[0]!.codePointAt(0)! : null;
  }
  if (!PREFIXED.test(t) && !DECIMAL.test(t)) return null;
  const negative = t.startsWith("-");
  const v = Number(t.replace(/^[+-]/, "").replaceAll("_", ""));
  return negative && v !== 0 ? -v : v;
}

/** Comme `parseNumber`, mais refuse ce qui n'est pas un nombre. */
export function requireNumber(token: string): number {
  const v = parseNumber(token);
  if (v === null) throw new AsmError(`Valeur numérique invalide : '${token.trim()}'`);
  return v;
}

/** Découpe sur les virgules, sans couper les chaînes ni les parenthèses. */
export function splitArgs(source: string): string[] {
  const s = source.trim();
  if (!s) return [];
  const args: string[] = [];
  let cur = "", depth = 0, quote = "", escaped = false;
  for (const c of s) {
    if (quote) {
      cur += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === "," && depth === 0) {
      args.push(cur.trim());
      cur = "";
    } else {
      if (c === "(") depth++;
      else if (c === ")") depth--;
      cur += c;
    }
  }
  args.push(cur.trim());
  return args;
}

/** Accepte $t0, t0, $8, r8, $r8 (r0..r31 : numéros de registres). */
export function regNum(token: string): number {
  const t = token.trim().toLowerCase();
  const direct = REG_ALIASES.get(t);
  if (direct !== undefined) return direct;
  const bare = t.replace(/^\$+/, "");
  const named = REG_ALIASES.get(`$${bare}`);
  if (named !== undefined) return named;
  const m = /^r(\d+)$/.exec(bare);
  if (m && Number(m[1]) < 32) return Number(m[1]);
  throw new AsmError(`Registre inconnu : '${token.trim()}'`);
}

const LABEL_EXPR = /^([A-Za-z_.$][\p{L}\p{N}_.$]*)\s*(?:([+-])\s*(\S+))?$/u;

/** Nombre, `label`, `label+n`, `label-n`, ou moitié haute / basse d'une telle expression (@hi:, @lo:, @hia:, @loa:). */
export function evalExpr(token: string, labels: ReadonlyMap<string, number>): number {
  const t = token.trim();
  for (const prefix of ["@hia:", "@loa:", "@hi:", "@lo:"]) {
    if (!t.startsWith(prefix)) continue;
    const v = u32(evalExpr(t.slice(prefix.length), labels));
    if (prefix === "@hi:") return v >>> 16;
    if (prefix === "@lo:") return v & 0xffff;
    // @hia / @loa : la moitié basse est signée dans un accès mémoire, la moitié haute compense la retenue.
    if (prefix === "@hia:") return Math.floor((v + 0x8000) / 0x10000) & 0xffff;
    const lo = v & 0xffff;
    return lo >= 0x8000 ? lo - 0x10000 : lo;
  }
  const n = parseNumber(t);
  if (n !== null) return n;
  const m = LABEL_EXPR.exec(t);
  if (!m) throw new AsmError(`Expression invalide : '${t}'`);
  const base = labels.get(m[1]!);
  if (base === undefined) throw new AsmError(`Label inconnu : '${m[1]}'`);
  if (!m[2]) return base;
  const offset = parseNumber(m[3]!);
  if (offset === null) throw new AsmError(`Décalage invalide : '${m[3]}'`);
  return m[2] === "+" ? base + offset : base - offset;
}
