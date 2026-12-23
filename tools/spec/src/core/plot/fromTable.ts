/**
 * Graphique tiré d'un tableau : une colonne pour l'abscisse (nombres ou noms), une série par colonne de nombres. Le
 * graphique garde ses valeurs et le lien vers le tableau ; `refreshPlots`, appelé après chaque modification, les relit.
 */

import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { anchorOf, gridSpan, tableProps, type TableProps } from "../tables/tables.ts";
import { plainText } from "../text/richtext.ts";
import { plotProps, type Curve, type PlotProps, type TableLink } from "./plot.ts";

export interface Range { r1: number; c1: number; r2: number; c2: number }

/* ---------- Nombres écrits dans les cases ---------- */

const CELL = /^([-+−]?)\s?([$€£]?)\s?(\d[\d\s.,]*?)(e[-+−]?\d+)?\s?([a-zµμΩ°%€$£][^\s]{0,7})?$/iu;
const MISSING = /^(?:[-–—]|n\.?\/?[ad]\.?)?$/i;
const PREFIX: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };

/** « 1 234,5 », « 1,234.5 », « $1,200 » : le dernier séparateur est la décimale, sauf devant des groupes de trois chiffres. */
function digits(s: string, dollars: boolean): number {
  const t = s.replace(/\s/g, ""), dots = t.split(".").length - 1, commas = t.split(",").length - 1;
  if (dots && commas) { const dec = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ","; return Number(t.split(dec === "." ? "," : ".").join("").replace(",", ".")); }
  const sep = dots ? "." : ",", n = dots || commas, groups = new RegExp(`^\\d{1,3}(?:\\${sep}\\d{3})+$`).test(t);
  if (n > 1 || (dollars && commas)) return groups ? Number(t.split(sep).join("")) : n > 1 ? NaN : Number(t.replace(",", "."));
  return Number(t.replace(",", "."));
}

export function cellNumber(text: string): { value: number; unit: string } | null {
  const t = text.trim();
  if (/^0x[0-9a-f_]+$/i.test(t)) return { value: parseInt(t.slice(2).replace(/_/g, ""), 16), unit: "" };
  const m = CELL.exec(t);
  if (!m) return null;
  const value = Number(`${digits(m[3]!, /[$£]/.test(m[2]! + (m[5] ?? "")))}${(m[4] ?? "").replace("−", "-")}`);
  return Number.isFinite(value) ? { value: /[-−]/.test(m[1]!) ? -value : value, unit: m[5] ?? m[2]! } : null;
}

interface Column { name: string; texts: string[]; values: (number | null)[]; unit: string; num: boolean }

/** Unité commune d'une colonne ; « 500 Ω » et « 1 kΩ » sont ramenés à la même. Null : unités sans rapport. */
function sameUnit(cells: ({ value: number; unit: string } | null)[]): string | null {
  const units = [...new Set(cells.flatMap(c => (c ? [c.unit] : [])))];
  if (units.length < 2) return units[0] ?? "";
  // Unité de base : la plus courte ; les autres s'écrivent avec un préfixe devant elle.
  const base = units.reduce((a, b) => (b.length < a.length ? b : a)), forms = [base, ...(base.length > 1 && PREFIX[base[0]!] ? [base.slice(1)] : [])];
  for (const b of forms) {
    const factor = (u: string) => (u === b ? 1 : u.length === b.length + 1 && u.endsWith(b) ? PREFIX[u[0]!] : undefined);
    if (!units.every(factor)) continue;
    for (const c of cells) if (c) c.value = Number((c.value * factor(c.unit)!).toPrecision(12));
    return b;
  }
  return null;
}

const memo = new WeakMap<TableProps, Column[]>();

