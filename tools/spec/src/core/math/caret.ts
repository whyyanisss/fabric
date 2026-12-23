import { eachRow, pathTo, rowTex, type Item, type Row } from "./tree.ts";
import type { MarkBox } from "./typeset.ts";

/**
 * Où se trouve le curseur dans une formule composée. La source est composée avec un repère par élément
 * (`markedTex`) ; chaque position possible du curseur se déduit de la place de ses voisins.
 */

export const markedTex = (root: Row): string =>
  root.length ? rowTex(root, { item: i => `i${i.id}`, hole: (i, k) => `h${i?.id ?? 0}_${k}` }) : "\\class{h0_0}{\\square}";

/** Position possible : trait vertical de y0 à y1 en x (mm, repère de l'objet). */
export interface Caret { row: Row; at: number; x: number; y0: number; y1: number; depth: number }
export interface Area { x0: number; y0: number; x1: number; y1: number }

type Boxes = ReadonlyMap<string, MarkBox>;

const union = (a: MarkBox | null, b: MarkBox | null | undefined): MarkBox | null =>
  !a ? b ?? null : !b ? a : { ...a, x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };

/** Place d'un élément : la sienne, sinon celle de son contenu. */
function boxOf(i: Item, boxes: Boxes): MarkBox | null {
  let b = boxes.get(`i${i.id}`) ?? null;
  // Parenthèses simples : leur repère ne couvre que les deux signes, mais les encadre.
  if (b && i.kind !== "text") return b;
  i.slots.forEach((r, k) => { b = union(b, boxes.get(`h${i.id}_${k}`)); for (const x of r) b = union(b, boxOf(x, boxes)); });
  return b;
}

/** Toutes les positions du curseur, ligne par ligne, dans l'ordre de lecture. */
export function carets(root: Row, boxes: Boxes, size: { w: number; h: number; baseline: number; em: number }): Caret[] {
  const out: Caret[] = [];
  eachRow(root, (row, parent, slot, depth) => {
    const hole = row.length ? null : boxes.get(`h${parent?.id ?? 0}_${slot}`) ?? null;
    const own = row.map(i => boxOf(i, boxes));
    const around = hole ?? own.find(b => b) ?? (parent ? boxOf(parent, boxes) : null)
      ?? { x0: 0, x1: size.w, y0: 0, y1: size.h, base: size.baseline, em: size.em };
    for (let at = 0; at <= row.length; at++) {
      const left = own.slice(0, at).filter(b => b).at(-1) ?? null, right = own.slice(at).find(b => b) ?? null;
      const x = hole ? (hole.x0 + hole.x1) / 2 : left && right ? (own[at - 1] && own[at] ? (left.x1 + right.x0) / 2 : own[at] ? right.x0 : left.x1 + 0.25 * around.em * (at - own.lastIndexOf(left, at - 1) - 1))
        : left ? left.x1 + 0.25 * around.em * (at - 1 - own.lastIndexOf(left)) + 0.04 * left.em : right ? right.x0 - 0.04 * right.em : around.x0;
      // Hauteur d'une ligne de texte à cet endroit : elle dit à quel niveau on écrit (base, exposant, dénominateur).
      const near = row[at - 1]?.kind === "script" ? own.find((b, k) => b && row[k]!.kind !== "script") ?? around : left ?? right ?? around;
      out.push({ row, at, x, y0: near.base - 0.78 * near.em, y1: near.base + 0.24 * near.em, depth });
    }
  });
  return out;
}

export const caretAt = (list: readonly Caret[], row: Row, at: number): Caret | undefined => list.find(c => c.row === row && c.at === at);

/** Position la plus proche d'un point ; à distance égale, la case la plus intérieure. */
export function nearest(list: readonly Caret[], x: number, y: number): Caret | undefined {
  let best: Caret | undefined, d = Infinity;
  for (const c of list) {
    const dy = Math.max(0, c.y0 - y, y - c.y1), k = Math.hypot(c.x - x, 2 * dy) - 1e-3 * c.depth;
    if (k < d) { d = k; best = c; }
  }
  return best;
}

/**
 * Flèches haut (-1) et bas (1) : la case d'un élément voisin du curseur (dénominateur, exposant), sinon l'autre case de
 * l'élément où l'on est, de proche en proche vers l'extérieur.
 */
export function vertical(root: Row, list: readonly Caret[], from: Caret, dir: 1 | -1): Caret | undefined {
  const mid = (c: Caret) => (c.y0 + c.y1) / 2, step = 0.15 * (from.y1 - from.y0);
  const pick = (rows: Set<Row>) => {
    let best: Caret | undefined, d = Infinity;
    for (const c of list) {
      if (!rows.has(c.row) || dir * (mid(c) - mid(from)) <= step) continue;
      const k = Math.abs(c.x - from.x) + 1.5 * Math.abs(mid(c) - mid(from));
      if (k < d) { d = k; best = c; }
    }
    return best;
  };
  const inside = (items: (Item | undefined)[], but?: Row) => {
    const rows = new Set<Row>();
    for (const i of items) for (const slot of i?.slots ?? []) if (slot !== but) eachRow(slot, r => rows.add(r));
    return rows;
  };
  const near = pick(inside([from.row[from.at - 1], from.row[from.at]]));
  if (near) return near;
  for (const p of (pathTo(root, from.row) ?? []).reverse()) {
    const rows = inside([p.item], p.item.slots[p.slot]);
    if (p.item.kind === "script") rows.add(p.row);
    const to = pick(rows);
    if (to) return to;
  }
  return undefined;
}

/** Place d'une sélection dans une ligne. */
export function areaOf(row: Row, from: number, to: number, boxes: Boxes): Area | null {
  let b: MarkBox | null = null;
  for (const i of row.slice(from, to)) b = union(b, boxOf(i, boxes));
  return b && { x0: b.x0, y0: Math.min(b.y0, b.base - 0.7 * b.em), x1: b.x1, y1: Math.max(b.y1, b.base + 0.2 * b.em) };
}
