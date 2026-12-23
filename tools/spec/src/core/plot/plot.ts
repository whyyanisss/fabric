import { textScale } from "../text/styles.ts";
import type { SpecObject } from "../model/types.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM } from "../text/styles.ts";
import { compile } from "./expr.ts";

/**
 * Graphiques : des courbes y = f(x) décrites par leur expression, avec un intervalle propre à chacune (fonctions par
 * morceaux), et des séries de valeurs tirées d'un tableau (fromTable.ts), sur les mêmes axes. Le dessin est calculé
 * ici : écran, PDF et exports SVG/PNG sont identiques.
 */

export interface Curve {
  expr: string;
  label?: string;
  color?: string;
  /** Intervalle de la courbe (vide : tout le graphique). */
  from?: number;
  to?: number;
  style?: "line" | "dash" | "stem" | "step" | "bar" | "marks" | "points";
  /** Série de valeurs (au lieu de l'expression) et colonne du tableau dont elle vient. */
  points?: [number, number][];
  col?: number;
}

/** Lien vers le tableau d'origine. */
export interface TableLink {
  id: string;
  /** Colonne de l'abscisse ; -1 : le rang de la ligne. */
  x: number;
  /** Lignes choisies, comptées sous l'en-tête (absent : toutes). */
  rows?: [number, number];
  /** Tels que lus la dernière fois : nombre de lignes, colonnes, intervalle calculé. */
  of: number;
  cols: { name: string; num: boolean }[];
  auto: [number, number];
}

export interface PlotProps {
  curves: Curve[];
  xmin: number;
  xmax: number;
  /** Vide : ajusté aux courbes. */
  ymin?: number;
  ymax?: number;
  xlabel?: string;
  ylabel?: string;
  title?: string;
  grid?: boolean;
  /** Abscisse logarithmique (diagrammes de Bode). */
  logx?: boolean;
  /** Abscisse faite de noms : le premier est en x = 1. */
  categories?: string[];
  table?: TableLink;
}

export const CURVE_COLORS = ["#1D4ED8", "#DC2626", "#15803D", "#C2410C", "#7C3AED", "#0F766E"];
export const PLOT_STYLES: [NonNullable<Curve["style"]>, string][] = [["line", "Trait"], ["dash", "Pointillés"], ["step", "Escalier"], ["stem", "Échantillons"]];
export const SERIES_STYLES: typeof PLOT_STYLES = [["bar", "Barres"], ["marks", "Reliés"], ["points", "Points"], ...PLOT_STYLES];
export const plotProps = (o: { props: Record<string, unknown> }): PlotProps => o.props as unknown as PlotProps;
export const SAMPLE_PLOT: PlotProps = { curves: [{ expr: "sin(x)", label: "sin x" }], xmin: -6.28, xmax: 6.28, xlabel: "x", ylabel: "y", grid: true };

export function createPlot(page: string, id: string, x: number, y: number, props: PlotProps): SpecObject {
  return { id, page, type: "plot", x, y, w: 90, h: 60, rot: 0, locked: false, hidden: false, group: null, props: structuredClone(props) as unknown as Record<string, unknown>, style: {} };
}

/** Erreurs d'un graphique, en clair (éditeur et validation). */
export function plotIssues(p: PlotProps): string[] {
  const e: string[] = [];
  if (!(p.xmax > p.xmin)) e.push("x max doit dépasser x min");
  if (p.logx && !(p.xmin > 0)) e.push("échelle logarithmique : x min doit être positif");
  if (p.ymin !== undefined && p.ymax !== undefined && !(p.ymax > p.ymin)) e.push("y max doit dépasser y min");
  p.curves.forEach((c, i) => {
    if (!c.expr.trim()) return;
    try { compile(c.expr); } catch (err) { e.push(`courbe ${i + 1} : ${(err as Error).message}`); }
  });
  return e;
}