function columns(p: TableProps): Column[] {
  const hit = memo.get(p);
  if (hit) return hit;
  const [top, end] = gridSpan(p);
  const text = (r: number, c: number) => { const a = anchorOf(p, r, c), cell = p.cells[a.r]?.[a.c]; return cell ? plainText(cell.text).replace(/\s+/g, " ").trim() : ""; };
  const out = p.cols.map((_, c): Column => {
    const texts = Array.from({ length: Math.max(0, end - p.headerRows) }, (_, i) => text(p.headerRows + i, c));
    const cells = texts.map(cellNumber), unit = sameUnit(cells);
    return {
      name: p.headerRows > top ? text(p.headerRows - 1, c) : "", texts, unit: unit ?? "", values: cells.map(v => v?.value ?? null),
      num: unit !== null && cells.some(Boolean) && texts.every((t, i) => cells[i] || MISSING.test(t))
    };
  });
  memo.set(p, out);
  return out;
}

/* ---------- Séries ---------- */

const named = (c: Column) => (c.unit && !c.name.includes(c.unit) ? `${c.name}${c.name ? ` (${c.unit})` : c.unit}` : c.name);

/** Abscisses, valeurs et intervalle : ce qui dépend du contenu du tableau. */
function fill(p: PlotProps, link: TableLink, cols: Column[]): PlotProps {
  const size = cols[0]?.texts.length ?? 0, [a, b] = link.rows ?? [0, size - 1];
  const rows = Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i).filter(r => r < size && cols.some(c => c.texts[r]));
  const x = cols[link.x], numeric = !!x?.num;
  const at = (r: number, i: number) => (numeric ? x.values[r]! : i + 1);
  const curves = p.curves.map((c): Curve => {
    if (c.col === undefined) return c;
    const points = rows.flatMap((r, i): [number, number][] => { const px = at(r, i), y = cols[c.col!]!.values[r]!; return px === null || y === null ? [] : [[px, y]]; });
    return { ...c, points: numeric ? points.sort((m, n) => m[0] - n[0]) : points };
  });
  const xs = numeric ? rows.flatMap(r => (x.values[r] === null ? [] : [x.values[r]!])) : [];
  const lo = Math.min(...xs), hi = Math.max(...xs), pad = (hi - lo) * 0.04 || 1;
  const auto: [number, number] = p.logx && lo > 0 ? [+(lo / 1.1).toPrecision(6), +(hi * 1.1).toPrecision(6)] : xs.length ? [+(lo - pad).toPrecision(6), +(hi + pad).toPrecision(6)] : [0.5, Math.max(1, rows.length) + 0.5];
  const free = p.xmin === link.auto[0] && p.xmax === link.auto[1];
  const { categories: _c, ...rest } = p;
  return {
    ...rest, curves, ...(numeric ? {} : { categories: rows.map((r, i) => x?.texts[r] ?? String(i + 1)) }),
    // Un intervalle choisi à la main reste ; des noms occupent toujours tout l'axe.
    ...(free || !numeric || p.categories ? { xmin: auto[0], xmax: auto[1] } : {}),
    table: { ...link, auto, of: size, cols: cols.map(c => ({ name: named(c), num: c.num })) }
  };
}

/** Graphique d'un tableau, ou des colonnes et lignes choisies (plusieurs cases) ; null : aucune colonne de nombres. */
export function plotFromTable(id: Id, t: TableProps, range: Range | null = null): PlotProps | null {
  const cols = columns(t), size = cols[0]?.texts.length ?? 0;
  const pick = range && (range.r1 !== range.r2 || range.c1 !== range.c2) ? range : null;
  const from = pick ? Math.min(pick.c1, pick.c2) : 0, to = pick ? Math.max(pick.c1, pick.c2) : cols.length - 1;
  const inside = cols.map((_, c) => c).filter(c => c >= from && c <= to), nums = inside.filter(c => cols[c]!.num);
  if (!nums.length) return null;
  // L'abscisse : la première colonne choisie ; ou celle du tableau si le choix ne contient que des valeurs.
  const outside = from > 0 && cols[from]!.num && (!cols[0]!.num || nums.length === 1);
  const x = outside ? 0 : nums.length === inside.length && nums.length === 1 ? -1 : from;
  const series = nums.filter(c => c !== x);
  if (!series.length) return null;
  const a = pick ? Math.max(0, Math.min(pick.r1, pick.r2) - t.headerRows) : 0, b = pick ? Math.min(size - 1, Math.max(pick.r1, pick.r2) - t.headerRows) : size - 1;
  // Une seule ligne choisie (l'en-tête, par exemple) désigne des colonnes entières.
  const rows: [number, number] | undefined = b > a && b - a + 1 < size ? [a, b] : undefined;
  const link: TableLink = { id, x, of: size, auto: [0, 1], cols: [], ...(rows ? { rows } : {}) };
  const style = cols[x]?.num ? "marks" : "bar", units = new Set(series.map(c => cols[c]!.unit)), only = series.length === 1 ? named(cols[series[0]!]!) : "";
  const ylabel = only || (units.size === 1 ? [...units][0]! : "");
  return fill({
    curves: series.map((c, i) => ({ expr: "", col: c, style, label: named(cols[c]!) || `Série ${i + 1}` })),
    xmin: 0, xmax: 1, grid: true, ...(cols[x] && named(cols[x]!) ? { xlabel: named(cols[x]!) } : {}), ...(ylabel ? { ylabel } : {})
  }, link, cols);
}

