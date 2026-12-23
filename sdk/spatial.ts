/** Géométrie de la navigation aux flèches (arrows.ts) : quel rectangle est « à côté » dans une direction. */

export type Dir = "up" | "down" | "left" | "right";
export interface Box { left: number; top: number; right: number; bottom: number }

/** Deux bords qui se touchent ou se chevauchent d'un filet comptent comme voisins. */
const SLACK = 3;

/** Écart dans la direction, puis écart en travers (0 quand les deux se font face) ; null si `to` n'est pas de ce côté. */
function gaps(from: Box, to: Box, dir: Dir): [along: number, across: number] | null {
  const along = dir === "right" ? to.left - from.right : dir === "left" ? from.left - to.right : dir === "down" ? to.top - from.bottom : from.top - to.bottom;
  if (along < -SLACK) return null;
  const across = dir === "left" || dir === "right" ? Math.max(0, to.top - from.bottom, from.top - to.bottom) : Math.max(0, to.left - from.right, from.left - to.right);
  return [Math.max(0, along), across];
}

/** Le plus proche dans la direction. `facing` : seulement ce qui fait face. À égalité, le mieux aligné, puis le premier. */
export function nearest<T>(from: Box, all: { box: Box; item: T }[], dir: Dir, facing = false): T | null {
  let best: T | null = null, score = Infinity;
  for (const { box, item } of all) {
    const g = gaps(from, box, dir);
    if (!g || (facing && g[1] > 0)) continue;
    const off = dir === "left" || dir === "right" ? Math.abs((from.top + from.bottom - box.top - box.bottom) / 2) : Math.abs(from.left - box.left);
    const s = g[0] + g[1] * 2 + off * .05;
    if (s < score) { score = s; best = item; }
  }
  return best;
}

/** Rectangle qui contient tous les autres. */
export const union = (boxes: Box[]): Box => ({
  left: Math.min(...boxes.map(b => b.left)), top: Math.min(...boxes.map(b => b.top)),
  right: Math.max(...boxes.map(b => b.right)), bottom: Math.max(...boxes.map(b => b.bottom))
});

/**
 * Case voisine dans une liste qui mêle des lignes et des cases en colonnes, donnée dans l'ordre de lecture. Haut et bas
 * changent de rangée, au plus près du bord gauche, et bouclent ; gauche et droite restent dans la rangée.
 */
export function step(cells: { top: number; left: number }[], from: number, dir: Dir): number {
  const here = cells[from];
  if (!here) return 0;
  if (dir === "left" || dir === "right") {
    const to = from + (dir === "right" ? 1 : -1);
    return cells[to]?.top === here.top ? to : from;
  }
  const tops = [...new Set(cells.map(c => c.top))].sort((a, b) => a - b);
  const top = tops[(tops.indexOf(here.top) + (dir === "down" ? 1 : -1) + tops.length) % tops.length];
  let best = from, gap = Infinity;
  cells.forEach((c, i) => { const g = Math.abs(c.left - here.left); if (c.top === top && g < gap) { gap = g; best = i; } });
  return best;
}
