import type { EndPoint } from "./connectors.ts";

/** Stabilité des fils : un tracé automatique suit ses extrémités au lieu d'être refait à chaque changement. */

type Pt = { x: number; y: number };

/** Longueur qu'un tracé gardé peut avoir en plus du meilleur tracé neuf (mm). */
export const KEEP_SLACK = 10;

/**
 * Ancien tracé ramené sur ses nouvelles extrémités : seuls les deux segments de bout suivent, les coudes du milieu ne
 * bougent pas (tout le tracé suit si les deux bouts se sont déplacés ensemble). null si sa forme ne tient plus : un
 * segment qui se retourne, devient minuscule, ou un départ qui n'est plus dans le sens de son port.
 */
export function follow(prev: Pt[], a: EndPoint, b: EndPoint): Pt[] | null {
  const n = prev.length, eps = 0.02; // les fichiers arrondissent au centième
  if (n < 3) return null;
  const first = prev[0]!, last = prev[n - 1]!;
  const together = Math.abs(a.x - first.x - (b.x - last.x)) < eps && Math.abs(a.y - first.y - (b.y - last.y)) < eps;
  const pts = prev.map(p => (together ? { x: p.x + a.x - first.x, y: p.y + a.y - first.y } : { ...p }));
  for (const [end, i, j] of [[a, 0, 1], [b, n - 1, n - 2]] as const) {
    if (Math.abs(prev[i]!.y - prev[j]!.y) < eps) pts[j]!.y = end.y; else pts[j]!.x = end.x;
    pts[i] = { x: end.x, y: end.y };
  }
  for (let i = 1; i < n; i++) {
    const dx = pts[i]!.x - pts[i - 1]!.x, dy = pts[i]!.y - pts[i - 1]!.y, ox = prev[i]!.x - prev[i - 1]!.x, oy = prev[i]!.y - prev[i - 1]!.y;
    const flat = Math.abs(oy) < eps;
    if (!flat && Math.abs(ox) >= eps) return null; // ancien tracé non orthogonal (fil droit ou courbe avant)
    if (Math.abs(flat ? dy : dx) >= eps || (flat ? dx * Math.sign(ox) : dy * Math.sign(oy)) < 2 - eps) return null;
    if (flat) pts[i]!.y = pts[i - 1]!.y; else pts[i]!.x = pts[i - 1]!.x;
  }
  const s0 = pts[1]!, s1 = pts[n - 2]!;
  if ((s0.x - a.x) * a.nx + (s0.y - a.y) * a.ny < -eps || (s1.x - b.x) * b.nx + (s1.y - b.y) * b.ny < -eps) return null;
  return pts;
}
