import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";

/**
 * Écriture courte d'une fonction de transfert dans le nom d'un bloc : « H(p) = K/(1+tau p)^2 ».
 * Le « / » principal dessine une vraie fraction, « ^ » un exposant, « _ » un indice, les lettres grecques s'écrivent
 * par leur nom (tau, omega, zeta…), « * » devient un point et « sqrt » une racine.
 */

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", lambda: "λ",
  mu: "μ", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", omega: "ω", Omega: "Ω"
};

export const prettify = (s: string): string => s
  .replace(/\\?(?<![A-Za-z])(alpha|beta|gamma|delta|Delta|epsilon|zeta|eta|theta|lambda|mu|xi|pi|rho|sigma|tau|phi|omega|Omega)(?![A-Za-z])/g, (_, n: string) => GREEK[n]!)
  .replace(/sqrt/g, "√").replace(/\*/g, "·").replace(/-/g, "−");

/** Position du premier caractère `c` hors de toute parenthèse, ou -1. */
function topLevel(s: string, c: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(" || s[i] === "{") depth++;
    else if (s[i] === ")" || s[i] === "}") depth--;
    else if (s[i] === c && depth === 0) return i;
  }
  return -1;
}

/** Retire les parenthèses qui entourent tout le texte (inutiles de part et d'autre d'une barre de fraction). */
function unwrap(s: string): string {
  const t = s.trim();
  if (!t.startsWith("(") || !t.endsWith(")")) return t;
  let depth = 0;
  for (let i = 0; i < t.length - 1; i++) {
    if (t[i] === "(") depth++;
    else if (t[i] === ")" && --depth === 0) return t;
  }
  return t.slice(1, -1).trim();
}

/** Morceau d'une ligne : `level` 0 normal, 1 exposant, -1 indice. */
export interface Run { text: string; level: -1 | 0 | 1 }

export function runs(s: string): Run[] {
  const out: Run[] = [];
  const re = /([\^_])(\{[^{}]*\}|\([^()]*\)|[−-]?[\p{L}\p{N}]+)/gu;
  let at = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > at) out.push({ text: s.slice(at, m.index), level: 0 });
    out.push({ text: m[2]!.replace(/^[{(]|[})]$/g, ""), level: m[1] === "^" ? 1 : -1 });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at), level: 0 });
  return out;
}

export interface Formula { lhs: string; num: string; den: string | null }

/**
 * Parties du nom, telles qu'écrites. Sur deux lignes : numérateur puis dénominateur (aucune parenthèse à équilibrer) ;
 * sur une ligne : coupé au « / » principal. « H(p) = » en tête reste devant la fraction.
 */
export function splitFormula(title: string): { lhs: string; num: string; den: string | null } {
  const lines = title.split("\n");
  let s = lines[0]!.trim(), lhs = "";
  const eq = topLevel(s, "=");
  if (eq >= 0) { lhs = s.slice(0, eq).trim(); s = s.slice(eq + 1).trim(); }
  if (lines.length > 1) return { lhs, num: s, den: lines.slice(1).join(" ").trim() };
  const bar = topLevel(s, "/");
  if (bar < 0) return { lhs, num: s, den: null };
  return { lhs, num: unwrap(s.slice(0, bar)), den: unwrap(s.slice(bar + 1)) };
}

/** Nom du bloc à partir des trois cases. */
export function joinFormula(lhs: string, num: string, den: string): string {
  const head = lhs.trim() ? `${lhs.trim()} = ` : "";
  return den.trim() ? `${head}${num.trim()}\n${den.trim()}` : `${head}${num.trim()}`;
}

export function parseFormula(title: string): Formula {
  const f = splitFormula(title);
  return { lhs: f.lhs ? `${prettify(f.lhs)} = ` : "", num: prettify(f.num), den: f.den === null ? null : prettify(f.den) };
}

const FONT: FontKey = "sans-semibold";
const SCRIPT = 0.68;

/**
 * Composition à la taille `size` (mm) : encombrement, et de quoi la dessiner centrée sur (cx, cy).
 */
export function layoutFormula(title: string, fonts: FontSet, size: number): {
  w: number; h: number; draw(cx: number, cy: number, color: string, k: number): { fragments: TextFragment[]; bar: [number, number, number] | null };
} {
  const f = parseFormula(title), font = fonts[FONT];
  const measure = (t: string, s: number) => (font.advance(t) / font.unitsPerEm) * s;
  const lineWidth = (t: string) => runs(t).reduce((a, r) => a + measure(r.text, r.level ? size * SCRIPT : size), 0);
  const lhs = f.lhs ? lineWidth(f.lhs) : 0;
  const nw = lineWidth(f.num), dw = f.den === null ? 0 : lineWidth(f.den);
  const frac = f.den === null ? nw : Math.max(nw, dw) + size * 0.5;
  const w = lhs + frac, h = f.den === null ? size * 1.3 : size * 2.7;
  return {
    w, h,
    draw(cx, cy, color, k) {
      const fragments: TextFragment[] = [];
      const s = size * k;
      const line = (t: string, x: number, y: number) => {
        for (const r of runs(t)) {
          const rs = r.level ? s * SCRIPT : s;
          fragments.push({ text: r.text, font: FONT, size: rs, color, x, y: y - (r.level === 1 ? s * 0.38 : r.level === -1 ? -s * 0.18 : 0) });
          x += measure(r.text, rs);
        }
      };
      const x0 = cx - (w * k) / 2, mid = cy + s * 0.34;
      if (f.lhs) line(f.lhs, x0, mid);
      const fx = x0 + lhs * k;
      if (f.den === null) { line(f.num, fx, mid); return { fragments, bar: null }; }
      line(f.num, fx + ((frac - nw) * k) / 2, cy - s * 0.42);
      line(f.den, fx + ((frac - dw) * k) / 2, cy + s * 1.02);
      return { fragments, bar: [fx, fx + frac * k, cy] };
    }
  };
}
