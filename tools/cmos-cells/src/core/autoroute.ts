import { drc } from "./drc.ts";
import { extract } from "./extract.ts";
import { lvs } from "./lvs.ts";
import { place } from "./place.ts";
import type { Circuit } from "./schematic.ts";
import type { Layer, Layout, Rules, Shape } from "./types.ts";

/**
 * Layout automatique : placement des transistors (place.ts), prises de contact sur les grilles, puis routage de
 * chaque nœud en métal 1 et métal 2 (A* sur la grille de 1 λ, vias au changement de couche).
 *
 * Le routeur respecte les espacements par construction. Quand un nœud ne passe pas, il traverse les fils gênants,
 * les retire et les route à nouveau (avec une pénalité croissante aux endroits disputés) ; en dernier recours, il
 * recommence avec un canal plus haut. Le résultat est vérifié (DRC et LVS) : s'il reste des liaisons, elles sont
 * signalées et l'utilisateur les termine à la main. La durée est bornée : au-delà, le meilleur résultat est rendu.
 */

export interface AutoResult {
  layout: Layout;
  /** Vrai : DRC sans erreur et layout identique au schéma. */
  complete: boolean;
  /** Nœuds que le routeur n'a pas réussi à relier. */
  unrouted: string[];
}

type Metal = "metal1" | "metal2";
const METALS: Metal[] = ["metal1", "metal2"];
const VIA_COST = 10, TURN_COST = 1.5, M2_COST = 1.1;
/** Coût d'un pas à travers un fil qu'il faudra retirer, et son aggravation à chaque conflit. */
const RIP_COST = 12, HISTORY_COST = 6;
/** Canal supplémentaire (λ) essayé quand le routage échoue. */
const CHANNELS = [0, 14, 32];
/** Tentatives de routage par nœud avant d'abandonner un canal. */
const TRIES = 12;
/** Durée maximale par défaut (ms). */
const TIME_LIMIT = 15_000;

const gap = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, Math.max(a1, b1) - Math.min(a2, b2));
const touches = (a: Shape, b: Shape) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

class Builder {
  readonly layout: Layout;
  private seq: number;
  private readonly rules: Rules;
  /** Formes posées par le routeur : elles peuvent être retirées. */
  private readonly routed = new Set<string>();
  /** Endroits déjà disputés (par couche et position). */
  private readonly history = new Map<string, number>();
  constructor(layout: Layout, rules: Rules) {
    this.layout = layout;
    this.rules = rules;
    this.seq = layout.shapes.length;
  }
  get pad(): number { return this.rules.layers.contact.width + 2 * this.rules.transistor.metalOverContact; }
  add(layer: Layer, x: number, y: number, w: number, h: number, net: string, group?: string): void {
    this.layout.shapes.push({ id: `s${++this.seq}`, layer, x, y, w, h, net, ...(group ? { group } : {}) });
  }

  /** Une forme à cet endroit respecterait-elle l'espacement avec les autres formes de sa couche ? */
  fits(s: Omit<Shape, "id">): boolean {
    const space = this.rules.layers[s.layer].spacing;
    return this.layout.shapes.every(o => {
      if (o.layer !== s.layer || (o.net === s.net && touches(o, { id: "", ...s }))) return true;
      const dx = gap(s.x, s.x + s.w, o.x, o.x + o.w), dy = gap(s.y, s.y + s.h, o.y, o.y + o.h);
      return Math.hypot(dx, dy) >= space;
    });
  }

