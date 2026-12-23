/** Largeur de la bande sensible le long d'un bord (px). */
export const EDGE = 56;
const SLOW = 50, FAST = 700; // px/s : à l'entrée de la bande, puis au bord et au-delà
/** Trajet vers le bord exigé depuis l'appui (px) : saisir un objet déjà près du bord ne fait rien défiler. */
const TRAVEL = 6;

/** Vitesse de défilement (px/s, signée) pour un pointeur en `p`, appuyé en `start`, dans une vue allant de `lo` à `hi`. */
export function edgeSpeed(p: number, start: number, lo: number, hi: number): number {
  const band = Math.min(EDGE, (hi - lo) / 4);
  const speed = (depth: number) => { const t = Math.min(1, depth / band); return SLOW + (FAST - SLOW) * t * t; };
  if (p > hi - band && p - start > TRAVEL) return speed(p - (hi - band));
  if (p < lo + band && start - p > TRAVEL) return -speed(lo + band - p);
  return 0;
}