/** Relit le tableau ; les colonnes déplacées sont suivies par leur nom, les noms et l'aspect choisis à la main restent. */
export function refreshPlot(p: PlotProps, t: TableProps): PlotProps {
  const link = p.table!, cols = columns(t), names = cols.map(named), size = cols[0]?.texts.length ?? 0;
  const find = (c: number): number => {
    const name = link.cols[c]?.name ?? "";
    if (c < 0 || names[c] === name) return c;
    const same = name ? names.flatMap((n, i) => (n === name ? [i] : [])) : [];
    if (same.length === 1) return same[0]!;
    // Nom introuvable : la colonne a été renommée, ou supprimée s'il y en a moins qu'avant.
    return cols.length < link.cols.length || c >= cols.length ? -1 : c;
  };
  const renamed = (v: string | undefined, before: number, now: number) => (now >= 0 && v !== undefined && v === link.cols[before]?.name ? names[now]! || v : v);
  const x = find(link.x), data = p.curves.filter(c => c.col !== undefined), kept = data.filter(c => find(c.col!) >= 0);
  if (data.length && !kept.length) return p;
  const curves = p.curves.flatMap((c): Curve[] => {
    if (c.col === undefined) return [c];
    const col = find(c.col);
    return col < 0 ? [] : [{ ...c, col, ...(c.label === undefined ? {} : { label: renamed(c.label, c.col, col)! }) }];
  });
  const rows = link.rows && ([Math.min(link.rows[0], size - 1), Math.min(size - 1, Math.max(link.rows[0], link.rows[1] + size - link.of))] as [number, number]);
  const xlabel = renamed(p.xlabel, link.x, x), ylabel = data.length === 1 ? renamed(p.ylabel, data[0]!.col!, find(data[0]!.col!)) : p.ylabel;
  const next = fill({ ...p, curves, ...(xlabel === undefined ? {} : { xlabel }), ...(ylabel === undefined ? {} : { ylabel }) }, { ...link, x, ...(rows ? { rows } : {}) }, cols);
  return JSON.stringify(next) === JSON.stringify(p) ? p : next;
}

/** Après une modification : chaque graphique lié suit son tableau ; tableau supprimé, il garde ses dernières valeurs. */
export function refreshPlots(d: SpecDocument): void {
  for (const o of Object.values(d.objects)) {
    if (o.type !== "plot") continue;
    const p = plotProps(o);
    if (!p.table) continue;
    const t = d.objects[p.table.id];
    let next: PlotProps;
    if (t?.type === "table") next = refreshPlot(p, tableProps(t));
    else { const { table: _t, ...rest } = p; next = rest; }
    if (next !== p) o.props = next as unknown as Record<string, unknown>;
  }
}

/** Copie d'un graphique avec son tableau : la copie suit le tableau copié. */
export function relinkPlot(o: SpecObject, ids: ReadonlyMap<Id, Id>): void {
  const link = o.type === "plot" ? plotProps(o).table : undefined, id = link && ids.get(link.id);
  if (id) o.props = { ...o.props, table: { ...link, id } };
}