  /**
   * Une prise de contact par grille : en face d'elle dans le canal, sur la première rangée libre. Deux grilles
   * alignées de même nœud sont réunies par le polysilicium et partagent la prise.
   */
  gateContacts(c: Circuit): void {
    const r = this.rules, pad = this.pad, cw = r.layers.contact.width, half = Math.floor(pad / 2);
    const poly = new Map(this.layout.shapes.filter(s => s.layer === "poly" && s.group).map(s => [s.group!, s]));
    const gates = c.transistors.map(t => ({ t, s: poly.get(t.id)! })).filter(g => !!g.s);
    const nmos = gates.filter(g => g.t.kind === "nmos");
    const joined = new Set<string>();
    const contact = (x: number, y: number, net: string) => {
      this.add("poly", x - half, y - half, pad, pad, net);
      this.add("contact", x - Math.floor(cw / 2), y - Math.floor(cw / 2), cw, cw, net);
      this.add("metal1", x - half, y - half, pad, pad, net);
    };
    const fits = (x: number, y: number, net: string) =>
      this.fits({ layer: "poly", x: x - half, y: y - half, w: pad, h: pad, net }) && this.fits({ layer: "metal1", x: x - half, y: y - half, w: pad, h: pad, net });

    for (const p of gates.filter(g => g.t.kind === "pmos")) {
      const n = nmos.find(n => !joined.has(n.t.id) && n.s.x === p.s.x && n.s.w === p.s.w && n.t.gate === p.t.gate);
      if (!n) continue;
      const top = p.s.y + p.s.h, bottom = n.s.y, x = p.s.x + Math.floor(p.s.w / 2), middle = Math.floor((top + bottom) / 2);
      // Du milieu vers les bords, la première hauteur libre.
      for (let k = 0; k < bottom - top; k++) {
        const y = middle + (k % 2 ? -1 : 1) * Math.ceil(k / 2);
        if (y - half <= top || y + half >= bottom || !fits(x, y, p.t.gate)) continue;
        this.add("poly", p.s.x, top, p.s.w, bottom - top, p.t.gate);
        contact(x, y, p.t.gate);
        joined.add(p.t.id).add(n.t.id);
        break;
      }
    }
    for (const g of gates.filter(g => !joined.has(g.t.id)).sort((a, b) => a.s.x - b.s.x)) {
      const down = g.t.kind === "pmos", end = down ? g.s.y + g.s.h : g.s.y, x = g.s.x + Math.floor(g.s.w / 2);
      for (let row = 0; row < 8; row++) {
        const offset = half + 1 + row * (pad + r.layers.metal1.spacing);
        const y = down ? end + offset : end - offset;
        const stem = { layer: "poly" as const, x: g.s.x, y: down ? end : y, w: g.s.w, h: Math.abs(y - end), net: g.t.gate };
        if (!fits(x, y, g.t.gate) || !this.fits(stem)) continue;
        this.add(stem.layer, stem.x, stem.y, stem.w, stem.h, g.t.gate);
        contact(x, y, g.t.gate);
        break;
      }
    }
  }

  /** Les morceaux de métal d'un nœud, par ensemble déjà relié. */
  clusters(net: string): Shape[][] {
    const metal = this.layout.shapes.filter(s => (s.layer === "metal1" || s.layer === "metal2") && s.net === net);
    // Seules les formes du nœud comptent (les diffusions ne relient pas deux métaux d'un layout placé).
    const x = extract({ ...this.layout, shapes: this.layout.shapes.filter(s => s.net === net), labels: [] });
    const by = new Map<number, Shape[]>();
    for (const s of metal) {
      const k = x.conductors.find(k => k.shape === s.id)!.net;
      (by.get(k) ?? by.set(k, []).get(k)!).push(s);
    }
    // Les plus grands ensembles d'abord : les autres viennent s'y raccorder.
    return [...by.values()].sort((a, b) => b.length - a.length);
  }

  /**
   * Relie tous les morceaux d'un nœud. `rip` : les fils des autres nœuds peuvent être traversés ; ils sont alors
   * retirés et leurs nœuds renvoyés. Null si un morceau reste isolé.
   */
  route(net: string, rip: boolean): string[] | null {
    const victims = new Set<string>();
    for (let guard = 0; guard < 40; guard++) {
      const [first, ...rest] = this.clusters(net);
      if (!first || !rest.length) return [...victims];
      const path = this.search(net, first, rest, rip);
      if (!path) break;
      const from = this.layout.shapes.length;
      this.draw(path, net);
      const added = this.layout.shapes.slice(from);
      for (const s of added) this.routed.add(s.id);
      if (rip) for (const v of this.ripUp(added, net)) victims.add(v);
    }
    // Échec : les nœuds déjà retirés doivent quand même être refaits.
    return victims.size ? [...victims, net] : null;
  }

