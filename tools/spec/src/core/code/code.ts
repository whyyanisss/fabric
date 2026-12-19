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
import { fontEpoch, type FontKey, type FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM } from "../text/styles.ts";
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
export const DEFAULT_CODE_SIZE = 8.5;
const LINE = 1.45, PAD = 2;

/** Thème clair (inspiré de GitHub Light), lisible à l'impression. */
const COLORS: Record<string, string> = {
  comment: "#6E7781", prolog: "#6E7781", doctype: "#6E7781",
  keyword: "#CF222E", important: "#CF222E", rule: "#CF222E",
  string: "#0A3069", char: "#0A3069", "attr-value": "#0A3069", regex: "#0A3069",
  number: "#0550AE", boolean: "#0550AE", constant: "#0550AE", property: "#0550AE", symbol: "#0550AE",
  function: "#8250DF", "class-name": "#953800", builtin: "#953800", directive: "#8250DF", macro: "#8250DF", property_access: "#8250DF",
  register: "#953800", operator: "#24292F", punctuation: "#57606A", variable: "#953800", tag: "#116329", "attr-name": "#0550AE"
};
const TEXT = "#1F2937";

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
  const p = codeProps(o), size = (p.size ?? DEFAULT_CODE_SIZE) * PT_MM;
  const font: FontKey = "mono-regular", m = fonts[font];
  const cw = (m.advance("0") / m.unitsPerEm) * size, line = size * LINE;
  const ascent = (m.ascent / m.unitsPerEm) * size, descent = (m.descent / m.unitsPerEm) * size;
  const srcLines = p.source.split("\n").map(l => expandTabs(l, tabWidth(p.language)));
  const gutter = p.lineNumbers ? (String(srcLines.length).length + 1.5) * cw : 0;
  const cols = Math.max(8, Math.floor((o.w - 2 * PAD - gutter) / cw));
  const fragments: TextFragment[] = [];
  let row = 0;
  const base = (r: number) => PAD + r * line + (line - (ascent + descent)) / 2 + ascent;
  // Jetons ligne par ligne (les jetons multilignes — commentaires de bloc — sont découpés aux retours).
  const toks = tokens(srcLines.join("\n"), p.language);
  const perLine: { text: string; type: string | null }[][] = [[]];
  for (const t of toks) {
    const parts = t.text.split("\n");
    parts.forEach((s, i) => { if (i > 0) perLine.push([]); if (s) perLine[perLine.length - 1]!.push({ text: s, type: t.type }); });
  }
  perLine.forEach((ln, li) => {
    if (p.lineNumbers) {
      const n = String(li + 1);
      fragments.push({ text: n, font, size, color: "#9CA3AF", x: PAD + gutter - (n.length + 1) * cw, y: base(row) });
    }
    let col = 0;
    const indent = 2;
    for (const t of ln) {
      let s = t.text;
      while (s.length) {
        if (col >= cols) { row++; col = indent; } // suite de ligne, en retrait
        const take = s.slice(0, cols - col);
        const italic = t.type === "comment";
        fragments.push({ text: take, font: italic ? "mono-italic" : font, size, color: (t.type && COLORS[t.type]) ?? TEXT, x: PAD + gutter + col * cw, y: base(row) });
        col += take.length;
        s = s.slice(take.length);
      }
    }
    row++;
  });
  const layout = { height: PAD * 2 + row * line, fragments, line, lines: row };
  memo.set(o.props, { w: o.w, epoch: fontEpoch.n, layout });
  return layout;
}

export function fitCode(o: SpecObject, fonts: FontSet): void {
  o.h = Math.round(layoutCode(o, fonts).height * 1e4) / 1e4;
}

export function codeScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const l = layoutCode(o, fonts), p = codeProps(o);
  const r = 1, w = o.w, h = l.height, k = 0.5522847498 * r, f = (n: number) => +n.toFixed(3);
  const box = `M${r} 0L${f(w - r)} 0C${f(w - r + k)} 0 ${f(w)} ${f(r - k)} ${f(w)} ${r}L${f(w)} ${f(h - r)}C${f(w)} ${f(h - r + k)} ${f(w - r + k)} ${f(h)} ${f(w - r)} ${f(h)}L${r} ${f(h)}C${f(r - k)} ${f(h)} 0 ${f(h - r + k)} 0 ${f(h - r)}L0 ${r}C0 ${f(r - k)} ${f(r - k)} 0 ${r} 0Z`;
  const paths: ScenePath[] = [{ d: box, fill: "#F6F8FA", fillOpacity: 1, stroke: "#D0D7DE", width: 0.25, dash: null, cap: "butt", opacity: 1 }];
  if (p.lineNumbers) {
    const m = fonts["mono-regular"], cw = (m.advance("0") / m.unitsPerEm) * (p.size ?? DEFAULT_CODE_SIZE) * PT_MM;
    const gx = PAD + (String(p.source.split("\n").length).length + 1.5) * cw - cw * 0.6;
    paths.push({ d: `M${f(gx)} 0.6L${f(gx)} ${f(h - 0.6)}`, fill: null, fillOpacity: 1, stroke: "#D0D7DE", width: 0.18, dash: null, cap: "butt", opacity: 1 });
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
