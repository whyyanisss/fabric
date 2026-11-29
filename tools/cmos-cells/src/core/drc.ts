import { LAYERS, type DrcError, type Layer, type Layout, type Rules, type Shape } from "./types.ts";

/**
 * F4 : contrôle des règles de dessin — largeur minimale et espacement minimal, couche par couche.
 *
 * Les rectangles d'une couche qui se chevauchent ou se touchent forment une seule forme (même équipotentielle) :
 * l'espacement ne se mesure qu'entre formes distinctes. La distance entre deux rectangles est la distance
 * euclidienne entre leurs bords (en diagonale pour deux coins en vis-à-vis).
 */

const gapX = (a: Shape, b: Shape) => Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
const gapY = (a: Shape, b: Shape) => Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
const touches = (a: Shape, b: Shape) =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
const fmt = (v: number) => `${+v.toFixed(2)}`;

export function drc(layout: Layout, rules: Rules): DrcError[] {
  const errors: DrcError[] = [];
  for (const layer of LAYERS) {
    const rule = rules.layers[layer];
    const rects = layout.shapes.filter(s => s.layer === layer);
    // Largeur.
    for (const s of rects) {
      const w = Math.min(s.w, s.h);
      if (w < rule.width) errors.push({
        rule: "width", layer, shapes: [s.id], x: s.x, y: s.y, w: s.w, h: s.h,
        message: `${layer} : largeur ${fmt(w)} λ < ${rule.width} λ (${s.id})`
      });
    }
    // Formes : union-find sur les rectangles qui se touchent.
    const parent = rects.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++)
        if (touches(rects[i]!, rects[j]!)) parent[find(i)] = find(j);
    // Espacement entre formes distinctes ; une seule erreur par paire de formes (la plus courte distance).
    const worst = new Map<string, { d: number; a: Shape; b: Shape }>();
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const fi = find(i), fj = find(j);
        if (fi === fj) continue;
        const a = rects[i]!, b = rects[j]!, dx = gapX(a, b), dy = gapY(a, b);
        const dist = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
        if (dist >= rule.spacing) continue;
        const key = fi < fj ? `${fi}|${fj}` : `${fj}|${fi}`;
        const cur = worst.get(key);
        if (!cur || dist < cur.d) worst.set(key, { d: dist, a, b });
      }
    for (const { d, a, b } of worst.values()) {
      const x1 = Math.min(a.x + a.w, b.x + b.w), x2 = Math.max(a.x, b.x);
      const y1 = Math.min(a.y + a.h, b.y + b.h), y2 = Math.max(a.y, b.y);
      errors.push({
        rule: "spacing", layer, shapes: [a.id, b.id],
        x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1),
        message: `${layer} : espacement ${fmt(d)} λ < ${rule.spacing} λ (${a.id} / ${b.id})`
      });
    }
  }
  return errors;
}

/** Couches présentes dans un layout, dans l'ordre de dessin. */
export const layersOf = (l: Layout): Layer[] => LAYERS.filter(k => l.shapes.some(s => s.layer === k));
