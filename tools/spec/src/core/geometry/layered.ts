/**
 * Mise en page en couches d'un graphe orienté (méthode de Sugiyama) : chaque nœud à droite de ce qui l'alimente, l'ordre
 * dans chaque couche choisi pour croiser le moins de fils, puis les hauteurs pour que les fils soient droits.
 * Pur : des boîtes et des liens entrent, des positions sortent.
 */

export interface LayerNode {
  id: string;
  w: number;
  h: number;
  /** Ordre de préférence (position actuelle) : départage les choix égaux, pour bouger le moins possible. */
  rank: number;
  /** Première couche imposée (entrée du schéma, état initial). */
  first?: boolean;
  /** Nœud qui se place juste avant ce qu'il alimente (constante). */
  late?: boolean;
}
/** Lien ; `ay` et `by` : hauteur de l'accroche dans chaque boîte, pour aligner les ports et non les centres. */
export interface LayerEdge { from: string; to: string; ay: number; by: number }
export interface LayeredOptions { gapX: number; gapY: number; /** Pas des abscisses, et pas des hauteurs. */ grid: number; step: number }

interface Cell { id: string; layer: number; w: number; h: number; y: number; at: number; dummy: boolean }
interface Link { a: Cell; b: Cell; ay: number; by: number }

export function layered(nodes: LayerNode[], edges: LayerEdge[], o: LayeredOptions): Map<string, { x: number; y: number }> {
  const byId = new Map(nodes.map(n => [n.id, n])), sorted = [...nodes].sort((a, b) => Number(!!b.first) - Number(!!a.first) || a.rank - b.rank);
  const real = edges.filter(e => e.from !== e.to && byId.has(e.from) && byId.has(e.to));
  const flow = acyclic(sorted, real), layer = layersOf(sorted, flow);

  // Nœuds fictifs : un lien qui saute des couches réserve son passage.
  const cells = new Map<string, Cell>(nodes.map(n => [n.id, { id: n.id, layer: layer.get(n.id)!, w: n.w, h: n.h, y: 0, at: 0, dummy: false }]));
  const cols: Cell[][] = Array.from({ length: Math.max(...layer.values(), 0) + 1 }, () => []);
  for (const n of sorted) { const c = cells.get(n.id)!; cols[c.layer]!.push(c); }
  const links: Link[] = [];
  for (const [i, e] of flow.entries()) {
    let a = cells.get(e.from)!, ay = e.ay;
    const end = cells.get(e.to)!;
    for (let l = a.layer + 1; l < end.layer; l++) {
      const d: Cell = { id: `~${i}.${l}`, layer: l, w: 0, h: 0, y: 0, at: 0, dummy: true };
      cols[l]!.push(d);
      links.push({ a, b: d, ay, by: 0 });
      a = d; ay = 0;
    }
    links.push({ a, b: end, ay, by: e.by });
  }
  order(cols, links);
  heights(cols, links, o);

  const out = new Map<string, { x: number; y: number }>(), snap = (v: number, by: number) => Math.round(v / by) * by;
  let x = 0;
  const top = Math.min(...[...cells.values()].map(c => c.y));
  for (const col of cols) {
    const w = Math.max(0, ...col.map(c => c.w));
    for (const c of col) if (!c.dummy) out.set(c.id, { x: x + snap((w - c.w) / 2, o.grid), y: snap(c.y - top, o.step) });
    x += Math.ceil((w + o.gapX) / o.grid) * o.grid;
  }
  return out;
}

/** Retourne les liens qui ferment une boucle : le reste se range de gauche à droite. */
function acyclic(nodes: LayerNode[], edges: LayerEdge[]): LayerEdge[] {
  const out = new Map<string, LayerEdge[]>(), state = new Map<string, 1 | 2>(), back = new Set<LayerEdge>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e]);
  const into = new Set(edges.map(e => e.to));
  // Départs d'abord (nœuds sans entrée), pour ne retourner que de vraies boucles.
  const starts = [...nodes].sort((a, b) => Number(!!b.first) - Number(!!a.first) || Number(into.has(a.id)) - Number(into.has(b.id)));
  for (const s of starts) {
    if (state.has(s.id)) continue;
    const stack: [string, number][] = [[s.id, 0]];
    state.set(s.id, 1);
    while (stack.length) {
      const top = stack.at(-1)!, e = out.get(top[0])?.[top[1]++];
      if (!e) { state.set(top[0], 2); stack.pop(); }
      else if (state.get(e.to) === 1) back.add(e);
      else if (!state.has(e.to)) { state.set(e.to, 1); stack.push([e.to, 0]); }
    }
  }
  return edges.map(e => (back.has(e) ? { from: e.to, to: e.from, ay: e.by, by: e.ay } : e));
}

