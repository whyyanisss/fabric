/**
 * Points de jonction des fils de schéma. Deux fils sont reliés s'ils partagent une accroche, ou si le bout libre de
 * l'un tombe sur l'autre ; un simple croisement ne les relie pas. Un point noir marque tout endroit d'un tel ensemble
 * où au moins trois directions se rejoignent (la patte du composant compte pour une).
 */

type Pt = { x: number; y: number };

export interface JunctionWire {
  /** Tracé dans le repère de la page. */
  pts: Pt[];
  /** Accroche de chaque bout (null : bout libre) et direction de la patte qui s'y trouve. */
  ends: [WireEnd, WireEnd];
}
export interface WireEnd { key: string | null; lead: Pt | null }

const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05;
const dir = (from: Pt, to: Pt) => Math.round(Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI + 360) % 360;

/** Directions des segments d'un fil qui partent du point p (deux s'il est au milieu d'un segment). */
function directions(w: JunctionWire, p: Pt): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < w.pts.length; i++) {
    const a = w.pts[i]!, b = w.pts[i + 1]!;
    if (same(a, b)) continue;
    if (same(p, a)) { out.push(dir(a, b)); continue; }
    if (same(p, b)) { out.push(dir(b, a)); continue; }
    const len = Math.hypot(b.x - a.x, b.y - a.y), t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
    const off = Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / len;
    if (off < 0.05 && t > 0 && t < 1) out.push(dir(p, a), dir(p, b));
  }
  return out;
}

/** Vrai si le point est sur le tracé (une dérivation y est donc possible). */
export const onWire = (pts: Pt[], p: Pt): boolean => directions({ pts, ends: [{ key: null, lead: null }, { key: null, lead: null }] }, p).length > 0;

const endPoint = (w: JunctionWire, i: 0 | 1) => w.pts[i ? w.pts.length - 1 : 0]!;

function connected(a: JunctionWire, b: JunctionWire): boolean {
  if (a.ends.some(x => x.key !== null && b.ends.some(y => y.key === x.key))) return true;
  const taps = (w: JunctionWire, other: JunctionWire) => ([0, 1] as const).some(i => w.ends[i].key === null && directions(other, endPoint(w, i)).length > 0);
  return taps(a, b) || taps(b, a);
}

/** Pour chaque fil (même ordre), les points à noircir ; un point n'est porté que par un seul fil. */
export function junctionDots(wires: JunctionWire[]): Pt[][] {
  const net = wires.map((_, i) => i);
  const root = (i: number): number => (net[i] === i ? i : (net[i] = root(net[i]!)));
  for (let i = 0; i < wires.length; i++) for (let j = i + 1; j < wires.length; j++) {
    if (wires[i]!.pts.length > 1 && wires[j]!.pts.length > 1 && root(i) !== root(j) && connected(wires[i]!, wires[j]!)) net[root(j)] = root(i);
  }
  const out: Pt[][] = wires.map(() => []);
  const done = new Map<number, Pt[]>();
  wires.forEach((w, i) => {
    const n = root(i), members = wires.filter((_, j) => root(j) === n), seen = done.get(n) ?? [];
    done.set(n, seen);
    for (const p of w.pts) {
      if (seen.some(q => same(p, q))) continue;
      seen.push(p);
      const met = new Set<number>();
      for (const m of members) {
        for (const d of directions(m, p)) met.add(d);
        for (const k of [0, 1] as const) { const lead = m.ends[k].lead; if (lead && same(p, endPoint(m, k))) met.add(dir({ x: 0, y: 0 }, lead)); }
      }
      if (met.size >= 3) out[i]!.push(p);
    }
  });
  return out;
}
