import type { Layer, Layout, Shape } from "./types.ts";

/**
 * Extraction de la connectivité d'un layout, à partir des seules formes (les champs `net` sont ignorés).
 *
 *  - Conducteurs : diffusions, polysilicium, métal 1, métal 2. Deux formes d'une même couche qui se recouvrent ou se
 *    touchent par un bord (pas seulement par un coin) sont reliées.
 *  - Un contact relie le métal 1 au polysilicium ou à la diffusion qu'il recouvre ; un via relie métal 1 et métal 2.
 *  - Là où le polysilicium traverse une diffusion se forme un transistor : le canal coupe la diffusion en deux
 *    morceaux, la source et le drain.
 *  - Les étiquettes de port nomment le conducteur sous leur point (métal 1 d'abord).
 */

export interface Box { x: number; y: number; w: number; h: number }

export interface Conductor extends Box {
  layer: "ndiff" | "pdiff" | "poly" | "metal1" | "metal2";
  /** Forme d'origine (une diffusion coupée par des grilles donne plusieurs morceaux). */
  shape: string;
  net: number;
}

export interface ExtractedTransistor {
  kind: "nmos" | "pmos";
  gate: number;
  /** Nœuds de part et d'autre du canal : `a` à gauche (ou en haut), `b` à droite (ou en bas). */
  a: number;
  b: number;
  w: number;
  l: number;
  channel: Box;
  /** Groupes des formes de polysilicium qui forment la grille. */
  groups: string[];
  shapes: string[];
  /** Morceaux de diffusion de chaque côté. */
  aBox: Box;
  bBox: Box;
  gateBox: Box;
}

export interface Fault { message: string; shapes: string[] }

export interface Extraction {
  conductors: Conductor[];
  transistors: ExtractedTransistor[];
  /** Nœud désigné par chaque étiquette de port. */
  labels: { text: string; net: number; x: number; y: number }[];
  faults: Fault[];
}

const overlapX = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
const overlapY = (a: Box, b: Box) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
/** Recouvrement de surface non nulle. */
export const overlaps = (a: Box, b: Box) => overlapX(a, b) > 0 && overlapY(a, b) > 0;
/** Recouvrement ou bord commun. */
export const touching = (a: Box, b: Box) => {
  const x = overlapX(a, b), y = overlapY(a, b);
  return (x > 0 && y >= 0) || (y > 0 && x >= 0);
};
export const intersect = (a: Box, b: Box): Box => ({
  x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), w: overlapX(a, b), h: overlapY(a, b)
});

/** `a` privé de `hole` : jusqu'à quatre rectangles. */
export function subtract(a: Box, hole: Box): Box[] {
  if (!overlaps(a, hole)) return [a];
  const i = intersect(a, hole), out: Box[] = [];
  if (i.y > a.y) out.push({ x: a.x, y: a.y, w: a.w, h: i.y - a.y });
  if (i.y + i.h < a.y + a.h) out.push({ x: a.x, y: i.y + i.h, w: a.w, h: a.y + a.h - i.y - i.h });
  if (i.x > a.x) out.push({ x: a.x, y: i.y, w: i.x - a.x, h: i.h });
  if (i.x + i.w < a.x + a.w) out.push({ x: i.x + i.w, y: i.y, w: a.x + a.w - i.x - i.w, h: i.h });
  return out;
}

class Union {
  private readonly p: number[] = [];
  add(): number { this.p.push(this.p.length); return this.p.length - 1; }
  find(i: number): number { return this.p[i] === i ? i : (this.p[i] = this.find(this.p[i]!)); }
  join(a: number, b: number): void { this.p[this.find(a)] = this.find(b); }
}

const bounds = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
};

