import Prism from "prismjs";
import "prismjs/components/prism-clike.js";
import "prismjs/components/prism-c.js";
import "prismjs/components/prism-cpp.js";
import "prismjs/components/prism-verilog.js";
import "prismjs/components/prism-vhdl.js";
import "prismjs/components/prism-python.js";
import "prismjs/components/prism-tcl.js";
import "prismjs/components/prism-nasm.js";
import type { SpecObject } from "../model/types.ts";
import { fallbackFont, fontEpoch, type FontKey, type FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { BLOCK_STYLES, CODE_BLOCK, PT_MM } from "../text/styles.ts";
import { roundRect } from "../geometry/paths.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import { expandTabs, tabWidth } from "./indent.ts";

// Assembleur : celui de Prism (x86), étendu au MIPS32 — registres `r8`, `$8` et `$t0` d'une même couleur, `#` commente.
Prism.languages.nasm = Prism.languages.extend("nasm", {
  comment: /(?:[;#]|\/\/).*$/m,
  register: [
    /\$(?:zero|at|v[01]|a[0-3]|t\d|s[0-8]|k[01]|gp|sp|fp|ra|[12]?\d|3[01])\b/i,
    /\b(?:r(?:[12]?\d|3[01])|st\d|[xyz]mm\d\d?|[cdt]r\d|r\d\d?[bwd]?|[er]?[abcd]x|[abcd][hl]|[er]?(?:bp|di|si|sp)|[cdefgs]s)\b/i
  ]
});

/**
 * Blocs de code (jalon J10) : coloration syntaxique par Prism (Verilog/SystemVerilog, VHDL, C, C++, Python, Tcl,
 * assembleur), en IBM Plex Mono, numéros de ligne en option. Les jetons deviennent des fragments de texte colorés :
 * le code reste du texte sélectionnable dans le PDF et l'export SVG.
 *
 * Les lignes trop longues sont coupées au caractère (police à chasse fixe), la suite étant décalée d'un retrait :
 * jamais de texte qui déborde du bloc. La hauteur suit le nombre de lignes affichées.
 */

export const LANGUAGES: [string, string][] = [
  ["verilog", "Verilog / SystemVerilog"], ["vhdl", "VHDL"], ["c", "C"], ["cpp", "C++"], ["python", "Python"], ["tcl", "Tcl"], ["nasm", "Assembleur"], ["plain", "Texte brut"]
];

export interface CodeProps {
  language: string;
  source: string;
  lineNumbers?: boolean;
  /** Assembleur, C et C++ : remis en colonnes à la validation (sauf false). */
  autoFormat?: boolean;
  /** Corps en points (8,5 par défaut). */
  size?: number;
}

export const codeProps = (o: { props: Record<string, unknown> }): CodeProps => o.props as unknown as CodeProps;
export const DEFAULT_CODE_SIZE = BLOCK_STYLES.code.size;
const LINE = BLOCK_STYLES.code.lineHeight, PAD = CODE_BLOCK.pad;

/** Thème clair (inspiré de GitHub Light), lisible à l'impression. */
const COLORS: Record<string, string> = {
  comment: "#6E7781", prolog: "#6E7781", doctype: "#6E7781",
  keyword: "#CF222E", important: "#CF222E", rule: "#CF222E",
  string: "#0A3069", char: "#0A3069", "attr-value": "#0A3069", regex: "#0A3069",
  number: "#0550AE", boolean: "#0550AE", constant: "#0550AE", property: "#0550AE", symbol: "#0550AE",
  function: "#8250DF", "class-name": "#953800", builtin: "#953800", directive: "#8250DF", macro: "#8250DF", property_access: "#8250DF",
  register: "#953800", operator: "#24292F", punctuation: "#57606A", variable: "#953800", tag: "#116329", "attr-name": "#0550AE"
};
const TEXT = BLOCK_STYLES.code.color, NUMBER = CODE_BLOCK.number;

/** Aspect d'un jeton dans l'éditeur de texte. */
export const tokenStyle = (type: string): string => `color:${COLORS[type] ?? TEXT}${type === "comment" ? ";font-style:italic" : ""}`;

/** Jetons Prism aplatis : [texte, type] (le type d'un jeton imbriqué hérite de celui de son parent). */
export function tokens(source: string, language: string): { text: string; type: string | null }[] {
  const grammar = language !== "plain" ? Prism.languages[language] : undefined;
  if (!grammar) return [{ text: source, type: null }];
  const out: { text: string; type: string | null }[] = [];
  const walk = (t: string | Prism.Token | (string | Prism.Token)[], type: string | null) => {
    if (typeof t === "string") { if (t) out.push({ text: t, type }); return; }
    if (Array.isArray(t)) { for (const x of t) walk(x, type); return; }
    walk(t.content as never, COLORS[t.type] ? t.type : type);
  };
  walk(Prism.tokenize(source, grammar), null);
  return out;
}

/** Langage d'un bloc de code dans un texte (« ```sv », « ```py »…) : celui de la liste, ou texte brut. */
const ALIASES: Record<string, string> = { sv: "verilog", systemverilog: "verilog", v: "verilog", vhd: "vhdl", h: "c", "c++": "cpp", hpp: "cpp", py: "python", asm: "nasm", mips: "nasm", s: "nasm" };
export const codeLanguage = (name: unknown): string => {
  const n = String(name ?? "").toLowerCase(), l = ALIASES[n] ?? n;
  return LANGUAGES.some(([k]) => k === l) ? l : "plain";
};

/** Réglages d'un bloc de code écrit dans un texte : ceux du bloc de code, avec le même sens. */
export const textCode = (attrs: Record<string, unknown> | undefined | null, source: string): CodeProps => ({
  language: codeLanguage(attrs?.language), source,
  ...(attrs?.lineNumbers === true ? { lineNumbers: true } : {}), ...(attrs?.autoFormat === false ? { autoFormat: false } : {}),
  ...(typeof attrs?.size === "number" ? { size: attrs.size } : {})
});

/** Morceau d'une couleur, à la colonne `col` de sa ligne affichée. */
export interface CodeRun { text: string; col: number; italic: boolean; color: string }
/** Code découpé en lignes affichées : la même grille pour l'objet, le texte et l'éditeur. */
export interface CodeGrid {
  /** Corps, hauteur de ligne, largeur d'un caractère et gouttière des numéros (mm). */
  size: number; line: number; cw: number; gutter: number;
  cols: number;
  /** `no` : numéro de la ligne du source qui commence là. */
  rows: { no: number | null; runs: CodeRun[] }[];
}

/** Retrait de la suite d'une ligne trop longue (caractères). */
export const WRAP_INDENT = 2;

export function codeGrid(p: CodeProps, w: number, fonts: FontSet): CodeGrid {
  const size = (p.size ?? DEFAULT_CODE_SIZE) * PT_MM, m = fonts["mono-regular"];
  const cw = (m.advance("0") / m.unitsPerEm) * size;
  const srcLines = p.source.split("\n").map(l => expandTabs(l, tabWidth(p.language)));
  const gutter = p.lineNumbers ? (String(srcLines.length).length + 1.5) * cw : 0;
  const cols = Math.max(8, Math.floor((w - 2 * PAD - gutter) / cw + 1e-6));
  // Jetons ligne par ligne (les jetons multilignes — commentaires de bloc — sont découpés aux retours).
  const perLine: { text: string; type: string | null }[][] = [[]];
  for (const t of tokens(srcLines.join("\n"), p.language)) {
    t.text.split("\n").forEach((s, i) => { if (i > 0) perLine.push([]); if (s) perLine[perLine.length - 1]!.push({ text: s, type: t.type }); });
  }
  const rows: CodeGrid["rows"] = [];
  perLine.forEach((ln, li) => {
    let col = 0, runs: CodeRun[] = [];
    rows.push({ no: li + 1, runs });
    for (const t of ln) {
      let s = t.text;
      while (s.length) {
        if (col >= cols) { rows.push({ no: null, runs: (runs = []) }); col = WRAP_INDENT; } // suite de ligne, en retrait
        const take = s.slice(0, cols - col);
        runs.push({ text: take, col, italic: t.type === "comment", color: (t.type && COLORS[t.type]) ?? TEXT });
        col += take.length;
        s = s.slice(take.length);
      }
    }
  });
  return { size, line: size * LINE, cw, gutter, cols, rows };
}

/** Textes d'une grille ; `base` : ligne de base de chaque ligne affichée, `x0` : bord gauche du bloc. */
export function gridFragments(g: CodeGrid, fonts: FontSet, base: (row: number) => number, x0 = 0): TextFragment[] {
  const out: TextFragment[] = [];
  g.rows.forEach((row, r) => {
    const y = base(r);
    if (g.gutter && row.no !== null) {
      const n = String(row.no);
      out.push({ text: n, font: "mono-regular", size: g.size, color: NUMBER, x: x0 + PAD + g.gutter - (n.length + 1) * g.cw, y });
    }
    for (const c of row.runs) {
      const own: FontKey = c.italic ? "mono-italic" : "mono-regular";
      let col = c.col, frag: TextFragment | null = null;
      for (const ch of c.text) {
        // Caractère absent de la police (grec…) : police de secours, seul dans sa colonne pour que la suite reste alignée.
        const font = fallbackFont(own, ch.codePointAt(0)!, fonts);
        if (frag && font === own) frag.text += ch;
        else {
          const f: TextFragment = { text: ch, font, size: g.size, color: c.color, x: x0 + PAD + g.gutter + col * g.cw, y };
          out.push(f);
          frag = font === own ? f : null;
        }
        col += ch.length;
      }
    }
  });
  return out;
}

/** Abscisse du filet entre les numéros et le code. */
export const gutterX = (g: CodeGrid): number => PAD + g.gutter - g.cw * 0.6;

export interface CodeLayout {
  height: number;
  fragments: TextFragment[];
  /** Hauteur de ligne (mm) et nombre de lignes affichées. */
  line: number;
  lines: number;
}

const memo = new WeakMap<object, { w: number; epoch: number; layout: CodeLayout }>();

/** Mise en page : coupure au caractère, gouttière des numéros de ligne, fragments par couleur. */
export function layoutCode(o: { props: Record<string, unknown>; w: number }, fonts: FontSet): CodeLayout {
  const hit = memo.get(o.props);
  if (hit && hit.w === o.w && hit.epoch === fontEpoch.n) return hit.layout;
  const g = codeGrid(codeProps(o), o.w, fonts), m = fonts["mono-regular"];
  const ascent = (m.ascent / m.unitsPerEm) * g.size, descent = (m.descent / m.unitsPerEm) * g.size;
  const fragments = gridFragments(g, fonts, r => PAD + r * g.line + (g.line - (ascent + descent)) / 2 + ascent);
  const layout = { height: PAD * 2 + g.rows.length * g.line, fragments, line: g.line, lines: g.rows.length };
  memo.set(o.props, { w: o.w, epoch: fontEpoch.n, layout });
  return layout;
}

export function fitCode(o: SpecObject, fonts: FontSet): void {
  o.h = Math.round(layoutCode(o, fonts).height * 1e4) / 1e4;
}

export function codeScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const l = layoutCode(o, fonts), p = codeProps(o);
  const h = l.height, f = (n: number) => +n.toFixed(3);
  const paths: ScenePath[] = [{ d: roundRect(0, 0, o.w, h, CODE_BLOCK.radius), fill: CODE_BLOCK.background, fillOpacity: 1, stroke: CODE_BLOCK.border, width: CODE_BLOCK.borderWidth, dash: null, cap: "butt", opacity: 1 }];
  if (p.lineNumbers) {
    const gx = gutterX(codeGrid(p, o.w, fonts));
    paths.push({ d: `M${f(gx)} 0.6L${f(gx)} ${f(h - 0.6)}`, fill: null, fillOpacity: 1, stroke: CODE_BLOCK.border, width: CODE_BLOCK.rule, dash: null, cap: "butt", opacity: 1 });
  }
  return { paths, fragments: l.fragments };
}

export function validateCode(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (typeof p.source !== "string") e.push(`${path}.props.source : texte attendu`);
  if (!LANGUAGES.some(([k]) => k === p.language)) e.push(`${path}.props.language : langage inconnu « ${String(p.language)} »`);
  if (p.lineNumbers !== undefined && typeof p.lineNumbers !== "boolean") e.push(`${path}.props.lineNumbers : booléen attendu`);
  if (p.autoFormat !== undefined && typeof p.autoFormat !== "boolean") e.push(`${path}.props.autoFormat : booléen attendu`);
  if (p.size !== undefined && (typeof p.size !== "number" || p.size < 5 || p.size > 20)) e.push(`${path}.props.size : corps de 5 à 20 pt attendu`);
  return e;
}

/** Exemple de départ (Verilog) d'un nouveau bloc de code. */
export const SAMPLE_CODE = `// Registre à décalage, chargement parallèle
module shift_reg #(parameter W = 8) (
  input  wire         clk, rst_n, load,
  input  wire [W-1:0] d,
  output reg          q
);
  reg [W-1:0] r;
  always @(posedge clk or negedge rst_n)
    if (!rst_n)    r <= 0;
    else if (load) r <= d;
    else           r <= r >> 1;
  assign q = r[0];
endmodule`;
