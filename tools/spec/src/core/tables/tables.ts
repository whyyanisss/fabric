import { roundRect } from "../geometry/paths.ts";
import { textScale } from "../text/styles.ts";
import type { Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import { fontEpoch, type FontSet } from "../text/fonts.ts";
import { layoutRichText, mathPaths, scaleLayout, type TextFragment, type TextLayout } from "../text/layout.ts";
import { plainDoc, plainText, validateRichText, type RtDoc } from "../text/richtext.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import { ink } from "../blocks/blocks.ts";

/**
 * Tableaux techniques (jalon J8).
 *
 * - Colonnes à largeur fixe (mm) ; hauteur des lignes AUTOMATIQUE (contenu le plus haut, au moins 6 mm).
 * - Chaque cellule contient du TEXTE RICHE (même moteur que les zones de texte : gras, code, listes…), mis en page
 *   en corps réduit (9 pt au lieu de 10,5 pt) : la mise en page est faite à la largeur / k, puis réduite de k. L'éditeur
 *   de cellule applique la même réduction : retours à la ligne identiques à l'écran, en édition et dans le PDF.
 * - Présentation par défaut « à filets » (booktabs de LaTeX) : filet épais en haut et en bas, filet fin sous l'en-tête et
 *   sous chaque groupe de colonnes, ni fond ni trait vertical, nombres alignés à droite. Sinon une grille : en-tête sur
 *   fond, zébrage, bordures (toutes, horizontales, extérieures, aucune).
 * - Fusions de cellules, fond et alignement par cellule.
 *
 * Toutes les opérations renvoient de NOUVELLES propriétés (jamais de mutation) : cache de rendu et historique.
 */

export type Align = "left" | "center" | "right";
export type Borders = "booktabs" | "all" | "horizontal" | "outer" | "none";

export interface Cell {
  text: RtDoc;
  align?: Align;
  /** Fond propre à la cellule (sinon : en-tête, zébrage ou rien). */
  fill?: string;
}

export interface Merge { r: number; c: number; rs: number; cs: number }

export interface TableProps {
  /** Largeurs des colonnes (mm). */
  cols: number[];
  /** Lignes × colonnes. Une cellule couverte par une fusion garde son contenu (rendu en cas de scission). */
  cells: Cell[][];
  merges?: Merge[];
  /** Lignes d'en-tête, titre compris. */
  headerRows: number;
  /** Lignes de titre, au-dessus du filet du haut, et de notes (source…), sous celui du bas : une case sur toute la largeur. */
  titleRows?: number;
  noteRows?: number;
  borders: Borders;
  /**
   * Traits choisis un à un (remplace `borders` quand présent) : contour, lignes horizontales et verticales
   * intérieures. Le filet sous l'en-tête suit le contour ou les horizontales.
   */
  rules?: Rules;
  zebra?: boolean;
  /**
   * Suite sur les pages suivantes (J12) : la partie qui dépasse la marge du bas continue en haut des pages suivantes,
   * lignes d'en-tête répétées. `breaks` (calculé) : première ligne de chaque suite.
   */
  split?: boolean;
  breaks?: number[];
  /** Interne (suites) : décalage du zébrage, pour qu'une suite reprenne l'alternance là où elle s'est arrêtée. */
  zebraFrom?: number;
  /** Modèle d'origine (information). */
  template?: string;
}

/** Présentation à filets ; des traits choisis un à un (`rules`) l'emportent. */
export const isBooktabs = (p: Pick<TableProps, "borders" | "rules">): boolean => p.borders === "booktabs" && !p.rules;

/** Lignes du tableau proprement dit, entre les filets : [première, après la dernière). */
export const gridSpan = (p: Pick<TableProps, "cells" | "titleRows" | "noteRows">): [number, number] => [p.titleRows ?? 0, p.cells.length - (p.noteRows ?? 0)];

export interface Rules { outer: boolean; h: boolean; v: boolean }

/** Traits d'un tableau : réglage `rules`, sinon l'ancien `borders` (le contour « horizontales » n'a que haut et bas). */
export function rulesOf(p: Pick<TableProps, "borders" | "rules">): Rules & { sides: boolean } {
  if (p.rules) return { ...p.rules, sides: p.rules.outer };
  switch (p.borders) {
    case "all": return { outer: true, h: true, v: true, sides: true };
    case "booktabs": return { outer: true, h: false, v: false, sides: false };
    case "horizontal": return { outer: true, h: true, v: false, sides: false };
    case "outer": return { outer: true, h: false, v: false, sides: true };
    default: return { outer: false, h: false, v: false, sides: false };
  }
}

export interface TableStyle {
  headerFill: string;
  headerText: string;
  borderColor: string;
  zebraFill: string;
  textColor: string;
  /** Épaisseur des traits intérieurs (mm) ; contour × 1,25, filet d'en-tête × 1,5. */
  borderWidth?: number;
}

/** Par défaut : en-tête gris clair, texte foncé, filets gris (aucun trait noir). */
export const DEFAULT_TABLE_STYLE: TableStyle = { headerFill: "#E5E7EB", headerText: "#111827", borderColor: "#94A3B8", zebraFill: "#F3F4F6", textColor: "#1F2937" };

/** Réduction du texte des cellules : 9 pt pour un corps de 10,5 pt. */
export const CELL_SCALE = 9 / 10.5;
export const PAD_X = 1.6;
export const PAD_Y = 1.1;
export const MIN_ROW = 6;
export const MIN_COL = 5;

const f = (n: number) => +n.toFixed(3);
const COLOR = /^#[0-9a-fA-F]{6}$/;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export const tableProps = (o: { props: Record<string, unknown> }): TableProps => o.props as unknown as TableProps;
/** À filets : traits foncés, en-tête sans fond (une couleur choisie reste). */
const BOOKTABS_STYLE: Partial<TableStyle> = { headerFill: "#FFFFFF", borderColor: "#111827" };

export function tableStyle(o: { props: Record<string, unknown>; style: Record<string, unknown> }): TableStyle {
  const st = { ...DEFAULT_TABLE_STYLE, ...(isBooktabs(tableProps(o)) ? BOOKTABS_STYLE : {}), ...(o.style as Partial<TableStyle>) };
  // Texte d'en-tête non choisi : contraste automatique avec la couleur d'en-tête (blanc sur un en-tête foncé).
  if (o.style.headerText === undefined) st.headerText = ink(st.headerFill);
  return st;
}
export const tableWidth = (p: TableProps) => r4(p.cols.reduce((a, b) => a + b, 0));

/* ---------- Fusions ---------- */

/** Fusion qui couvre la cellule (r, c), s'il y en a une. */
export function mergeAt(p: TableProps, r: number, c: number): Merge | undefined {
  return p.merges?.find(m => r >= m.r && r < m.r + m.rs && c >= m.c && c < m.c + m.cs);
}

/** Cellule « maîtresse » (coin haut-gauche de la fusion) d'une cellule. */
export function anchorOf(p: TableProps, r: number, c: number): { r: number; c: number; rs: number; cs: number } {
  const m = mergeAt(p, r, c);
  return m ? { ...m } : { r, c, rs: 1, cs: 1 };
}

/* ---------- Présentation à filets ---------- */

/** Nombre, avec signe, monnaie ou unité courte : « 647 », « $447,000.00 », « 3,3 V », « 12 % ». */
const NUMBER = /^[-+±−]?\s?[$€£]?\s?\d[\d\s.,]*\s?(?:%|[a-zµΩ€$°]{1,3})?$/iu;
const alignMemo = new WeakMap<Cell[][], { head: number; aligns: Align[] }>();

/** Alignement de chaque colonne quand la case n'en a pas : à droite si le corps n'a que des nombres (sauf la première). */
export function columnAligns(p: TableProps): Align[] {
  const hit = alignMemo.get(p.cells);
  if (hit?.head === p.headerRows) return hit.aligns;
  const aligns = p.cols.map((_, c): Align => {
    const vals = c ? p.cells.slice(p.headerRows, gridSpan(p)[1]).map(r => plainText(r[c]?.text ?? plainDoc()).trim()).filter(Boolean) : [];
    return vals.length && vals.every(v => NUMBER.test(v)) ? "right" : "left";
  });
  alignMemo.set(p.cells, { head: p.headerRows, aligns });
  return aligns;
}

/** Passe un tableau « à filets » : la grille, le zébrage et le gras d'un en-tête tout en gras s'en vont. */
export function toBooktabs(p: TableProps): TableProps {
  const { rules: _r, zebra: _z, ...rest } = p, q: TableProps = { ...rest, borders: "booktabs" };
  const n = q.cells[0]?.length ?? 0;
  if (!q.headerRows || !n) return q;
  const heads = q.cells.slice(q.titleRows ?? 0, q.headerRows);
  if (!heads.length) return q;
  type N = { type: string; marks?: { type: string }[]; content?: N[] };
  const bold = (x: N): boolean => (x.type === "text" ? !!x.marks?.some(m => m.type === "strong") : (x.content ?? []).every(bold));
  return heads.every(r => r.every(c => bold(c.text as unknown as N))) ? formatCells(q, q.titleRows ?? 0, 0, q.headerRows - 1, n - 1, { op: "toggle", mark: "strong" }) : q;
}

/** Retour à la grille complète. */
export function toGrid(p: TableProps): TableProps {
  const { rules: _r, ...rest } = p;
  return { ...rest, borders: "all" };
}

/* ---------- Mise en page ---------- */

export interface CellBox {
  r: number;
  c: number;
  rs: number;
  cs: number;
  /** Boîte de la cellule (repère du tableau). */
  x: number;
  y: number;
  w: number;
  h: number;
  header: boolean;
  /** Titre ou note : hors des filets. */
  outside: boolean;
  /** Marges du texte, à gauche et à droite (nulles au bord d'un tableau à filets : le texte s'aligne sur eux). */
  padL: number;
  padR: number;
  /** Texte mis en page (déjà réduit), à placer en (x + padL, y + dy). */
  layout: TextLayout;
  dy: number;
  align: Align;
}

export interface TableLayout {
  /** Abscisses des bords de colonnes (n + 1 valeurs) et ordonnées des bords de lignes (m + 1). */
  xs: number[];
  ys: number[];
  cells: CellBox[];
  width: number;
  height: number;
}

/** Texte d'une cellule mis en page à la largeur utile `w` (mm), réduit de CELL_SCALE. */
export function layoutCell(text: RtDoc, w: number, fonts: FontSet, align: Align, color: string, scale = 1): TextLayout {
  const k = CELL_SCALE * scale;
  const l = layoutRichText(text, Math.max(1, w / k), fonts, { align, color });
  return { ...scaleLayout(l, k), width: w };
}

/** Mise en page mémorisée par objet de propriétés (remplacé à chaque modification, jamais muté). */
const memo = new WeakMap<object, { style: unknown; epoch: number; layout: TableLayout }>();

export function layoutTable(o: { props: Record<string, unknown>; style: Record<string, unknown> }, fonts: FontSet): TableLayout {
  const hit = memo.get(o.props);
  if (hit && hit.style === o.style && hit.epoch === fontEpoch.n) return hit.layout;
  const p = tableProps(o), st = tableStyle(o);
  const rows = p.cells.length, xs = [0];
  for (const w of p.cols) xs.push(r4(xs[xs.length - 1]! + w));
  const book = isBooktabs(p), [top, end0] = gridSpan(p), out = (r: number) => r < top || r >= end0;
  const minH = (r: number) => (out(r) || (book && r >= p.headerRows) ? 5 : MIN_ROW), padY = (r: number) => (out(r) ? 0.8 : book && r >= p.headerRows ? 0.5 : PAD_Y);
  const heights: number[] = p.cells.map((_, r) => minH(r)), auto = book ? columnAligns(p) : [];
  const boxes: Omit<CellBox, "y" | "h" | "dy">[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < p.cols.length; c++) {
      const a = anchorOf(p, r, c);
      if (a.r !== r || a.c !== c) continue; // cellule couverte par une fusion
      const cell = p.cells[r]?.[c] ?? { text: plainDoc() };
      const outside = out(r), header = !outside && r < p.headerRows;
      const w = xs[Math.min(c + a.cs, p.cols.length)]! - xs[c]!;
      const align = cell.align ?? (outside ? (r < top ? "center" : "left") : book && header && a.cs > 1 ? "center" : auto[c] ?? "left");
      const flush = book || outside, padL = flush && c === 0 ? 0 : PAD_X, padR = flush && c + a.cs >= p.cols.length ? 0 : PAD_X;
      const layout = layoutCell(cell.text, w - padL - padR, fonts, align, header ? st.headerText : st.textColor, textScale(o));
      boxes.push({ r, c, rs: a.rs, cs: a.cs, x: xs[c]!, w, header, outside, padL, padR, layout, align });
      if (a.rs === 1) heights[r] = Math.max(heights[r]!, layout.height + 2 * padY(r));
    }
  }
  // Cellules fusionnées sur plusieurs lignes : si elles ne tiennent pas, la dernière ligne couverte grandit.
  for (const b of boxes) {
    if (b.rs === 1) continue;
    const end = Math.min(b.r + b.rs, rows);
    const have = heights.slice(b.r, end).reduce((s, h) => s + h, 0), need = b.layout.height + 2 * padY(b.r);
    if (need > have) heights[end - 1]! += need - have;
  }
  const ys = [0];
  for (const h of heights) ys.push(r4(ys[ys.length - 1]! + h));
  const cells: CellBox[] = boxes.map(b => {
    const y = ys[b.r]!, h = ys[Math.min(b.r + b.rs, rows)]! - y;
    return { ...b, y, h, dy: (h - b.layout.height) / 2 }; // texte centré verticalement
  });
  const layout = { xs, ys, cells, width: xs[xs.length - 1]!, height: ys[ys.length - 1]! };
  memo.set(o.props, { style: o.style, epoch: fontEpoch.n, layout });
  return layout;
}