export function extract(layout: Layout): Extraction {
  const of = (layer: Layer) => layout.shapes.filter(s => s.layer === layer);
  const polys = of("poly");
  const faults: Fault[] = [];
  const u = new Union();
  const conductors: (Conductor & { u: number })[] = [];
  const addConductor = (layer: Conductor["layer"], box: Box, shape: string) =>
    conductors.push({ layer, x: box.x, y: box.y, w: box.w, h: box.h, shape, net: 0, u: u.add() });

  for (const s of polys) addConductor("poly", s, s.id);
  for (const s of of("metal1")) addConductor("metal1", s, s.id);
  for (const s of of("metal2")) addConductor("metal2", s, s.id);

  // Diffusions privées du polysilicium ; les intersections sont les canaux.
  const channels: { kind: "nmos" | "pmos"; box: Box; poly: Shape; diff: Shape }[] = [];
  for (const [layer, kind] of [["ndiff", "nmos"], ["pdiff", "pmos"]] as const) {
    for (const d of of(layer)) {
      let parts: Box[] = [d];
      for (const p of polys) {
        if (!overlaps(d, p)) continue;
        channels.push({ kind, box: intersect(d, p), poly: p, diff: d });
        parts = parts.flatMap(part => subtract(part, p));
      }
      for (const part of parts) addConductor(layer, part, d.id);
    }
  }
  for (let i = 0; i < conductors.length; i++)
    for (let j = i + 1; j < conductors.length; j++) {
      const a = conductors[i]!, b = conductors[j]!;
      if (a.layer === b.layer && touching(a, b)) u.join(a.u, b.u);
    }

  // Contacts et vias.
  for (const c of of("contact")) {
    const metal = conductors.filter(k => k.layer === "metal1" && overlaps(k, c));
    const lower = conductors.filter(k => (k.layer === "poly" || k.layer === "ndiff" || k.layer === "pdiff") && overlaps(k, c));
    if (channels.some(ch => overlaps(ch.box, c))) faults.push({ message: `Contact ${c.id} posé sur une grille.`, shapes: [c.id] });
    if (!metal.length || !lower.length) {
      faults.push({ message: `Contact ${c.id} : ${!metal.length ? "pas de métal 1 au-dessus" : "ni polysilicium ni diffusion en dessous"}.`, shapes: [c.id] });
      continue;
    }
    for (const k of [...metal, ...lower]) u.join(metal[0]!.u, k.u);
  }
  for (const v of of("via1")) {
    const m1 = conductors.filter(k => k.layer === "metal1" && overlaps(k, v));
    const m2 = conductors.filter(k => k.layer === "metal2" && overlaps(k, v));
    if (!m1.length || !m2.length) {
      faults.push({ message: `Via ${v.id} : il manque le métal ${!m1.length ? "1" : "2"}.`, shapes: [v.id] });
      continue;
    }
    for (const k of [...m1, ...m2]) u.join(m1[0]!.u, k.u);
  }

  const ids = new Map<number, number>();
  for (const k of conductors) {
    const root = u.find(k.u);
    if (!ids.has(root)) ids.set(root, ids.size);
    k.net = ids.get(root)!;
  }

  // Un transistor par ensemble de canaux jointifs de même type.
  const group = new Union();
  channels.forEach(() => group.add());
  for (let i = 0; i < channels.length; i++)
    for (let j = i + 1; j < channels.length; j++)
      if (channels[i]!.kind === channels[j]!.kind && touching(channels[i]!.box, channels[j]!.box)) group.join(i, j);
  const sets = new Map<number, typeof channels>();
  channels.forEach((ch, i) => { const r = group.find(i); (sets.get(r) ?? sets.set(r, []).get(r)!).push(ch); });

  const transistors: ExtractedTransistor[] = [];
  for (const set of sets.values()) {
    const kind = set[0]!.kind, box = bounds(set.map(s => s.box));
    const shapes = [...new Set(set.flatMap(s => [s.poly.id, s.diff.id]))];
    const polyShapes = [...new Set(set.map(s => s.poly))];
    const diffLayer = kind === "nmos" ? "ndiff" : "pdiff";
    const sides = { left: [] as Conductor[], right: [] as Conductor[], top: [] as Conductor[], bottom: [] as Conductor[] };
    for (const k of conductors) {
      if (k.layer !== diffLayer) continue;
      for (const { box: c } of set) {
        if (overlapY(k, c) > 0 && k.x + k.w === c.x) sides.left.push(k);
        else if (overlapY(k, c) > 0 && k.x === c.x + c.w) sides.right.push(k);
        else if (overlapX(k, c) > 0 && k.y + k.h === c.y) sides.top.push(k);
        else if (overlapX(k, c) > 0 && k.y === c.y + c.h) sides.bottom.push(k);
      }
    }
    // Courant horizontal (grille verticale) ou vertical.
    const horizontal = sides.left.length > 0 && sides.right.length > 0;
    const first = horizontal ? sides.left : sides.top, second = horizontal ? sides.right : sides.bottom;
    const netsA = new Set(first.map(k => k.net)), netsB = new Set(second.map(k => k.net));
    if (!first.length || !second.length) {
      faults.push({ message: `Transistor incomplet : le polysilicium ne traverse pas entièrement la diffusion (${shapes.join(", ")}).`, shapes });
      continue;
    }
    if (netsA.size > 1 || netsB.size > 1) faults.push({ message: `Transistor de forme ambiguë (${shapes.join(", ")}) : un côté du canal touche plusieurs nœuds.`, shapes });
    const a = first[0]!.net, b = second[0]!.net;
    const gate = conductors.find(k => k.layer === "poly" && k.shape === set[0]!.poly.id)!.net;
    transistors.push({
      kind, gate, a, b,
      w: horizontal ? box.h : box.w, l: horizontal ? box.w : box.h,
      channel: box, shapes,
      groups: [...new Set(polyShapes.map(s => s.group).filter((g): g is string => !!g))],
      aBox: first[0]!, bBox: second[0]!, gateBox: set[0]!.poly
    });
  }

  const labels: Extraction["labels"] = [];
  const priority: Conductor["layer"][] = ["metal1", "metal2", "poly", "ndiff", "pdiff"];
  for (const l of layout.labels) {
    if (!l.port) continue;
    const under = priority.map(layer => conductors.find(k => k.layer === layer && l.x >= k.x && l.x <= k.x + k.w && l.y >= k.y && l.y <= k.y + k.h)).find(Boolean);
    if (under) labels.push({ text: l.text, net: under.net, x: l.x, y: l.y });
    else faults.push({ message: `L'étiquette « ${l.text} » n'est posée sur aucun conducteur.`, shapes: [] });
  }
  return { conductors: conductors.map(({ u: _, ...k }) => k), transistors, labels, faults };
}
