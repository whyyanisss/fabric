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

/** Mise en forme mathématique : « A0 », « f0 » prennent leur indice ; « + » et « − » entre deux termes s'aèrent. */
const typeset = (s: string): string => prettify(s)
  .replace(/(?<![\p{L}\p{N}_^])(\p{L})(\p{N}+)(?![\p{L}\p{N}])/gu, "$1_$2")
  .replace(/(?<=[\p{L}\p{N})}])[ \t]*([+−])[ \t]*/gu, " $1 ");

export function parseFormula(title: string): Formula {
  const f = splitFormula(title);
  return { lhs: f.lhs ? `${typeset(f.lhs)} = ` : "", num: typeset(f.num), den: f.den === null ? null : typeset(f.den) };
}

const FONT: FontKey = "sans-semibold";
const SCRIPT = 0.68;

/** Terme d'une division : parenthèses (sans autre parenthèse dedans) ou suite de lettres avec indices et exposants. */
const ATOM = String.raw`(?:\([^()]*\)|[\p{L}\p{N}]+(?:[_^](?:\{[^{}]*\}|−?[\p{L}\p{N}]+))*)`;

/** Morceau d'une ligne : du texte, ou une division écrite dedans (« jf/f0 »), dessinée en petite fraction. */
export type Part = { text: string } | { num: string; den: string };

export function parts(s: string): Part[] {
  const out: Part[] = [];
  let at = 0;
  for (const m of s.matchAll(new RegExp(`(${ATOM})/(${ATOM})`, "gu"))) {
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    out.push({ num: unwrap(m[1]!), den: unwrap(m[2]!) });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  return out;
}

/** Taille d'une petite fraction, et ce qu'elle ajoute à la hauteur d'une ligne (au-dessus et au-dessous). */
const SMALL = 0.82, UP = 0.55, DOWN = 0.45;

/**
 * Composition à la taille `size` (mm) : encombrement, et de quoi la dessiner centrée sur (cx, cy).
 * `bars` : les traits de fraction, chacun de x1 à x2 à la hauteur y.
 */
export function layoutFormula(title: string, fonts: FontSet, size: number): {
  w: number; h: number; draw(cx: number, cy: number, color: string, k: number): { fragments: TextFragment[]; bars: [number, number, number][] };
} {
  const f = parseFormula(title), font = fonts[FONT];
  const measure = (t: string, s: number) => (font.advance(t) / font.unitsPerEm) * s;
  const textWidth = (t: string, s: number) => runs(t).reduce((a, r) => a + measure(r.text, r.level ? s * SCRIPT : s), 0);
  const fracWidth = (p: { num: string; den: string }) => Math.max(textWidth(p.num, size * SMALL), textWidth(p.den, size * SMALL)) + size * 0.3;
  const lineWidth = (t: string) => parts(t).reduce((a, p) => a + ("text" in p ? textWidth(p.text, size) : fracWidth(p)), 0);
  const nested = (t: string | null) => !!t && parts(t).some(p => "num" in p);
  const lhs = f.lhs ? lineWidth(f.lhs) : 0;
  const nw = lineWidth(f.num), dw = f.den === null ? 0 : lineWidth(f.den);
  const frac = f.den === null ? nw : Math.max(nw, dw) + size * 0.5;
  const tall = (t: string | null) => (nested(t) ? size * (UP + DOWN) : 0);
  const above = tall(f.num), below = tall(f.den);
  const w = lhs + frac;
  const h = f.den === null ? size * 1.3 + above : size * 2.7 + above + below;
  return {
    w, h,
    draw(cx, cy, color, k) {
      const fragments: TextFragment[] = [], bars: [number, number, number][] = [];
      const s = size * k;
      const text = (t: string, x: number, y: number, ts: number): number => {
        for (const r of runs(t)) {
          const rs = r.level ? ts * SCRIPT : ts;
          fragments.push({ text: r.text, font: FONT, size: rs, color, x, y: y - (r.level === 1 ? ts * 0.38 : r.level === -1 ? -ts * 0.18 : 0) });
          x += measure(r.text, rs);
        }
        return x;
      };
      const line = (t: string, x: number, y: number) => {
        for (const p of parts(t)) {
          if ("text" in p) { x = text(p.text, x, y, s); continue; }
          const width = fracWidth(p) * k, small = s * SMALL, axis = y - s * 0.34, pad = s * 0.08;
          text(p.num, x + (width - textWidth(p.num, small)) / 2, axis - small * 0.3, small);
          text(p.den, x + (width - textWidth(p.den, small)) / 2, axis + small * 0.96, small);
          bars.push([x + pad, x + width - pad, axis]);
          x += width;
        }
      };
      // La barre principale se décale pour que l'ensemble reste centré quand un seul étage est haut.
      const x0 = cx - (w * k) / 2, bar = cy + ((above - below) * k) / 2, mid = bar + s * 0.34;
      if (f.lhs) line(f.lhs, x0, mid);
      const fx = x0 + lhs * k;
      if (f.den === null) { line(f.num, fx, cy + s * 0.34); return { fragments, bars }; }
      line(f.num, fx + ((frac - nw) * k) / 2, bar - s * 0.42 - (above ? s * DOWN : 0));
      line(f.den, fx + ((frac - dw) * k) / 2, bar + s * 1.02 + (below ? s * UP : 0));
      bars.push([fx, fx + frac * k, bar]);
      return { fragments, bars };
    }
  };
}