  /** Retire tous les fils des nœuds trop proches des formes ajoutées. */
  private ripUp(added: Shape[], net: string): string[] {
    const victims = new Set<string>();
    for (const a of added) for (const o of this.layout.shapes) {
      if (o.layer !== a.layer || o.net === net || !this.routed.has(o.id)) continue;
      const dx = gap(a.x, a.x + a.w, o.x, o.x + o.w), dy = gap(a.y, a.y + a.h, o.y, o.y + o.h);
      if (Math.hypot(dx, dy) >= this.rules.layers[a.layer].spacing) continue;
      victims.add(o.net!);
      const key = `${a.layer} ${a.x >> 2} ${a.y >> 2}`;
      this.history.set(key, (this.history.get(key) ?? 0) + HISTORY_COST);
    }
    this.layout.shapes = this.layout.shapes.filter(s => !(this.routed.has(s.id) && victims.has(s.net!)));
    return [...victims];
  }

  /** A* à deux couches, de l'un des morceaux `from` à l'un des morceaux `to`. */
  private search(net: string, from: Shape[], others: Shape[][], rip: boolean): { x: number; y: number; z: number }[] | null {
    const r = this.rules, half = Math.floor(this.pad / 2);
    const W = this.layout.width + 1, H = this.layout.height + 1, N = W * H;
    // Centres de fil interdits, par couche, et centres de via interdits.
    const blocked = [new Uint8Array(N), new Uint8Array(N)], noVia = new Uint8Array(N);
    const mark = (a: Uint8Array, x1: number, x2: number, y1: number, y2: number) => {
      for (let y = Math.max(0, y1); y <= Math.min(H - 1, y2); y++) for (let x = Math.max(0, x1); x <= Math.min(W - 1, x2); x++) a[y * W + x] = 1;
    };
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++)
      if (x < half || y < half || x > W - 1 - half || y > H - 1 - half) blocked[0]![y * W + x] = blocked[1]![y * W + x] = 1;
    // Surcoût de passage à travers un fil à retirer.
    const toll = [new Float32Array(N), new Float32Array(N)];
    const charge = (z: number, x1: number, x2: number, y1: number, y2: number) => {
      for (let y = Math.max(0, y1); y <= Math.min(H - 1, y2); y++) for (let x = Math.max(0, x1); x <= Math.min(W - 1, x2); x++)
        toll[z]![y * W + x] = RIP_COST + (this.history.get(`${METALS[z]} ${x >> 2} ${y >> 2}`) ?? 0);
    };
    for (const s of this.layout.shapes) {
      const z = METALS.indexOf(s.layer as Metal);
      if (z >= 0 && s.net !== net) {
        const m = r.layers[s.layer].spacing + half;
        const box = [s.x - m + 1, s.x + s.w + m - 1, s.y - m + 1, s.y + s.h + m - 1] as const;
        if (rip && this.routed.has(s.id)) charge(z, ...box);
        else mark(blocked[z]!, ...box);
      }
    }
    const vw = r.layers.via1.width, vh = Math.floor(vw / 2), vs = r.layers.via1.spacing;
    for (const v of this.layout.shapes) {
      // Un via posé par le routeur pour un autre nœud partira avec ses fils.
      if (v.layer !== "via1" || (rip && v.net !== net && this.routed.has(v.id))) continue;
      for (let y = v.y - vs - vw + vh + 1; y < v.y + v.h + vs + vh; y++) for (let x = v.x - vs - vw + vh + 1; x < v.x + v.w + vs + vh; x++) {
        const reuse = v.net === net && x - vh === v.x && y - vh === v.y;
        if (!reuse && x >= 0 && y >= 0 && x < W && y < H) noVia[y * W + x] = 1;
      }
    }