/** Points d'une courbe, coupés là où la fonction n'existe pas. */
function sample(c: Curve, p: PlotProps): [number, number][][] {
  if (c.points) return [c.points.filter(([x]) => x >= p.xmin - 1e-9 && x <= p.xmax + 1e-9)];
  let f: (x: number) => number;
  try { f = compile(c.expr); } catch { return []; }
  const a = Math.max(p.xmin, c.from ?? p.xmin), b = Math.min(p.xmax, c.to ?? p.xmax);
  if (!(b >= a)) return [];
  const out: [number, number][][] = [];
  let run: [number, number][] = [];
  const stem = c.style === "stem";
  // Échantillons : un par entier quand l'intervalle s'y prête (suites, signaux discrets).
  const xs: number[] = [];
  if (stem && b - a >= 2 && b - a <= 60) for (let n = Math.ceil(a); n <= b; n++) xs.push(n);
  else {
    const count = stem ? 30 : 480;
    for (let i = 0; i <= count; i++) xs.push(p.logx ? a * (b / a) ** (i / count) : a + ((b - a) * i) / count);
  }
  for (const x of xs) {
    const y = f(x);
    if (Number.isFinite(y)) run.push([x, y]);
    else if (run.length) { out.push(run); run = []; }
  }
  if (run.length) out.push(run);
  return out;
}

