import { circuit, onSegment, orthogonal, terminals, transform, type Point, type Schematic } from "./schematic.ts";

/**
 * Tracé automatique d'un fil du schéma entre deux points (A* sur la grille, à angle droit, avec peu de coudes).
 *
 * Il ne crée jamais de liaison non voulue : il ne passe sur aucune borne, port ou sommet d'un autre nœud, ne longe
 * aucun fil étranger et ne fait pas de coude dessus (un simple croisement ne relie pas). Il évite les symboles.
 */

const STEP = 1, TURN = 3, CROSS = 2, BODY = 40, MARGIN = 8;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const key = (x: number, y: number) => `${x},${y}`;

/** Nœud en un point : borne, port, sommet de fil, ou milieu d'un segment. */
function netOf(s: Schematic, net: (p: Point) => string | undefined, p: Point): string | undefined {
  const direct = net(p);
  if (direct) return direct;
  const w = s.wires.find(w => w.points.some((b, i) => i > 0 && onSegment(p, w.points[i - 1]!, b)));
  return w ? net(w.points[0]!) : undefined;
}

interface Grid {
  /** Points interdits (liaison involontaire). */
  blocked: Set<string>;
  /** Coût ajouté en traversant un point (symbole). */
  cost: Map<string, number>;
  /** Points au milieu d'un fil étranger : traversée droite seulement ; direction du fil (0 : horizontal, 1 : vertical). */
  foreign: Map<string, 0 | 1>;
}

function obstacles(s: Schematic, from: Point, to: Point): Grid {
  const c = circuit(s);
  const own = new Set([netOf(s, c.netAt, from), netOf(s, c.netAt, to)].filter((n): n is string => !!n));
  const g: Grid = { blocked: new Set(), cost: new Map(), foreign: new Map() };
  const block = (p: Point) => { if (!own.has(c.netAt(p) ?? "")) g.blocked.add(key(p.x, p.y)); };
  const weigh = (p: Point, v: number) => g.cost.set(key(p.x, p.y), Math.max(v, g.cost.get(key(p.x, p.y)) ?? 0));
  for (const d of s.devices) {
    for (const p of Object.values(terminals(d))) block(p);
    // Corps du symbole, dans son repère.
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) {
      const q = transform({ x, y }, d.rot, d.flip);
      weigh({ x: d.x + q.x, y: d.y + q.y }, BODY);
    }
  }
  for (const p of s.pins) {
    block(p);
    const side = p.kind === "input" ? -1 : p.kind === "output" ? 1 : 0;
    if (side) for (const dx of [1, 2]) weigh({ x: p.x + side * dx, y: p.y }, BODY);
    else if (p.kind !== "label") weigh({ x: p.x, y: p.y + (p.kind === "vdd" ? -1 : 1) }, BODY);
  }
  for (const w of s.wires) {
    if (own.has(c.netAt(w.points[0]!) ?? "")) continue;
    for (const p of w.points) block(p);
    for (let i = 1; i < w.points.length; i++) {
      const a = w.points[i - 1]!, b = w.points[i]!, dir = a.y === b.y ? 0 : 1;
      const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      for (let k = 1; k < n; k++) g.foreign.set(key(a.x + Math.sign(b.x - a.x) * k, a.y + Math.sign(b.y - a.y) * k), dir);
    }
  }
  g.blocked.delete(key(from.x, from.y));
  g.blocked.delete(key(to.x, to.y));
  return g;
}

interface Node { x: number; y: number; dir: number; g: number; f: number; prev: Node | null }

/** File de priorité (tas binaire) sur `f`. */
class Heap {
  private readonly a: Node[] = [];
  get size(): number { return this.a.length; }
  push(n: Node): void {
    const a = this.a;
    let i = a.push(n) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]!.f <= n.f) break;
      a[i] = a[p]!;
      i = p;
    }
    a[i] = n;
  }
  pop(): Node {
    const a = this.a, top = a[0]!, last = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1]!.f < a[c]!.f) c++;
        if (a[c]!.f >= last.f) break;
        a[i] = a[c]!;
        i = c;
      }
      a[i] = last;
    }
    return top;
  }
}

/** Sommets d'un fil de `from` à `to`. Sans passage possible : un simple coude. */
export function route(s: Schematic, from: Point, to: Point): Point[] {
  const elbow = () => orthogonal([from, to]);
  if (from.x === to.x && from.y === to.y) return [from];
  const g = obstacles(s, from, to);
  const xs = [from.x, to.x, ...s.devices.map(d => d.x), ...s.pins.map(p => p.x)];
  const ys = [from.y, to.y, ...s.devices.map(d => d.y), ...s.pins.map(p => p.y)];
  const x1 = Math.max(Math.min(...xs), Math.min(from.x, to.x) - 40) - MARGIN, x2 = Math.min(Math.max(...xs), Math.max(from.x, to.x) + 40) + MARGIN;
  const y1 = Math.max(Math.min(...ys), Math.min(from.y, to.y) - 40) - MARGIN, y2 = Math.min(Math.max(...ys), Math.max(from.y, to.y) + 40) + MARGIN;
  const h = (x: number, y: number) => Math.abs(x - to.x) + Math.abs(y - to.y) + (x !== to.x && y !== to.y ? TURN : 0);
  const open = new Heap(), best = new Map<string, number>();
  open.push({ x: from.x, y: from.y, dir: -1, g: 0, f: h(from.x, from.y), prev: null });
  let budget = 60_000;
  while (open.size && budget-- > 0) {
    const n = open.pop();
    if (n.x === to.x && n.y === to.y) {
      const points: Point[] = [];
      for (let m: Node | null = n; m; m = m.prev) points.unshift({ x: m.x, y: m.y });
      return orthogonal(points);
    }
    const here = key(n.x, n.y), along = g.foreign.get(here);
    for (let dir = 0; dir < 4; dir++) {
      if (n.dir >= 0 && dir === (n.dir + 2) % 4) continue;
      const turning = n.dir >= 0 && dir !== n.dir;
      // Sur un fil étranger : ni coude, ni trajet le long du fil.
      if (along !== undefined && (turning || dir % 2 === along)) continue;
      const x = n.x + DIRS[dir]![0], y = n.y + DIRS[dir]![1], k = key(x, y);
      if (x < x1 || x > x2 || y < y1 || y > y2 || g.blocked.has(k)) continue;
      const across = g.foreign.get(k);
      if (across !== undefined && (dir % 2 === across || (x === to.x && y === to.y && !onTarget(s, to)))) continue;
      const end = x === to.x && y === to.y;
      const cost = n.g + STEP + (turning ? TURN : 0) + (across !== undefined && !end ? CROSS : 0) + (end ? 0 : g.cost.get(k) ?? 0);
      const id = `${k},${dir}`;
      if (cost >= (best.get(id) ?? Infinity)) continue;
      best.set(id, cost);
      open.push({ x, y, dir, g: cost, f: cost + h(x, y), prev: n });
    }
  }
  return elbow();
}

/** La cible elle-même est-elle posée sur un fil (on veut alors l'y rejoindre) ? */
function onTarget(s: Schematic, to: Point): boolean {
  return s.wires.some(w => w.points.some((b, i) => i > 0 && onSegment(to, w.points[i - 1]!, b)));
}