/** Largeur et hauteur du tableau = somme des colonnes et des lignes. */
export function fitTable(o: SpecObject, fonts: FontSet): void {
  const l = layoutTable(o, fonts), b = tableProps(o).breaks;
  o.w = r4(l.width);
  // Tableau scindé : hauteur de sa première partie (coupure périmée après suppression de lignes : ignorée).
  o.h = r4(b?.length && b[0]! < l.ys.length - 1 ? l.ys[b[0]!]! : l.height);
}

/* ---------- Tableaux sur plusieurs pages (J12) ---------- */

const fragMemo = new WeakMap<object, Map<string, Record<string, unknown>>>();

/**
 * Propriétés d'une partie de tableau : lignes [from, to), précédées des lignes d'en-tête pour une suite (from > 0).
 * Mémorisées par objet de propriétés : la mise en page de chaque partie est calculée une fois.
 */
export function fragmentProps(props: Record<string, unknown>, from: number, to: number): Record<string, unknown> {
  let m = fragMemo.get(props);
  if (!m) { m = new Map(); fragMemo.set(props, m); }
  const key = `${from}:${to}`;
  let out = m.get(key);
  if (!out) {
    const p = props as unknown as TableProps, hdr = from > 0 ? Math.min(p.headerRows, p.cells.length) : 0;
    const shift = hdr - from;
    const merges = (p.merges ?? []).flatMap(g =>
      g.r + g.rs <= hdr ? [g] : g.r >= from && g.r + g.rs <= to ? [{ ...g, r: g.r + shift }] : from === 0 && g.r + g.rs <= to ? [g] : []);
    const { split: _s, breaks: _b, ...rest } = p;
    out = { ...rest, cells: [...p.cells.slice(0, hdr), ...p.cells.slice(from, to)], merges, headerRows: from > 0 ? hdr : Math.min(p.headerRows, to), noteRows: Math.max(0, to - (p.cells.length - (p.noteRows ?? 0))), zebraFrom: from > 0 ? from - hdr : 0 } as unknown as Record<string, unknown>;
    m.set(key, out);
  }
  return out;
}

