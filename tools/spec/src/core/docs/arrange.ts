import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { boundsOf, containedObjects } from "../model/objectOps.ts";
import { union, type Box } from "../geometry/geometry.ts";
import { layered, type LayerEdge, type LayerNode } from "../geometry/layered.ts";
import { PITCH, blockProps } from "../blocks/blocks.ts";
import { connectorProps, endObject, isFree, resolveEnd, type End } from "../connectors/connectors.ts";
import { stateProps } from "../fsm/fsm.ts";

/**
 * Rangement automatique d'un schéma ou d'une machine à états : le flux va de gauche à droite, les ports reliés se font
 * face. Le dessin reste où il est (même coin haut gauche, ramené dans les marges) ; les objets verrouillés, les textes et
 * les pages modèles ne bougent pas.
 */

/** Pas vertical : la moitié du pas des ports, car un port seul tombe à 2,5 mm ou à 5 mm du bord selon le bloc. */
const STEP = PITCH / 2;

const NODE = new Set(["block", "state", "shape"]);

/** Objets reliés par des fils aux objets donnés (tous ceux de la page si la liste est vide). */
export function diagramOf(doc: SpecDocument, page: Id, seeds: Id[]): Id[] {
  const near = new Map<Id, Id[]>(), link = (a: Id, b: Id) => near.set(a, [...(near.get(a) ?? []), b]);
  const node = (id: Id | null) => { const o = id ? doc.objects[id] : undefined; return o && o.page === page && NODE.has(o.type) && !o.locked && !o.hidden ? o.id : null; };
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector" || o.page !== page) continue;
    const c = connectorProps(o), a = node(endObject(c.from)), b = node(endObject(c.to));
    if (a && b) { link(a, b); link(b, a); }
  }
  // Un fil choisi désigne ce qu'il relie.
  const start = seeds.flatMap(id => { const o = doc.objects[id]; if (o?.type !== "connector") return [id]; const c = connectorProps(o); return [endObject(c.from), endObject(c.to)].filter(x => x !== null); });
  const seen = new Set<Id>(), stack = seeds.length ? start.filter(id => near.has(id)) : [...near.keys()];
  while (stack.length) { const id = stack.pop()!; if (!seen.has(id)) { seen.add(id); stack.push(...near.get(id)!); } }
  return doc.pages.find(p => p.id === page)?.order.filter(id => seen.has(id)) ?? [];
}

export interface Arranged { count: number; /** Le résultat tient dans les marges de la page. */ fits: boolean }