/** Graduations « rondes » (1, 2, 5 × 10ⁿ) sur [a, b]. */
export function ticks(a: number, b: number, count: number): number[] {
  const raw = (b - a) / Math.max(1, count), mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
  const step = (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

const label = (v: number) => (v !== 0 && (Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3) ? v.toExponential(0) : String(+v.toPrecision(6))).replace("-", "−");

/** Texte coupé aux espaces pour tenir dans `max` mm : trois lignes au plus, un mot trop long finit par « … ». */
function wrapText(s: string, max: number, measure: (t: string) => number): string[] {
  const out: string[] = [];
  for (const word of s.split(" ")) {
    const last = out.at(-1);
    if (last !== undefined && measure(`${last} ${word}`) <= max) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  const lines = out.slice(0, 3);
  if (out.length > 3) lines[2] += "…";
  return lines.map(l => {
    if (measure(l) <= max) return l;
    let t = l.replace(/…$/, "");
    while (t.length > 1 && measure(`${t}…`) > max) t = t.slice(0, -1);
    return `${t}…`;
  });
}

/** Disque en quatre courbes de Bézier. */
function dot(x: number, y: number, r: number): string {
  const c = r * 0.5523, q = (a: number, b: number) => `${+(x + a).toFixed(3)} ${+(y + b).toFixed(3)}`;
  return `M${q(r, 0)}C${q(r, c)} ${q(c, r)} ${q(0, r)}C${q(-c, r)} ${q(-r, c)} ${q(-r, 0)}C${q(-r, -c)} ${q(-c, -r)} ${q(0, -r)}C${q(c, -r)} ${q(r, -c)} ${q(r, 0)}Z`;
}

export function plotScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const p = plotProps(o), { w, h } = o;
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const line = (d: string, stroke: string, width: number, dash: number[] | null = null, fill: string | null = null): void => {
    paths.push({ d, fill, fillOpacity: 1, stroke, width, dash, cap: "round", opacity: 1 });
  };
  const k = textScale(o), size = 7 * PT_MM * k, font: FontKey = "sans-regular";
  const measure = (s: string, f: FontKey = font, sz = size) => (fonts[f].advance(s) / fonts[f].unitsPerEm) * sz;
  const text = (s: string, x: number, y: number, align = 0, color = "#374151", f: FontKey = font) => fragments.push({ text: s, font: f, size, color, x: x - measure(s, f) * align, y });
  const n = (v: number) => +v.toFixed(3);

  // Fond invisible : tout le graphique reste cliquable.
  paths.push({ d: `M0 0L${w} 0L${w} ${h}L0 ${h}Z`, fill: "#FFFFFF", fillOpacity: 0, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
  if (plotIssues(p).length) { text("Graphique à corriger (double-clic)", w / 2, h / 2, 0.5, "#B91C1C"); return { paths, fragments }; }

  const curves = p.curves.filter(c => c.points || c.expr.trim());
  const sampled = curves.map(c => sample(c, p));
  // Étendue verticale : imposée, sinon celle des courbes avec une marge (les valeurs isolées énormes sont ignorées).
  const all = sampled.flat(2).map(q => q[1]).sort((a, b) => a - b);
  let lo = all.length ? all[Math.floor(all.length * 0.02)]! : -1, hi = all.length ? all[Math.ceil(all.length * 0.98) - 1]! : 1;
  // Des valeurs mesurées comptent toutes, même isolées.
  for (const c of curves) for (const [, y] of c.points ? sampled[curves.indexOf(c)]![0]! : []) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  const bars = curves.filter(c => c.points && c.style === "bar");
  if (bars.length || curves.some(c => c.style === "stem")) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  // Des barres partent de zéro, posées sur l'axe.
  const ymin = p.ymin ?? (bars.length && lo === 0 ? 0 : lo - pad), ymax = Math.max(p.ymax ?? (bars.length && hi === 0 ? 0 : hi + pad), ymin + 1e-9);

  const yt = ticks(ymin, ymax, Math.max(2, Math.floor(h / 11)));
  const left = Math.max(5, ...yt.map(v => measure(label(v)))) + 2.5 * k + (p.ylabel ? 3.5 * k : 0);
  const right = 3 * k, gw = Math.max(5, w - left - right), lh = 3.4 * k;
  const named = curves.map((c, i) => [c, c.color ?? CURVE_COLORS[i % CURVE_COLORS.length]!] as const).filter(([c]) => c.label);
  // Avec des valeurs, la légende se range au-dessus du cadre : elle ne cache aucun point. Une série seule n'en a pas besoin.
  const above = curves.some(c => c.points), rows: { c: Curve; color: string; x: number }[][] = [];
  if (above && (named.length > 1 || (named.length && !p.ylabel))) {
    let x = Infinity;
    for (const [c, color] of named) {
      const lw = 6.8 * k + measure(c.label!) + 3 * k;
      if (x + lw > gw) { rows.push([]); x = 0; }
      rows.at(-1)!.push({ c, color, x });
      x += lw;
    }
  }
  // Noms en abscisse : sur plusieurs lignes au besoin, un sur deux (trois…) s'ils sont trop serrés.
  const cats = p.categories, each = cats ? Math.max(1, Math.ceil((4.5 * k * cats.length) / gw)) : 1;
  const wrapped = (cats ?? []).map((s, i) => (i % each ? [] : wrapText(s, (gw / cats!.length) * each - 0.8 * k, t => measure(t))));
  const extra = Math.max(0, ...wrapped.map(l => l.length - 1)) * 2.8 * k;
  const top = (p.title ? 6 * k : 2.5 * k) + rows.length * lh, bottom = (5 + (p.xlabel ? 3.5 : 0)) * k + extra;
  const gh = Math.max(5, h - top - bottom);
  const tx = (x: number) => left + (p.logx ? Math.log10(x / p.xmin) / Math.log10(p.xmax / p.xmin) : (x - p.xmin) / (p.xmax - p.xmin)) * gw;
  const ty = (y: number) => top + (1 - (y - ymin) / (ymax - ymin)) * gh;

  const xt: number[] = [];
  if (cats) { /* des noms, pas de graduation */ }
  else if (p.logx) {
    for (let e = Math.ceil(Math.log10(p.xmin) - 1e-9); 10 ** e <= p.xmax * (1 + 1e-9); e++) xt.push(10 ** e);
  } else xt.push(...ticks(p.xmin, p.xmax, Math.max(2, Math.floor(gw / 13))));

  if (p.grid !== false) {
    for (const v of xt) line(`M${n(tx(v))} ${n(top)}L${n(tx(v))} ${n(top + gh)}`, "#E5E7EB", 0.2);
    if (p.logx) for (let e = Math.floor(Math.log10(p.xmin)); 10 ** e < p.xmax; e++) for (let k = 2; k < 10; k++) {
      const v = k * 10 ** e;
      if (v > p.xmin && v < p.xmax) line(`M${n(tx(v))} ${n(top)}L${n(tx(v))} ${n(top + gh)}`, "#F1F5F9", 0.15);
    }
    for (const v of yt) line(`M${n(left)} ${n(ty(v))}L${n(left + gw)} ${n(ty(v))}`, "#E5E7EB", 0.2);
  }
  line(`M${n(left)} ${n(top)}L${n(left + gw)} ${n(top)}L${n(left + gw)} ${n(top + gh)}L${n(left)} ${n(top + gh)}Z`, "#9CA3AF", 0.25);
  // Axes passant par zéro.
  if (ymin < 0 && ymax > 0) line(`M${n(left)} ${n(ty(0))}L${n(left + gw)} ${n(ty(0))}`, "#374151", 0.3);
  if (!p.logx && p.xmin < 0 && p.xmax > 0) line(`M${n(tx(0))} ${n(top)}L${n(tx(0))} ${n(top + gh)}`, "#374151", 0.3);
  wrapped.forEach((ls, i) => ls.forEach((s, j) => text(s, tx(i + 1), top + gh + 3.3 * k + j * 2.8 * k, 0.5)));
  for (const v of xt) text(label(v), tx(v), top + gh + 3.3 * k, 0.5);
  for (const v of yt) text(label(v), left - 1.2, ty(v) + 0.9 * k, 1);
  if (p.title) text(p.title, left + gw / 2, 3.6 * k, 0.5, "#111827", "sans-semibold");
  if (p.xlabel) text(p.xlabel, left + gw / 2, h - 1, 0.5, "#111827");
  if (p.ylabel) {
    // Nom de l'ordonnée au-dessus de l'échelle (le texte reste horizontal).
    text(p.ylabel, 0.3, Math.max(2.4 * k, top - 0.4), 0, "#111827", "sans-semibold");
  }

  // Barres d'abord : les courbes passent devant. À une même abscisse, elles se serrent côte à côte.
  if (bars.length) {
    const xs = [...new Set(bars.flatMap(c => sampled[curves.indexOf(c)]!.flat().map(q => tx(q[0]))))].sort((a, b) => a - b);
    const gap = cats ? gw / cats.length : Math.min(gw / 3, ...xs.slice(1).map((x, i) => x - xs[i]!)), bw = Math.min((gap * 0.76) / bars.length, 14 * k);
    bars.forEach((c, j) => {
      let d = "";
      for (const [x, y] of sampled[curves.indexOf(c)]!.flat()) {
        const x0 = tx(x) + (j - bars.length / 2) * bw, a = Math.max(left, x0 + bw * 0.03), b = Math.min(left + gw, x0 + bw * 0.97);
        const y0 = ty(Math.max(ymin, Math.min(ymax, 0))), y1 = ty(Math.max(ymin, Math.min(ymax, y)));
        if (b > a && Math.abs(y1 - y0) > 1e-6) d += `M${n(a)} ${n(y0)}L${n(a)} ${n(y1)}L${n(b)} ${n(y1)}L${n(b)} ${n(y0)}Z`;
      }
      if (d) paths.push({ d, fill: c.color ?? CURVE_COLORS[curves.indexOf(c) % CURVE_COLORS.length]!, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
    });
  }

  // Courbes, découpées au cadre.
  curves.forEach((c, i) => {
    const color = c.color ?? CURVE_COLORS[i % CURVE_COLORS.length]!;
    const inside = (y: number) => y >= ymin - 1e-9 && y <= ymax + 1e-9;
    let d = "";
    if (c.points && c.style === "bar") return;
    const dots = c.points && (c.style === "marks" || c.style === "points") ? sampled[i]!.flat().filter(q => inside(q[1])) : [];
    for (const run of sampled[i]!) {
      if (c.points && c.style === "points") continue;
      if (c.style === "stem") {
        for (const [x, y] of run) {
          const cy = ty(Math.max(ymin, Math.min(ymax, y))), base = ty(Math.max(ymin, Math.min(ymax, 0)));
          d += `M${n(tx(x))} ${n(base)}L${n(tx(x))} ${n(cy)}`;
          if (inside(y)) line(`M${n(tx(x) - 0.55)} ${n(cy)}L${n(tx(x))} ${n(cy - 0.55)}L${n(tx(x) + 0.55)} ${n(cy)}L${n(tx(x))} ${n(cy + 0.55)}Z`, color, 0.3, null, color);
        }
        continue;
      }
      let pen = false;
      for (let k = 0; k < run.length; k++) {
        const [x, y] = run[k]!, prev = run[k - 1];
        // Saut (asymptote) : la courbe est interrompue au lieu d'être reliée.
        if (prev && !c.points && Math.abs(y - prev[1]) > (ymax - ymin) * 1.5) pen = false;
        if (!inside(y)) {
          if (pen && prev) d += `L${n(tx(x))} ${n(ty(y > ymax ? ymax : ymin))}`;
          pen = false;
          continue;
        }
        if (!pen && prev && !inside(prev[1]) && (c.points || Math.abs(y - prev[1]) <= (ymax - ymin) * 1.5)) { d += `M${n(tx(prev[0]))} ${n(ty(prev[1] > ymax ? ymax : ymin))}`; pen = true; }
        if (!pen) d += `M${n(tx(x))} ${n(ty(y))}`;
        else if (c.style === "step" && prev) d += `L${n(tx(x))} ${n(ty(prev[1]))}L${n(tx(x))} ${n(ty(y))}`;
        else d += `L${n(tx(x))} ${n(ty(y))}`;
        pen = true;
      }
    }
    if (d) line(d, color, 0.45, c.style === "dash" ? [1.6, 1.2] : null);
    if (dots.length) paths.push({ d: dots.map(([x, y]) => dot(tx(x), ty(y), 0.8 * k)).join(""), fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
  });

  rows.forEach((row, i) => {
    const y = (p.title ? 6.5 : 2.2) * k + i * lh;
    for (const { c, color, x } of row) {
      const a = left + x;
      if (c.points && c.style === "bar") paths.push({ d: `M${n(a + 2 * k)} ${n(y - k)}L${n(a + 4 * k)} ${n(y - k)}L${n(a + 4 * k)} ${n(y + k)}L${n(a + 2 * k)} ${n(y + k)}Z`, fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
      else {
        if (c.style !== "points") line(`M${n(a)} ${n(y)}L${n(a + 4 * k)} ${n(y)}`, color, 0.5, c.style === "dash" ? [1.2, 0.8] : null);
        if (c.style === "marks" || c.style === "points") paths.push({ d: dot(a + 2 * k, y, 0.8 * k), fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
      }
      text(c.label!, a + 5 * k, y + 0.9 * k);
    }
  });
  // Courbes seules : la légende est dans le cadre, en haut à droite, sur fond blanc.
  if (named.length && !above) {
    const lw = Math.max(...named.map(([c]) => measure(c.label!))) + 8, x = left + gw - lw - 1, y = top + 1;
    line(`M${n(x)} ${n(y)}L${n(x + lw)} ${n(y)}L${n(x + lw)} ${n(y + named.length * lh + 0.8)}L${n(x)} ${n(y + named.length * lh + 0.8)}Z`, "#D1D5DB", 0.2, null, "#FFFFFF");
    named.forEach(([c, color], i) => {
      const yy = y + 2.1 * k + i * lh;
      line(`M${n(x + 1)} ${n(yy)}L${n(x + 5.5)} ${n(yy)}`, color, 0.5, c.style === "dash" ? [1.2, 0.8] : null);
      text(c.label!, x + 6.8, yy + 0.9 * k);
    });
  }
  return { paths, fragments };
}

export function validatePlot(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (!Array.isArray(p.curves) || !p.curves.every(c => c && typeof c === "object" && typeof (c as Curve).expr === "string")) e.push(`${path}.props.curves : liste de courbes { expr } attendue`);
  else for (const [i, c] of (p.curves as Curve[]).entries()) {
    if (c.points !== undefined && !(Array.isArray(c.points) && c.points.every(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite)))) e.push(`${path}.props.curves[${i}].points : liste de [x, y] attendue`);
    if (c.col !== undefined && !Number.isInteger(c.col)) e.push(`${path}.props.curves[${i}].col : numéro de colonne attendu`);
  }
  if (p.categories !== undefined && !(Array.isArray(p.categories) && p.categories.every(c => typeof c === "string"))) e.push(`${path}.props.categories : liste de textes attendue`);
  const t = p.table as Partial<TableLink> | undefined;
  if (t !== undefined && !(t && typeof t.id === "string" && Number.isInteger(t.x) && Number.isInteger(t.of) && Array.isArray(t.cols) && Array.isArray(t.auto) && (t.rows === undefined || (Array.isArray(t.rows) && t.rows.length === 2)))) e.push(`${path}.props.table : lien vers un tableau attendu`);
  for (const k of ["xmin", "xmax"]) if (typeof p[k] !== "number" || !Number.isFinite(p[k])) e.push(`${path}.props.${k} : nombre attendu`);
  for (const k of ["ymin", "ymax"]) if (p[k] !== undefined && (typeof p[k] !== "number" || !Number.isFinite(p[k]))) e.push(`${path}.props.${k} : nombre attendu`);
  return e;
}
