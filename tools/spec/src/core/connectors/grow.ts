import { blockProps, portPlaces, type Port } from "../blocks/blocks.ts";
import { newPort } from "../blocks/catalog.ts";
import { circleOf } from "../fsm/fsm.ts";
import { boundsOf } from "../model/objectOps.ts";
import { newId } from "../model/ids.ts";
import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { connectorProps, createConnector, createTransition, relayoutConnector, type End } from "./connectors.ts";

/**
 * Schéma au clavier : à partir d'un bloc, d'un état ou d'une forme, l'objet suivant, posé à la première place libre, en
 * face du port, et déjà relié.
 *   →  la suite (sa sortie va à l'entrée du nouveau)      ←  le bloc qui l'alimente, l'état d'à côté
 *   ↓ ↑  une branche : même source que l'objet de départ ; pour un état ou une forme, un voisin relié au départ.
 */
export type Dir = "right" | "left" | "down" | "up";

/** Espace entre deux objets (mm) : la place d'un fil et de son étiquette. */
export const GAP = 15;
const GAP_STATE = 20, GAP_Y = 10;

/** Objets dont on peut faire partir une suite. */
export const canGrow = (o: SpecObject | undefined): o is SpecObject =>
  !!o && !o.locked && !o.rot && (o.type === "state" || (o.type === "block" && !blockProps(o).symbol) || (o.type === "shape" && ["rect", "ellipse", "diamond", "container", "note"].includes(String(o.props.shape))));

const wires = (doc: SpecDocument) => Object.values(doc.objects).filter(o => o.type === "connector").map(o => connectorProps(o));
const at = (e: End, obj: Id, port?: string) => "obj" in e && e.obj === obj && (port === undefined || ("port" in e && e.port === port));

const CONTROL = /^(n?rst|reset|we|re|en|ce|cs|sel|op|irq|start|wr_en|rd_en)(_?n)?$/i;

/** Port d'un bloc où brancher : un libre d'abord, sur le côté attendu ; un bloc sans port de ce sens en reçoit un. */
export function portFor(doc: SpecDocument, o: SpecObject, way: "in" | "out", like?: Port): Port {
  const all = blockProps(o).ports.filter(p => (p.dir === way || p.dir === "inout") && !p.clock), side = way === "in" ? "left" : "right";
  const used = new Set(wires(doc).flatMap(c => [c.from, c.to]).flatMap(e => ("port" in e && e.obj === o.id ? [e.port] : [])));
  // Les données avant les commandes : on ne branche pas un bus sur « we » ou « sel » quand « addr » est libre.
  const good = all.map(p => ({ p, k: (p.side === side ? 0 : 2) + (CONTROL.test(p.name) ? 1 : 0) })).sort((a, b) => a.k - b.k).map(x => x.p);
  // Une entrée ne reçoit qu'un fil ; une sortie peut en nourrir plusieurs.
  const free = good.find(p => !used.has(p.id)) ?? (way === "out" ? good[0] : undefined);
  if (free) return free;
  const names = new Set(blockProps(o).ports.map(p => p.name)), base = way;
  let n = 0;
  while (names.has(`${base}${n}`)) n++;
  const pt = newPort({ name: names.has(base) ? `${base}${n}` : base, dir: way, width: like?.width ?? 1, side });
  o.props = { ...o.props, ports: [...blockProps(o).ports, pt] };
  return pt;
}

/** Première ordonnée libre à partir de `y`, dans un sens ou des deux côtés ; `null` si la page n'a plus de place. */
function freeY(doc: SpecDocument, o: SpecObject, y: number, way: 1 | -1 | 0): number | null {
  const page = doc.pages.find(p => p.id === o.page)!, others = page.order.map(id => doc.objects[id]).filter((x): x is SpecObject => !!x && x.id !== o.id && !x.hidden && x.type !== "connector" && !(x.type === "shape" && ["zone", "container"].includes(String(x.props.shape)))).map(boundsOf);
  const clear = (v: number) => v >= 0 && v + o.h <= page.size.h && !others.some(b => b.x < o.x + o.w + 3 && b.x + b.w > o.x - 3 && b.y < v + o.h + 4 && b.y + b.h > v - 4);
  for (let d = 0; d < page.size.h; d += 2.5) for (const s of way ? [way] : [1, -1]) if (clear(y + s * d)) return y + s * d;
  return null;
}

const facing = (o: SpecObject, side: "left" | "right" | "top" | "bottom"): End => ({ obj: o.id, anchor: { side, t: 0.5 } });
const placeOf = (o: SpecObject, id: string) => portPlaces(o).find(p => p.port.id === id);

/** Courbure qui contourne l'état posé entre les deux (0 : la voie est libre). */
function crossed(doc: SpecDocument, a: SpecObject, b: SpecObject): number {
  const p = circleOf(a), q = circleOf(b), len = Math.hypot(q.cx - p.cx, q.cy - p.cy);
  let need = 0;
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "state" || o.page !== a.page || o === a || o === b) continue;
    const c = circleOf(o), t = ((c.cx - p.cx) * (q.cx - p.cx) + (c.cy - p.cy) * (q.cy - p.cy)) / (len * len);
    if (t <= 0 || t >= 1) continue;
    if (Math.abs((c.cx - p.cx) * (q.cy - p.cy) - (c.cy - p.cy) * (q.cx - p.cx)) / len < o.w / 2 + 2) need = Math.max(need, o.w / 2 + 8);
  }
  return need;
}