/**
 * Lignes où couper un tableau : la première partie doit tenir dans `avail(0)` (de son haut à la marge du bas), chaque
 * suite dans `avail(i)` moins la hauteur des lignes d'en-tête répétées. On ne coupe ni dans l'en-tête ni à travers une
 * fusion verticale ; une ligne trop haute pour une page entière forme une partie à elle seule (elle déborde).
 */
export function computeBreaks(p: TableProps, l: TableLayout, avail: (i: number) => number): number[] {
  const rows = p.cells.length, hdr = Math.min(p.headerRows, rows), hh = l.ys[hdr]!;
  const last = gridSpan(p)[1]; // une note reste avec la fin du tableau
  const ok = (r: number) => r > hdr && r < last && !(p.merges ?? []).some(m => m.r < r && r < m.r + m.rs);
  const out: number[] = [];
  let start = 0;
  for (let i = 0; i < 500; i++) {
    const room = avail(i) - (i > 0 ? hh : 0);
    if (l.ys[rows]! - l.ys[start]! <= room + 1e-6) break;
    const min = i === 0 ? hdr + 1 : start + 1;
    let best = -1;
    for (let k = min; k < rows; k++) {
      if (l.ys[k]! - l.ys[start]! > room + 1e-6) break;
      if (ok(k)) best = k;
    }
    if (best < 0) for (let k = min; k < rows; k++) if (ok(k)) { best = k; break; }
    if (best < 0 || best <= start) break;
    out.push(best);
    start = best;
  }
  return out;
}