    // Une cellule d'état : position, couche, direction d'arrivée (4 = départ ou via).
    const size = N * 2 * 5;
    const best = new Float64Array(size).fill(Infinity), prev = new Int32Array(size).fill(-1);
    const goal = [new Uint8Array(N), new Uint8Array(N)];
    for (const s of others.flat()) mark(goal[METALS.indexOf(s.layer as Metal)]!, s.x, s.x + s.w, s.y, s.y + s.h);
    // Estimation : distance au cadre du morceau visé le plus proche (jamais surestimée, rapide à calculer).
    const frames = others.map(g => {
      const x = Math.min(...g.map(s => s.x)), y = Math.min(...g.map(s => s.y));
      return { x, y, x2: Math.max(...g.map(s => s.x + s.w)), y2: Math.max(...g.map(s => s.y + s.h)) };
    });
    const h = (x: number, y: number) => {
      let d = Infinity;
      for (const f of frames) d = Math.min(d, gap(x, x, f.x, f.x2) + gap(y, y, f.y, f.y2));
      return d;
    };
    const heap: [number, number][] = [];
    const push = (f: number, state: number) => {
      let i = heap.push([f, state]) - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p]![0] <= f) break;
        heap[i] = heap[p]!;
        i = p;
      }
      heap[i] = [f, state];
    };
    const pop = (): number => {
      const top = heap[0]![1], last = heap.pop()!;
      if (heap.length) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++;
          if (heap[c]![0] >= last[0]) break;
          heap[i] = heap[c]!;
          i = c;
        }
        heap[i] = last;
      }
      return top;
    };
    const relax = (x: number, y: number, z: number, dir: number, cost: number, parent: number) => {
      const state = ((y * W + x) * 2 + z) * 5 + dir;
      if (cost >= best[state]!) return;
      best[state] = cost;
      prev[state] = parent;
      push(cost + h(x, y), state);
    };
    for (const s of from) {
      const z = METALS.indexOf(s.layer as Metal);
      for (let y = s.y; y <= s.y + s.h; y++) for (let x = s.x; x <= s.x + s.w; x++)
        if (x >= 0 && y >= 0 && x < W && y < H && !blocked[z]![y * W + x]) relax(x, y, z, 4, 0, -1);
    }
    const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
    const seen = new Uint8Array(size);
    while (heap.length) {
      const state = pop();
      if (seen[state]) continue;
      seen[state] = 1;
      const dir = state % 5, cell = (state - dir) / 5, z = cell % 2, at = (cell - z) / 2, x = at % W, y = (at - x) / W;
      if (goal[z]![at]) {
        const path: { x: number; y: number; z: number }[] = [];
        for (let s = state; s >= 0; s = prev[s]!) {
          const c = Math.floor(s / 5), cz = c % 2, a = (c - cz) / 2;
          path.unshift({ x: a % W, y: Math.floor(a / W), z: cz });
        }
        return path;
      }
      const cost = best[state]!;
      for (let d = 0; d < 4; d++) {
        if (dir < 4 && d === (dir + 2) % 4) continue;
        const nx = x + DIRS[d]![0], ny = y + DIRS[d]![1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || blocked[z]![ny * W + nx]) continue;
        relax(nx, ny, z, d, cost + (z ? M2_COST : 1) + (dir < 4 && d !== dir ? TURN_COST : 0) + toll[z]![ny * W + nx]!, state);
      }
      if (!blocked[1 - z]![at] && !noVia[at]) relax(x, y, 1 - z, 4, cost + VIA_COST + toll[1 - z]![at]!, state);
    }
    return null;
  }

  /** Rectangles des tronçons droits d'un chemin, avec un via à chaque changement de couche. */
  private draw(path: { x: number; y: number; z: number }[], net: string): void {
    const half = Math.floor(this.pad / 2), pad = this.pad, vw = this.rules.layers.via1.width;
    let start = 0;
    const segment = (a: number, b: number) => {
      const p = path[a]!, q = path[b]!;
      this.add(METALS[p.z]!, Math.min(p.x, q.x) - half, Math.min(p.y, q.y) - half, Math.abs(q.x - p.x) + pad, Math.abs(q.y - p.y) + pad, net);
    };
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1]!, q = path[i]!;
      if (q.z !== p.z) {
        if (i - 1 > start) segment(start, i - 1);
        const vx = p.x - Math.floor(vw / 2), vy = p.y - Math.floor(vw / 2);
        if (!this.layout.shapes.some(s => s.layer === "via1" && s.x === vx && s.y === vy)) this.add("via1", vx, vy, vw, vw, net);
        for (const layer of METALS) this.add(layer, p.x - half, p.y - half, pad, pad, net);
        start = i;
      } else {
        const next = path[i + 1];
        // Fin du tronçon : dernier point, ou coude.
        if (!next || (next.z === q.z && (next.x - q.x !== q.x - p.x || next.y - q.y !== q.y - p.y))) { segment(start, i); start = i; }
      }
    }
  }

  /** Comble les petits écarts entre deux formes d'un même nœud (permis : elles sont reliées par ailleurs). */
  fillNotches(): void {
    for (let pass = 0; pass < 20; pass++) {
      const errors = drc(this.layout, this.rules);
      let fixed = false;
      for (const e of errors) {
        if (e.rule !== "spacing" || e.layer === "via1" || e.layer === "contact") continue;
        const [a, b] = e.shapes.map(id => this.layout.shapes.find(s => s.id === id)!);
        if (!a || !b || !a.net || a.net !== b.net) continue;
        const min = this.rules.layers[e.layer].width;
        const range = (a1: number, a2: number, b1: number, b2: number): [number, number] => {
          let lo = Math.max(a1, b1), hi = Math.min(a2, b2);
          if (lo > hi) [lo, hi] = [hi - 1, lo + 1];
          const grow = Math.max(0, min - (hi - lo));
          return [lo - Math.floor(grow / 2), hi + Math.ceil(grow / 2)];
        };
        const [x1, x2] = range(a.x, a.x + a.w, b.x, b.x + b.w), [y1, y2] = range(a.y, a.y + a.h, b.y, b.y + b.h);
        this.add(e.layer, x1, y1, x2 - x1, y2 - y1, a.net);
        if (drc(this.layout, this.rules).length < errors.length) { fixed = true; break; }
        this.layout.shapes.pop();
      }
      if (!fixed) return;
    }
  }
}