/** Range les objets donnés (au moins deux, tous de la même page). Les fils sont à retracer ensuite (`relayoutConnectors`). */
export function arrange(doc: SpecDocument, ids: Id[]): Arranged | null {
  const objs = ids.map(id => doc.objects[id]!).filter(o => o && NODE.has(o.type) && !o.locked), page = doc.pages.find(p => p.id === objs[0]?.page);
  if (objs.length < 2 || !page || objs.some(o => o.page !== page.id)) return null;
  const set = new Set(objs.map(o => o.id)), old = union(objs.map(boundsOf))!;
  const states = objs.every(o => o.type === "state");
  const wires = Object.values(doc.objects).filter(o => o.type === "connector" && o.page === page.id);
  const input = (o: SpecObject) => (o.type === "state" ? !!stateProps(o).initial : o.type === "block" && blockProps(o).form === "input");
  const boxes = new Map(objs.map(o => [o.id, boundsOf(o)]));

  const nodes: LayerNode[] = objs.map(o => {
    const b = boxes.get(o.id)!;
    return { id: o.id, w: b.w, h: b.h, rank: states ? b.x + b.y / 1000 : b.y + b.x / 1000, first: input(o), late: o.type === "block" && blockProps(o).form === "const" };
  });
  const edges: LayerEdge[] = [];
  const height = (e: End) => { const id = endObject(e)!, b = boxes.get(id)!; return "angle" in e ? b.h / 2 : (resolveEnd(i => doc.objects[i], e)?.y ?? b.y + b.h / 2) - b.y; };
  /** Sens du signal : de la sortie vers l'entrée, quel que soit le sens où le fil a été tiré. */
  const isIn = (e: End) => "port" in e && blockProps(doc.objects[e.obj]!).ports.find(p => p.id === e.port)?.dir === "in";
  for (const w of wires) {
    const c = connectorProps(w), a = endObject(c.from), b = endObject(c.to);
    if (!a || !b || a === b || !set.has(a) || !set.has(b)) continue;
    const swap = isIn(c.from) && !isIn(c.to), [s, t] = swap ? [c.to, c.from] : [c.from, c.to];
    const from = endObject(s)!, to = endObject(t)!;
    edges.push({ from, to, ay: height(s), by: height(t) });
  }

  // Écarts généreux, resserrés si la page est trop étroite. Les étiquettes des transitions demandent plus de place.
  const [mt, mr, mb, ml] = page.margins, roomW = page.size.w - ml - mr, roomH = page.size.h - mt - mb;
  const labelled = wires.some(w => { const c = connectorProps(w); return c.label && set.has(endObject(c.from) ?? "") && set.has(endObject(c.to) ?? ""); });
  let place = new Map<string, { x: number; y: number }>(), size: Box = { x: 0, y: 0, w: 0, h: 0 };
  for (const gapX of labelled ? [35, 30, 25, 20, 15] : [25, 20, 15, 10]) {
    place = layered(nodes, edges, { gapX, gapY: states ? 20 : 10, grid: PITCH, step: STEP });
    size = union(nodes.map(n => ({ ...place.get(n.id)!, w: n.w, h: n.h })))!;
    if (size.w <= roomW) break;
  }
  const inside = (v: number, len: number, lo: number, room: number) => Math.max(lo, Math.min(v, lo + room - len));
  // Vers le bas et la droite sur la grille : rester dans la marge.
  const x0 = Math.ceil((inside(old.x, size.w, ml, roomW) - 1e-6) / PITCH) * PITCH, y0 = Math.ceil((inside(old.y, size.h, mt, roomH) - 1e-6) / PITCH) * PITCH;

  // Cadres qui entourent tout le schéma : ils se referment autour du résultat, avec les mêmes bords.
  const frames = page.order.map(id => doc.objects[id]!).filter(o => o.type === "shape" && !set.has(o.id) && !o.locked && ["zone", "container"].includes(o.props.shape as string))
    .filter(f => { const inn = new Set(containedObjects(doc, f.id)); return objs.every(o => inn.has(o.id)); })
    .map(f => ({ f, l: old.x - f.x, t: old.y - f.y, r: f.x + f.w - old.x - old.w, b: f.y + f.h - old.y - old.h }));

  const moved = new Map<Id, { dx: number; dy: number }>();
  for (const o of objs) {
    const p = place.get(o.id)!, b = boxes.get(o.id)!, dx = x0 + p.x - b.x, dy = y0 + p.y - b.y;
    o.x += dx; o.y += dy;
    moved.set(o.id, { dx, dy });
  }
  for (const w of wires) {
    const c = connectorProps(w), a = moved.get(endObject(c.from) ?? ""), b = moved.get(endObject(c.to) ?? "");
    if (!a && !b) continue;
    const { waypoints: _w, ...rest } = c;
    const follow = (e: End, by?: { dx: number; dy: number }): End => (isFree(e) && by ? { x: e.x + by.dx, y: e.y + by.dy } : e);
    w.props = { ...rest, from: follow(c.from, b), to: follow(c.to, a) } as unknown as Record<string, unknown>;
  }
  const now = union(objs.map(boundsOf))!;
  for (const { f, l, t, r, b } of frames) Object.assign(f, { x: now.x - l, y: now.y - t, w: now.w + l + r, h: now.h + t + b });
  return { count: objs.length, fits: now.x + now.w <= page.size.w - mr + 1e-6 && now.y + now.h <= page.size.h - mb + 1e-6 };
}