/** Cellule (maîtresse) sous un point du repère du tableau. */
export function cellAt(l: TableLayout, p: TableProps, x: number, y: number): { r: number; c: number } | null {
  if (x < 0 || y < 0 || x > l.width || y > l.height) return null;
  let c = l.xs.findIndex((v, i) => i > 0 && x <= v) - 1, r = l.ys.findIndex((v, i) => i > 0 && y <= v) - 1;
  c = Math.max(0, c); r = Math.max(0, r);
  const a = anchorOf(p, r, c);
  return { r: a.r, c: a.c };
}

/* ---------- Scène ---------- */

const rect = (x: number, y: number, w: number, h: number) => `M${f(x)} ${f(y)}L${f(x + w)} ${f(y)}L${f(x + w)} ${f(y + h)}L${f(x)} ${f(y + h)}Z`;
const fillPath = (d: string, fill: string): ScenePath => ({ d, fill, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
const linePath = (d: string, stroke: string, width: number): ScenePath => ({ d, fill: null, fillOpacity: 1, stroke, width, dash: null, cap: "butt", opacity: 1 });

/** Filets d'un tableau « booktabs » : épais en haut et en bas, fin sous l'en-tête, plus fin sous chaque groupe de colonnes. */
function booktabsRules(p: TableProps, l: TableLayout, st: TableStyle): ScenePath[] {
  const bw = st.borderWidth ?? 0.2, line = (y: number, x1 = 0, x2 = l.width) => `M${f(x1)} ${f(y)}L${f(x2)} ${f(y)}`;
  const out: ScenePath[] = [], [top, end] = gridSpan(p);
  const groups = l.cells.filter(b => !b.outside && b.cs > 1 && b.r + b.rs < p.headerRows).map(b => line(b.y + b.h, b.x + b.padL, b.x + b.w - b.padR)).join("");
  if (groups) out.push(linePath(groups, st.borderColor, f(bw * 0.6)));
  if (p.headerRows > top && p.headerRows < end) out.push(linePath(line(l.ys[p.headerRows]!), st.borderColor, f(bw)));
  out.push(linePath(line(l.ys[top]!) + line(l.ys[end]!), st.borderColor, f(bw * 1.75)));
  return out;
}

/** Traits d'un tableau en grille. */
function gridRules(p: TableProps, l: TableLayout, st: TableStyle): ScenePath[] {
  const paths: ScenePath[] = [];
  // Bord bas et bord droit de chaque cellule maîtresse (les fusions restent d'un seul tenant).
  const ru = rulesOf(p), bw = st.borderWidth ?? 0.2;
  const [top, end] = gridSpan(p), y0 = l.ys[top]!, y1 = l.ys[end]!;
  let d = "";
  for (const b of l.cells) {
    if (b.outside) continue;
    if (ru.h && b.y + b.h < y1 - 1e-6 && b.r + b.rs > p.headerRows) d += `M${f(b.x)} ${f(b.y + b.h)}L${f(b.x + b.w)} ${f(b.y + b.h)}`;
    if (ru.v && b.x + b.w < l.width - 1e-6) d += `M${f(b.x + b.w)} ${f(b.y)}L${f(b.x + b.w)} ${f(b.y + b.h)}`;
  }
  if (d) paths.push(linePath(d, st.borderColor, bw));
  if (p.headerRows > top && p.headerRows < end && (ru.outer || ru.h)) {
    const y = l.ys[p.headerRows]!;
    paths.push(linePath(`M0 ${f(y)}L${f(l.width)} ${f(y)}`, st.borderColor, f(bw * 1.5)));
  }
  // Contour : même couleur que les filets (jamais un trait noir autour du tableau).
  if (ru.outer && ru.sides) paths.push(linePath(rect(0, y0, l.width, y1 - y0), st.borderColor, f(bw * 1.25)));
  else if (ru.outer) paths.push(linePath(`M0 ${f(y0)}L${f(l.width)} ${f(y0)}M0 ${f(y1)}L${f(l.width)} ${f(y1)}`, st.borderColor, f(bw * 1.25)));
  return paths;
}

export function tableScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const p0 = tableProps(o);
  // Tableau scindé : l'objet ne montre que sa première partie ; les suites sont dessinées sur les pages suivantes.
  if (p0.breaks?.length && p0.breaks[0]! < p0.cells.length) return tableScene({ ...o, props: fragmentProps(o.props, 0, p0.breaks[0]!) }, fonts);
  const p = p0, st = tableStyle(o), l = layoutTable(o, fonts);
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  // Fond blanc (le tableau masque la grille et ce qui est dessous), puis en-tête, zébrage et fonds de cellules.
  paths.push(fillPath(rect(0, 0, l.width, l.height), "#FFFFFF"));
  for (const b of l.cells) {
    const fill = p.cells[b.r]?.[b.c]?.fill ?? (b.header ? st.headerFill : p.zebra && !b.outside && (b.r - p.headerRows + (p.zebraFrom ?? 0)) % 2 === 1 ? st.zebraFill : null);
    if (fill) paths.push(fillPath(rect(b.x, b.y, b.w, b.h), fill));
  }
  if (isBooktabs(p)) paths.push(...booktabsRules(p, l, st));
  else paths.push(...gridRules(p, l, st));
  // Texte des cellules (et ses fonds de code), décalé dans la cellule.
  for (const b of l.cells) {
    const ox = b.x + b.padL, oy = b.y + b.dy;
    for (const r of b.layout.rects) paths.push({ d: roundRect(r.x + ox, r.y + oy, r.w, r.h, r.r), fill: r.fill, fillOpacity: 1, stroke: r.stroke ?? null, width: r.strokeWidth ?? 0.2, dash: null, cap: "butt", opacity: 1 });
    paths.push(...mathPaths(b.layout, ox, oy));
    for (const fr of b.layout.fragments) fragments.push({ ...fr, x: fr.x + ox, y: fr.y + oy });
  }
  return { paths, fragments };
}

/* ---------- Opérations (nouvelles propriétés) ---------- */

const emptyCell = (): Cell => ({ text: plainDoc() });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Titres et notes : une seule case, sur toute la largeur. */
function spanOutside(p: TableProps): TableProps {
  const [top, end] = gridSpan(p), n = p.cols.length, rows = p.cells.map((_, r) => r).filter(r => r < top || r >= end);
  if (!rows.length) return p;
  const merges = (p.merges ?? []).filter(m => m.r >= top && m.r < end);
  return { ...p, merges: n > 1 ? [...merges, ...rows.map(r => ({ r, c: 0, rs: 1, cs: n }))] : merges };
}

/** Insère une ligne avant l'indice `at` (en fin si `at` = nombre de lignes). Les fusions traversées s'allongent. */
export function insertRow(p: TableProps, at: number): TableProps {
  const [top, end] = gridSpan(p);
  const cells = clone(p.cells);
  cells.splice(at, 0, p.cols.map(emptyCell));
  const merges = (p.merges ?? []).map(m => (at <= m.r ? { ...m, r: m.r + 1 } : at < m.r + m.rs ? { ...m, rs: m.rs + 1 } : m));
  return spanOutside({ ...p, cells, merges, headerRows: at < p.headerRows ? p.headerRows + 1 : p.headerRows, ...(at < top ? { titleRows: top + 1 } : at > end ? { noteRows: p.cells.length - end + 1 } : {}) });
}

export function deleteRow(p: TableProps, at: number): TableProps {
  const [top, end] = gridSpan(p);
  if (end - top <= 1 && at >= top && at < end) return p; // un titre ou une note seuls ne font pas un tableau
  const cells = clone(p.cells);
  cells.splice(at, 1);
  const merges = (p.merges ?? []).flatMap(m => {
    if (at < m.r) return [{ ...m, r: m.r - 1 }];
    if (at >= m.r + m.rs) return [m];
    const rs = m.rs - 1;
    return rs * m.cs > 1 ? [{ ...m, rs }] : [];
  });
  return { ...p, cells, merges, headerRows: at < p.headerRows ? p.headerRows - 1 : p.headerRows, ...(at < top ? { titleRows: top - 1 } : at >= end ? { noteRows: p.cells.length - end - 1 } : {}) };
}

/** Insère une colonne avant `at`, de largeur `w` (par défaut : celle de la colonne voisine). */
export function insertCol(p: TableProps, at: number, w?: number): TableProps {
  const width = w ?? p.cols[Math.min(at, p.cols.length - 1)] ?? 20;
  const cols = [...p.cols];
  cols.splice(at, 0, width);
  const cells = clone(p.cells).map(row => { row.splice(at, 0, emptyCell()); return row; });
  const merges = (p.merges ?? []).map(m => (at <= m.c ? { ...m, c: m.c + 1 } : at < m.c + m.cs ? { ...m, cs: m.cs + 1 } : m));
  return spanOutside({ ...p, cols, cells, merges });
}

export function deleteCol(p: TableProps, at: number): TableProps {
  if (p.cols.length <= 1) return p;
  const cols = [...p.cols];
  cols.splice(at, 1);
  const cells = clone(p.cells).map(row => { row.splice(at, 1); return row; });
  const merges = (p.merges ?? []).flatMap(m => {
    if (at < m.c) return [{ ...m, c: m.c - 1 }];
    if (at >= m.c + m.cs) return [m];
    const cs = m.cs - 1;
    return cs * m.rs > 1 ? [{ ...m, cs }] : [];
  });
  return { ...p, cols, cells, merges };
}

/** Fusionne le rectangle de cellules (bornes incluses) ; les fusions qu'il touche sont absorbées. */
export function mergeCells(p: TableProps, r1: number, c1: number, r2: number, c2: number): TableProps {
  let [ra, rb, ca, cb] = [Math.min(r1, r2), Math.max(r1, r2), Math.min(c1, c2), Math.max(c1, c2)];
  // Étendre aux fusions partiellement couvertes, jusqu'à stabilité.
  for (let changed = true; changed;) {
    changed = false;
    for (const m of p.merges ?? []) {
      const touches = m.r <= rb && m.r + m.rs - 1 >= ra && m.c <= cb && m.c + m.cs - 1 >= ca;
      if (!touches) continue;
      const nra = Math.min(ra, m.r), nrb = Math.max(rb, m.r + m.rs - 1), nca = Math.min(ca, m.c), ncb = Math.max(cb, m.c + m.cs - 1);
      if (nra !== ra || nrb !== rb || nca !== ca || ncb !== cb) { [ra, rb, ca, cb] = [nra, nrb, nca, ncb]; changed = true; }
    }
  }
  const [top, end] = gridSpan(p);
  if ((ra === rb && ca === cb) || (ra < top && rb >= top) || (ra < end && rb >= end)) return p; // ni avec un titre, ni avec une note
  const merges = (p.merges ?? []).filter(m => !(m.r >= ra && m.r <= rb && m.c >= ca && m.c <= cb));
  merges.push({ r: ra, c: ca, rs: rb - ra + 1, cs: cb - ca + 1 });
  return { ...p, merges };
}

/** Annule la fusion qui contient (r, c). */
export function splitCell(p: TableProps, r: number, c: number): TableProps {
  const m = mergeAt(p, r, c), [top, end] = gridSpan(p);
  return m && r >= top && r < end ? { ...p, merges: (p.merges ?? []).filter(x => x !== m) } : p;
}

/** Largeur d'une colonne (au moins 5 mm). */
export function setColWidth(p: TableProps, i: number, w: number): TableProps {
  const cols = [...p.cols];
  cols[i] = r4(Math.max(MIN_COL, w));
  return { ...p, cols };
}

/** Toutes les largeurs multipliées par un même facteur (redimensionnement du tableau). */
export function scaleCols(p: TableProps, k: number): TableProps {
  return { ...p, cols: p.cols.map(w => r4(Math.max(MIN_COL, w * k))) };
}

/** Modifie les cellules d'une plage (texte, alignement, fond). */
export function setCells(p: TableProps, r1: number, c1: number, r2: number, c2: number, patch: { text?: RtDoc; align?: Align | null; fill?: string | null }): TableProps {
  const cells = clone(p.cells);
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
    const cell = cells[r]?.[c];
    if (!cell) continue;
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined) delete (cell as unknown as Record<string, unknown>)[k];
      else (cell as unknown as Record<string, unknown>)[k] = v;
    }
  }
  return { ...p, cells };
}

