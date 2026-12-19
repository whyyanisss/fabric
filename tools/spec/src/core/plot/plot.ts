import { textScale } from "../text/styles.ts";
import type { SpecObject } from "../model/types.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM } from "../text/styles.ts";
import { compile } from "./expr.ts";

/**
 * Graphiques : des courbes y = f(x) décrites par leur expression, avec un intervalle propre à chacune (fonctions par
 * morceaux). Le dessin est calculé ici : écran, PDF et exports SVG/PNG sont identiques.
 */

export interface Curve {
  expr: string;
  label?: string;
  color?: string;
  /** Intervalle de la courbe (vide : tout le graphique). */
  from?: number;
  to?: number;
  style?: "line" | "dash" | "stem" | "step";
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
}

export const CURVE_COLORS = ["#1D4ED8", "#DC2626", "#15803D", "#C2410C", "#7C3AED", "#0F766E"];
export const PLOT_STYLES: [NonNullable<Curve["style"]>, string][] = [["line", "Trait"], ["dash", "Pointillés"], ["step", "Escalier"], ["stem", "Échantillons"]];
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

  const curves = p.curves.filter(c => c.expr.trim());
  const sampled = curves.map(c => sample(c, p));
  // Étendue verticale : imposée, sinon celle des courbes avec une marge (les valeurs isolées énormes sont ignorées).
  const all = sampled.flat(2).map(q => q[1]).sort((a, b) => a - b);
  let lo = all.length ? all[Math.floor(all.length * 0.02)]! : -1, hi = all.length ? all[Math.ceil(all.length * 0.98) - 1]! : 1;
  if (curves.some(c => c.style === "stem")) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  const ymin = p.ymin ?? lo - pad, ymax = Math.max(p.ymax ?? hi + pad, ymin + 1e-9);

  const yt = ticks(ymin, ymax, Math.max(2, Math.floor(h / 11)));
  const left = Math.max(5, ...yt.map(v => measure(label(v)))) + 2.5 * k + (p.ylabel ? 3.5 * k : 0);
  const top = p.title ? 6 * k : 2.5 * k, bottom = (5 + (p.xlabel ? 3.5 : 0)) * k, right = 3 * k;
  const gw = Math.max(5, w - left - right), gh = Math.max(5, h - top - bottom);
  const tx = (x: number) => left + (p.logx ? Math.log10(x / p.xmin) / Math.log10(p.xmax / p.xmin) : (x - p.xmin) / (p.xmax - p.xmin)) * gw;
  const ty = (y: number) => top + (1 - (y - ymin) / (ymax - ymin)) * gh;

  const xt: number[] = [];
  if (p.logx) {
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
  for (const v of xt) text(label(v), tx(v), top + gh + 3.3 * k, 0.5);
  for (const v of yt) text(label(v), left - 1.2, ty(v) + 0.9 * k, 1);
  if (p.title) text(p.title, left + gw / 2, 3.6 * k, 0.5, "#111827", "sans-semibold");
  if (p.xlabel) text(p.xlabel, left + gw / 2, h - 1, 0.5, "#111827");
  if (p.ylabel) {
    // Nom de l'ordonnée au-dessus de l'échelle (le texte reste horizontal).
    text(p.ylabel, 0.3, Math.max(2.4 * k, top - 0.4), 0, "#111827", "sans-semibold");
  }

  // Courbes, découpées au cadre.
  curves.forEach((c, i) => {
    const color = c.color ?? CURVE_COLORS[i % CURVE_COLORS.length]!;
    const inside = (y: number) => y >= ymin - 1e-9 && y <= ymax + 1e-9;
    let d = "";
    for (const run of sampled[i]!) {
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
        if (prev && Math.abs(y - prev[1]) > (ymax - ymin) * 1.5) pen = false;
        if (!inside(y)) {
          if (pen && prev) d += `L${n(tx(x))} ${n(ty(y > ymax ? ymax : ymin))}`;
          pen = false;
          continue;
        }
        if (!pen && prev && !inside(prev[1]) && Math.abs(y - prev[1]) <= (ymax - ymin) * 1.5) { d += `M${n(tx(prev[0]))} ${n(ty(prev[1] > ymax ? ymax : ymin))}`; pen = true; }
        if (!pen) d += `M${n(tx(x))} ${n(ty(y))}`;
        else if (c.style === "step" && prev) d += `L${n(tx(x))} ${n(ty(prev[1]))}L${n(tx(x))} ${n(ty(y))}`;
        else d += `L${n(tx(x))} ${n(ty(y))}`;
        pen = true;
      }
    }
    if (d) line(d, color, 0.45, c.style === "dash" ? [1.6, 1.2] : null);
  });

  // Légende : en haut à droite, sur fond blanc.
  const named = curves.map((c, i) => [c, c.color ?? CURVE_COLORS[i % CURVE_COLORS.length]!] as const).filter(([c]) => c.label);
  if (named.length) {
    const lw = Math.max(...named.map(([c]) => measure(c.label!))) + 8, x = left + gw - lw - 1, y = top + 1, lh = 3.4 * k;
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
  for (const k of ["xmin", "xmax"]) if (typeof p[k] !== "number" || !Number.isFinite(p[k])) e.push(`${path}.props.${k} : nombre attendu`);
  for (const k of ["ymin", "ymax"]) if (p[k] !== undefined && (typeof p[k] !== "number" || !Number.isFinite(p[k]))) e.push(`${path}.props.${k} : nombre attendu`);
  return e;
}