/** Relie deux objets comme on le ferait à la main : ports de blocs, transition d'états, flèche entre bords qui se font face. */
export function link(doc: SpecDocument, a: SpecObject, b: SpecObject, label?: string): SpecObject {
  const id = newId("o");
  let c: SpecObject;
  if (a.type === "state" && b.type === "state") {
    c = createTransition(doc, id, a.page, a.id, b.id, label);
    const over = a !== b && !connectorProps(c).bend ? crossed(doc, a, b) : 0;
    if (over) { c.props = { ...c.props, bend: over }; relayoutConnector(doc, c); }
  }
  else {
    const dx = b.x + b.w / 2 - (a.x + a.w / 2), dy = b.y + b.h / 2 - (a.y + a.h / 2), flat = Math.abs(dx) >= Math.abs(dy);
    const [sa, sb] = flat ? (dx >= 0 ? ["right", "left"] as const : ["left", "right"] as const) : dy >= 0 ? ["bottom", "top"] as const : ["top", "bottom"] as const;
    const out = a.type === "block" ? portFor(doc, a, "out") : null, into = b.type === "block" ? portFor(doc, b, "in", out ?? undefined) : null;
    const end = (o: SpecObject, p: Port | null, side: "left" | "right" | "top" | "bottom"): End => (p ? { obj: o.id, port: p.id } : o.type === "state" ? { obj: o.id, angle: null } : facing(o, side));
    c = createConnector(doc, id, a.page, end(a, out, sa), end(b, into, sb));
    if (label) c.props = { ...c.props, label };
  }
  doc.objects[id] = c;
  doc.pages.find(p => p.id === a.page)!.order.push(id);
  return c;
}

/**
 * Pose `o` (déjà créé, pas encore dans le document) à côté de `from`, et le relie. Renvoie faux si la page n'a plus de
 * place de ce côté : rien n'est changé.
 */
export function grow(doc: SpecDocument, from: SpecObject, dir: Dir, o: SpecObject): boolean {
  const page = doc.pages.find(p => p.id === from.page)!, put = () => { doc.objects[o.id] = o; page.order.push(o.id); };
  o.page = from.page;
  const before = page.order.length, group = from.group ? doc.groups[from.group] : undefined;
  /** Un schéma groupé reste d'un bloc : ce qu'on y ajoute le rejoint. */
  const done = () => { if (group) for (const id of page.order.slice(before)) { doc.objects[id]!.group = group.id; group.members.push(id); } return true; };
  const blocks = from.type === "block" && o.type === "block", side = dir === "right" || dir === "left";
  if (blocks && !side) {
    // Une branche : à la même abscisse, nourrie par la même sortie.
    o.x = from.x + (from.w - o.w) / 2;
    const y = freeY(doc, o, dir === "down" ? from.y + from.h + GAP_Y : from.y - GAP_Y - o.h, dir === "down" ? 1 : -1);
    if (y === null) return false;
    o.y = y;
    const source = wires(doc).find(c => at(c.to, from.id) && "obj" in c.from);
    put();
    if (source) {
      const id = newId("o"), into = portFor(doc, o, "in");
      doc.objects[id] = createConnector(doc, id, from.page, { ...source.from }, { obj: o.id, port: into.id });
      page.order.push(id);
    }
    return done();
  }
  const gap = from.type === "state" ? GAP_STATE : GAP;
  if (side) {
    o.x = dir === "right" ? from.x + from.w + gap : from.x - gap - o.w;
    if (o.x < 0 || o.x + o.w > page.size.w) return false;
    // Les deux ports à la même hauteur : le fil est droit.
    const a = blocks ? placeOf(from, portFor(doc, from, dir === "right" ? "out" : "in").id) : null, b = blocks ? placeOf(o, portFor(doc, o, dir === "right" ? "in" : "out").id) : null;
    const y = freeY(doc, o, a && b ? from.y + a.y - b.y : from.y + (from.h - o.h) / 2, a ? 1 : 0);
    if (y === null) return false;
    o.y = y;
  } else {
    o.x = from.x + (from.w - o.w) / 2;
    const y = freeY(doc, o, dir === "down" ? from.y + from.h + gap : from.y - gap - o.h, dir === "down" ? 1 : -1);
    if (y === null) return false;
    o.y = y;
  }
  put();
  // Un bloc à gauche alimente celui dont on part ; entre états, la flèche va toujours vers le nouveau.
  if (dir === "left" && blocks) link(doc, o, from); else link(doc, from, o);
  return done();
}

/** Objet voisin dans une direction : le plus en face, puis le plus proche. */
export function neighbour(doc: SpecDocument, from: SpecObject, dir: Dir): SpecObject | null {
  const c = (o: SpecObject) => (o.type === "state" ? circleOf(o) : { cx: o.x + o.w / 2, cy: o.y + o.h / 2 }), a = c(from);
  let best: SpecObject | null = null, score = Infinity;
  for (const id of doc.pages.find(p => p.id === from.page)!.order) {
    const o = doc.objects[id];
    if (!o || o.id === from.id || o.hidden || o.type === "connector") continue;
    const b = c(o), dx = b.cx - a.cx, dy = b.cy - a.cy, [along, across] = dir === "right" ? [dx, dy] : dir === "left" ? [-dx, dy] : dir === "down" ? [dy, dx] : [-dy, dx];
    if (along <= 0.5 || Math.abs(across) > along * 2.5) continue;
    const s = along + Math.abs(across) * 2;
    if (s < score) { score = s; best = o; }
  }
  return best;
}