/**
 * Mise en forme du texte d'une plage de cases : gras ou italique (activé partout si une case ne l'a pas encore,
 * retiré sinon), couleur du texte (null : couleur par défaut), ou tout effacer. Le code en ligne garde sa police.
 */
export type CellFormat = { op: "toggle"; mark: "strong" | "em" } | { op: "color"; color: string | null } | { op: "clear" };

export function formatCells(p: TableProps, r1: number, c1: number, r2: number, c2: number, f: CellFormat): TableProps {
  const cells = clone(p.cells);
  type N = { type: string; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: N[] };
  const texts: N[] = [];
  const walk = (n: N) => { if (n.type === "text") texts.push(n); n.content?.forEach(walk); };
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
    const cell = cells[r]?.[c];
    if (cell) walk(cell.text as unknown as N);
  }
  const all = f.op === "toggle" && texts.length > 0 && texts.every(t => t.marks?.some(m => m.type === f.mark));
  for (const t of texts) {
    let marks = (t.marks ?? []).filter(m => (f.op === "clear" ? m.type === "code" : f.op === "color" ? m.type !== "color" : m.type !== f.mark));
    if (f.op === "toggle" && !all) marks = [...marks, { type: f.mark }];
    if (f.op === "color" && f.color) marks = [...marks, { type: "color", attrs: { color: f.color } }];
    if (marks.length) t.marks = marks; else delete t.marks;
  }
  return { ...p, cells };
}