/** Couche de chaque nœud : une de plus que la plus lointaine de ses sources. */
function layersOf(nodes: LayerNode[], edges: LayerEdge[]): Map<string, number> {
  const layer = new Map(nodes.map(n => [n.id, 0])), deg = new Map(nodes.map(n => [n.id, 0])), out = new Map<string, string[]>();
  for (const e of edges) { deg.set(e.to, deg.get(e.to)! + 1); out.set(e.from, [...(out.get(e.from) ?? []), e.to]); }
  const queue = nodes.filter(n => !deg.get(n.id)).map(n => n.id);
  for (let i = 0; i < queue.length; i++) for (const t of out.get(queue[i]!) ?? []) {
    layer.set(t, Math.max(layer.get(t)!, layer.get(queue[i]!)! + 1));
    deg.set(t, deg.get(t)! - 1);
    if (!deg.get(t)) queue.push(t);
  }
  for (const n of nodes) if (n.late && out.has(n.id)) layer.set(n.id, Math.max(0, Math.min(...out.get(n.id)!.map(t => layer.get(t)!)) - 1));
  return layer;
}

const crossings = (links: Link[]): number => {
  let n = 0;
  const by = new Map<number, Link[]>();
  for (const l of links) by.set(l.a.layer, [...(by.get(l.a.layer) ?? []), l]);
  for (const ls of by.values()) for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
    const p = ls[i]!, q = ls[j]!, da = p.a.at - q.a.at || p.ay - q.ay, db = p.b.at - q.b.at || p.by - q.by;
    if (da * db < 0) n++;
  }
  return n;
};

/** Ordre dans les couches : barycentres, dans un sens puis dans l'autre ; le meilleur passage est gardé. */
function order(cols: Cell[][], links: Link[]): void {
  const number = () => { for (const c of cols) c.forEach((n, i) => { n.at = i; }); };
  number();
  let best = cols.map(c => [...c]), least = crossings(links);
  for (let pass = 0; pass < 12 && least > 0; pass++) {
    const down = pass % 2 === 0;
    for (const col of down ? cols : [...cols].reverse()) {
      const want = new Map<Cell, number>();
      for (const n of col) {
        const near = links.filter(l => (down ? l.b : l.a) === n).map(l => (down ? l.a.at + l.ay / 1000 : l.b.at + l.by / 1000));
        want.set(n, near.length ? near.reduce((a, b) => a + b, 0) / near.length : n.at);
      }
      col.sort((a, b) => want.get(a)! - want.get(b)! || a.at - b.at);
      col.forEach((n, i) => { n.at = i; });
    }
    const n = crossings(links);
    if (n < least) { least = n; best = cols.map(c => [...c]); }
  }
  cols.forEach((c, i) => c.splice(0, c.length, ...best[i]!));
  number();
}

/** Hauteurs : chaque nœud vise la moyenne de ses voisins (accroche contre accroche), sans chevauchement ni échange. */
function heights(cols: Cell[][], links: Link[], o: LayeredOptions): void {
  const gap = (a: Cell, b: Cell) => (a.dummy && b.dummy ? o.grid : a.dummy || b.dummy ? Math.max(o.grid, o.gapY / 2) : o.gapY);
  for (const col of cols) { let y = 0; col.forEach((n, i) => { if (i) y += gap(col[i - 1]!, n); n.y = y; y += n.h; }); }
  for (let pass = 0; pass < 16; pass++) {
    const down = pass % 2 === 0;
    for (const col of down ? cols : [...cols].reverse()) {
      const want = col.map(n => {
        const near = links.flatMap(l => (l.b === n && (down || pass > 11) ? [l.a.y + l.ay - l.by] : l.a === n && (!down || pass > 11) ? [l.b.y + l.by - l.ay] : [])).sort((a, b) => a - b);
        return near.length ? (near[(near.length - 1) >> 1]! + near[near.length >> 1]!) / 2 : n.y;
      });
      settle(col, want, gap, o.step);
    }
  }
}

/** Place une couche au plus près des hauteurs voulues : les nœuds qui se gênent forment un bloc, centré sur leur moyenne. */
function settle(col: Cell[], want: number[], gap: (a: Cell, b: Cell) => number, step: number): void {
  const offs: number[] = [];
  col.forEach((n, i) => offs.push(i ? offs[i - 1]! + col[i - 1]!.h + gap(col[i - 1]!, n) : 0));
  const groups: { sum: number; n: number; from: number }[] = [];
  want.forEach((w, i) => {
    groups.push({ sum: w - offs[i]!, n: 1, from: i });
    while (groups.length > 1) {
      const b = groups.at(-1)!, a = groups.at(-2)!;
      if (a.sum / a.n <= b.sum / b.n) break;
      groups.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n, from: a.from });
    }
  });
  groups.forEach((g, k) => {
    const base = Math.round(g.sum / g.n / step) * step;
    for (let i = g.from; i < (groups[k + 1]?.from ?? col.length); i++) col[i]!.y = base + offs[i]!;
  });
}