/** Demi-périmètre du rectangle qui entoure les morceaux d'un nœud : les nœuds courts passent d'abord. */
function span(shapes: Shape[]): number {
  return Math.max(...shapes.map(s => s.x + s.w)) - Math.min(...shapes.map(s => s.x))
    + Math.max(...shapes.map(s => s.y + s.h)) - Math.min(...shapes.map(s => s.y));
}

export function autoLayout(c: Circuit, rules: Rules, cell: string, timeLimit = TIME_LIMIT): AutoResult {
  let best: (AutoResult & { score: number }) | null = null;
  const deadline = Date.now() + timeLimit;
  for (const extra of CHANNELS) {
    if (best && Date.now() > deadline) break;
    const b = new Builder(place(c, rules, cell, extra), rules);
    b.gateContacts(c);
    const metal = b.layout.shapes.filter(s => s.layer === "metal1" && s.net);
    const nets = [...new Set(metal.map(s => s.net!))];
    // Alimentations d'abord, puis les nœuds les plus courts.
    const supply = (n: string) => (n === "VDD" || n === "GND" ? 0 : 1);
    const size = new Map(nets.map(n => [n, supply(n) ? span(metal.filter(s => s.net === n)) : 0]));
    const queue = [...nets].sort((a, z) => supply(a) - supply(z) || size.get(a)! - size.get(z)!);
    for (let budget = nets.length * TRIES; queue.length && budget > 0 && Date.now() <= deadline; budget--) {
      const net = queue.shift()!;
      const direct = b.route(net, false);
      if (direct) continue;
      for (const v of b.route(net, true) ?? []) if (!queue.includes(v)) queue.push(v);
    }
    const unrouted = nets.filter(n => b.clusters(n).length > 1).sort();
    b.fillNotches();
    const errors = drc(b.layout, rules), comparison = lvs(c, extract(b.layout), b.layout);
    const complete = !errors.length && comparison.match;
    if (complete) return { layout: b.layout, complete, unrouted };
    const score = unrouted.length * 1000 + comparison.issues.length * 100 + errors.length * 10;
    if (!best || score < best.score) best = { layout: b.layout, complete, unrouted, score };
  }
  const { score: _, ...result } = best!;
  return result;
}