/* ---------- Modèles ---------- */

const t = (s: string): RtDoc => plainDoc(s);
const code = (s: string): RtDoc => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s, marks: [{ type: "code" }] }] }] });

export interface TableTemplate { id: string; label: string; keywords: string; props: TableProps }

function make(id: string, cols: number[], header: string[], rows: (RtDoc | string)[][], extra: Partial<TableProps> = {}): TableProps {
  return {
    cols, headerRows: 1, borders: "booktabs", template: id, ...extra,
    cells: [header.map(h => ({ text: t(h) })), ...rows.map(r => r.map(v => ({ text: typeof v === "string" ? t(v) : v })))]
  };
}

export const TABLE_TEMPLATES: TableTemplate[] = [
  { id: "io", label: "Entrées / sorties d'un module", keywords: "io e/s ports signaux module interface", props: make("io", [32, 18, 18, 92], ["Signal", "Sens", "Largeur", "Description"], [
    [code("clk"), "in", "1", "Horloge système, front montant"],
    [code("rst_n"), "in", "1", "Reset asynchrone, actif bas"],
    [code("data"), "in", "8", "Octet à émettre"],
    [code("tx"), "out", "1", "Ligne série (repos à 1)"]
  ]) },
  { id: "regmap", label: "Carte de registres", keywords: "registres registre carte adresse map csr", props: make("regmap", [22, 28, 16, 22, 72], ["Adresse", "Nom", "Accès", "Reset", "Description"], [
    [code("0x00"), code("CTRL"), "RW", code("0x00"), "Contrôle : bit 0 = activation"],
    [code("0x04"), code("STATUS"), "RO", code("0x01"), "État : bit 0 = prêt"],
    [code("0x08"), code("DATA"), "RW", code("0x00"), "Donnée à émettre"]
  ]) },
  { id: "pinout", label: "Brochage", keywords: "brochage broches pins pinout connecteur", props: make("pinout", [18, 30, 22, 90], ["Broche", "Nom", "Type", "Description"], [
    ["1", code("VCC"), "Alim.", "3,3 V"], ["2", code("GND"), "Masse", ""], ["3", code("TX"), "Sortie", "UART, émission"], ["4", code("RX"), "Entrée", "UART, réception"]
  ]) },
  { id: "timing", label: "Caractéristiques temporelles", keywords: "temporelles timing setup hold délais min typ max", props: make("timing", [56, 22, 18, 18, 18, 28], ["Paramètre", "Symbole", "Min", "Typ", "Max", "Unité"], [
    ["Période d'horloge", code("tclk"), "20", "", "", "ns"], ["Temps d'établissement", code("tsu"), "2", "", "", "ns"], ["Temps de maintien", code("th"), "1", "", "", "ns"]
  ]) },
  { id: "revisions", label: "Historique des révisions", keywords: "révisions historique versions changelog", props: make("revisions", [20, 26, 34, 80], ["Version", "Date", "Auteur", "Modifications"], [
    ["1.0", "2026-11-27", "", "Première version"]
  ]) }
];

