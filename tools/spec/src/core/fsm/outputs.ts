import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { OUTPUT_SIDES, circleOf, outputLines, stateProps } from "./fsm.ts";

/**
 * Côté AUTOMATIQUE des sorties d'un état : parmi les 8 directions, celle qui s'éloigne le plus de ce qui entoure la
 * bulle (tracés des fils et transitions qui passent près d'elle, états voisins). Le résultat est ENREGISTRÉ dans
 * l'état (`props.outAuto`, calculé comme le tracé d'un fil) : l'écran et tous les exports donnent le même dessin.
 * Un côté choisi à la main (`outAt`) l'emporte toujours.
 */

/** Rayon d'influence au-delà de la bulle (mm) : à peu près l'étendue d'un bloc de sorties. */
const REACH = 14;
/** Ordre de préférence à dégagement égal : diagonales d'abord (les flèches y passent rarement). */
const PREFER = [45, 135, -45, -135, 90, -90, 0, 180];
/** Écart angulaire (degrés) sous lequel deux dégagements sont jugés égaux. */
const TIE = 8;

type Pt = [number, number];

function bezier(p: Pt[], t: number): Pt {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p[0]![0] + b * p[1]![0] + c * p[2]![0] + d * p[3]![0], a * p[0]![1] + b * p[1]![1] + c * p[2]![1] + d * p[3]![1]];
}

/** Points d'un fil (repère de la page), assez serrés pour en connaître le passage près d'une bulle. */
function samples(o: SpecObject): Pt[] {
  const c = o.props as { points?: Pt[]; route?: string; from?: object; to?: object };
  const pts = (c.points ?? []).map(([x, y]): Pt => [o.x + x, o.y + y]);
  if (pts.length < 2) return pts;
  const curved = pts.length === 4 && (c.route === "curve" || (!!c.from && "angle" in c.from) || (!!c.to && "angle" in c.to));
  if (curved) return Array.from({ length: 33 }, (_, i) => bezier(pts, i / 32));
  const out: Pt[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!, [x1, y1] = pts[i]!, n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

const angDist = (a: number, b: number) => { const d = Math.abs((((a - b) % 360) + 540) % 360 - 180); return d; };

/** Meilleure direction (degrés) pour les sorties d'un état, d'après les angles occupés autour de lui. */
export function bestSide(occupied: number[]): number {
  let best = PREFER[0]!, bestScore = -1;
  for (const deg of PREFER) {
    const clear = occupied.length ? Math.min(...occupied.map(a => angDist(a, deg))) : 180;
    if (clear > bestScore + TIE) { best = deg; bestScore = clear; }
  }
  return best;
}

/** Angles (degrés) occupés autour d'un état : fils qui passent près, états voisins. */
export function occupiedAround(s: SpecObject, wires: SpecObject[], states: SpecObject[]): number[] {
  const { cx, cy, r } = circleOf(s), lim = r + REACH, out: number[] = [];
  const at = (x: number, y: number) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  for (const w of wires) {
    // Rejet rapide : boîte du fil (une courbe reste dans celle de ses points de contrôle) loin de la bulle.
    const pts = (w.props as { points?: Pt[] }).points ?? [];
    if (!pts.length) continue;
    const xs = pts.map(p => w.x + p[0]), ys = pts.map(p => w.y + p[1]);
    if (Math.min(...xs) > cx + lim || Math.max(...xs) < cx - lim || Math.min(...ys) > cy + lim || Math.max(...ys) < cy - lim) continue;
    for (const [x, y] of samples(w)) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= lim && d >= r * 0.5) out.push(at(x, y));
    }
  }
  for (const o of states) {
    if (o === s) continue;
    const c = circleOf(o), d = Math.hypot(c.cx - cx, c.cy - cy);
    if (d > lim + c.r || d < 1e-6) continue;
    const mid = at(c.cx, c.cy), half = (Math.asin(Math.min(1, c.r / d)) * 180) / Math.PI;
    out.push(mid - half, mid, mid + half);
  }
  return out;
}

/**
 * Recalcule `outAuto` des états à sorties dont le côté est automatique (appelé après chaque modification, avec le
 * routage des fils). Les propriétés ne sont remplacées que si la valeur change. Renvoie le nombre d'états modifiés.
 */
export function relayoutStateOutputs(doc: SpecDocument): number {
  const byPage = new Map<Id, { wires: SpecObject[]; states: SpecObject[] }>();
  const of = (p: Id) => { let e = byPage.get(p); if (!e) { e = { wires: [], states: [] }; byPage.set(p, e); } return e; };
  for (const o of Object.values(doc.objects)) {
    if (o.hidden) continue;
    if (o.type === "connector") of(o.page).wires.push(o);
    else if (o.type === "state") of(o.page).states.push(o);
  }
  let n = 0;
  for (const { wires, states } of byPage.values()) {
    for (const s of states) {
      const p = stateProps(s);
      const want = p.outAt === undefined && outputLines(p).length ? bestSide(occupiedAround(s, wires, states)) : undefined;
      if (want === p.outAuto) continue;
      const next: Record<string, unknown> = { ...s.props, outAuto: want };
      if (want === undefined) delete next.outAuto;
      s.props = next;
      n++;
    }
  }
  return n;
}

/** Libellés du choix du côté des sorties (panneau) : « Auto » puis les 8 directions. */
export const OUTPUT_CHOICES = [{ deg: null, label: "Auto" }, ...OUTPUT_SIDES] as { deg: number | null; label: string }[];
