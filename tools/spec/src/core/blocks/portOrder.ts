import { portFraction, type Port, type Side } from "./blocks.ts";

/**
 * Ordre des ports dans le panneau : par côté, puis de haut en bas (ou de gauche à droite), comme sur le dessin. Le
 * tableau `ports` du bloc, lui, garde l'ordre du fichier.
 */

const SIDES: Side[] = ["left", "right", "top", "bottom"];

/** Ports d'un côté avec leur place (fraction du côté), dans l'ordre du dessin. */
function onSide(ports: readonly Port[], side: Side): { pt: Port; at: number }[] {
  const list = ports.filter(p => p.side === side);
  return list.map((pt, i) => ({ pt, at: pt.t ?? portFraction(i, list.length) })).sort((a, b) => a.at - b.at);
}

export const orderedPorts = (ports: readonly Port[]): Port[] => SIDES.flatMap(s => onSide(ports, s).map(x => x.pt));

/**
 * Déplace un port au rang `to` de son côté (compté sans lui). Il prend la place choisie et les autres se décalent : les
 * places elles-mêmes ne bougent pas. Le port ne change jamais de côté (une porte pointe vers celui de sa sortie : elle
 * se retournerait). Rend null si rien ne change.
 */
export function movePort(ports: readonly Port[], id: string, to: number): Port[] | null {
  const moved = ports.find(p => p.id === id);
  if (!moved) return null;
  const old = onSide(ports, moved.side), from = old.findIndex(x => x.pt === moved);
  const rank = Math.max(0, Math.min(old.length - 1, to));
  if (rank === from) return null;
  const seq = old.map(x => x.pt).filter(p => p !== moved);
  seq.splice(rank, 0, moved);
  // Côté réparti automatiquement : le rang suffit. Sinon chaque place existante va au port qui l'occupe désormais.
  const placed = old.some(x => x.pt.t !== undefined);
  const next = seq.map((p, k) => (placed ? { ...p, t: old[k]!.at } : { ...p }));
  let k = 0;
  return ports.map(p => (p.side === moved.side ? next[k++]! : { ...p }));
}

/** Écart (mm) au-delà duquel un port glissé sur le dessin quitte son côté : un petit écart de la main ne suffit pas. */
const LEAVE = 5;

/** Côté d'un port glissé au point (`x`, `y`) du bloc : le sien, sauf si le pointeur s'en éloigne pour un autre bord. */
export function dragSide(box: { w: number; h: number }, side: Side, x: number, y: number): Side {
  const d: Record<Side, number> = { left: Math.abs(x), right: Math.abs(box.w - x), top: Math.abs(y), bottom: Math.abs(box.h - y) };
  return d[side] <= LEAVE ? side : SIDES.reduce((a, b) => (d[b] < d[a] ? b : a), side);
}