/** Tableau vide de `rows` × `cols` (une ligne d'en-tête), colonnes de largeur égale sur `width` mm. */
export function blankTable(rows: number, cols: number, width = 120): TableProps {
  const w = r4(Math.max(MIN_COL, width / cols));
  return {
    cols: new Array(cols).fill(w), headerRows: rows > 1 ? 1 : 0, borders: "booktabs",
    cells: Array.from({ length: rows }, () => Array.from({ length: cols }, emptyCell))
  };
}

export function createTable(page: Id, x: number, y: number, props: TableProps, fonts: FontSet): SpecObject {
  const o: SpecObject = {
    id: newId("o"), page, type: "table", x, y, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null,
    props: clone(props) as unknown as Record<string, unknown>, style: {}
  };
  fitTable(o, fonts);
  return o;
}

/* ---------- Validation ---------- */

export function validateTable(o: { props: Record<string, unknown>; style: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  const cols = p.cols, cells = p.cells;
  if (!Array.isArray(cols) || !cols.length || !cols.every(w => typeof w === "number" && Number.isFinite(w) && w > 0)) e.push(`${path}.props.cols : largeurs positives attendues`);
  if (!Array.isArray(cells) || !cells.length) e.push(`${path}.props.cells : lignes attendues`);
  else cells.forEach((row: unknown, r) => {
    if (!Array.isArray(row) || (Array.isArray(cols) && row.length !== cols.length)) return void e.push(`${path}.props.cells[${r}] : une cellule par colonne attendue`);
    row.forEach((c: Record<string, unknown>, k) => {
      const cp = `${path}.props.cells[${r}][${k}]`;
      if (!c || typeof c !== "object") return void e.push(`${cp} : cellule attendue`);
      e.push(...validateRichText(c.text, `${cp}.text`));
      if (c.align !== undefined && !["left", "center", "right"].includes(c.align as string)) e.push(`${cp}.align : alignement inconnu`);
      if (c.fill !== undefined && !COLOR.test(String(c.fill))) e.push(`${cp}.fill : couleur #rrggbb attendue`);
    });
  });
  const rows = Array.isArray(cells) ? cells.length : 0, ncols = Array.isArray(cols) ? cols.length : 0;
  const top = p.titleRows ?? 0, note = p.noteRows ?? 0;
  if (![top, note].every(v => Number.isInteger(v) && (v as number) >= 0) || (top as number) + (note as number) >= Math.max(1, rows) || (Number.isInteger(p.headerRows) && (top as number) > (p.headerRows as number))) e.push(`${path}.props.titleRows, noteRows : titres (compris dans l'en-tête) et notes autour d'au moins une ligne attendus`);
  if (!Number.isInteger(p.headerRows) || (p.headerRows as number) < 0 || (p.headerRows as number) > rows) e.push(`${path}.props.headerRows : entier de 0 au nombre de lignes attendu`);
  if (!["booktabs", "all", "horizontal", "outer", "none"].includes(p.borders as string)) e.push(`${path}.props.borders : "booktabs", "all", "horizontal", "outer" ou "none" attendu`);
  if (p.zebra !== undefined && typeof p.zebra !== "boolean") e.push(`${path}.props.zebra : booléen attendu`);
  if (p.split !== undefined && typeof p.split !== "boolean") e.push(`${path}.props.split : booléen attendu`);
  if (p.breaks !== undefined && (!Array.isArray(p.breaks) || !p.breaks.every((b, i, a) => Number.isInteger(b) && b > 0 && b < rows && (i === 0 || b > (a[i - 1] as number)))))
    e.push(`${path}.props.breaks : lignes croissantes à l'intérieur du tableau attendues`);
  if (p.merges !== undefined) {
    if (!Array.isArray(p.merges)) e.push(`${path}.props.merges : liste attendue`);
    else {
      const taken = new Set<string>();
      p.merges.forEach((raw: Record<string, number>, i) => {
        const m = raw as unknown as Merge;
        const mp = `${path}.props.merges[${i}]`;
        if (!m || ![m.r, m.c, m.rs, m.cs].every(v => Number.isInteger(v)) || m.rs < 1 || m.cs < 1 || m.rs * m.cs < 2 || m.r < 0 || m.c < 0 || m.r + m.rs > rows || m.c + m.cs > ncols) return void e.push(`${mp} : fusion hors du tableau`);
        for (let r = m.r; r < m.r + m.rs; r++) for (let c = m.c; c < m.c + m.cs; c++) {
          if (taken.has(`${r},${c}`)) return void e.push(`${mp} : chevauche une autre fusion`);
          taken.add(`${r},${c}`);
        }
      });
    }
  }
  const ru = p.rules as Record<string, unknown> | undefined;
  if (ru !== undefined && (!ru || typeof ru !== "object" || !["outer", "h", "v"].every(k => typeof ru[k] === "boolean"))) e.push(`${path}.props.rules : { outer, h, v } booléens attendus`);
  const bw = o.style.borderWidth;
  if (bw !== undefined && bw !== null && (typeof bw !== "number" || bw < 0.05 || bw > 2)) e.push(`${path}.style.borderWidth : épaisseur de 0,05 à 2 mm attendue`);
  for (const k of ["headerFill", "headerText", "borderColor", "zebraFill", "textColor"]) { const v = o.style[k]; if (v !== undefined && !COLOR.test(String(v))) e.push(`${path}.style.${k} : couleur #rrggbb attendue`); }
  return e;
}
