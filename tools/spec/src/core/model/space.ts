import type { Id, Page, SpecDocument, SpecObject } from "./types.ts";
import { connectorProps, endObject, isFree, type End } from "../connectors/connectors.ts";
import { SCHEMA, embedsOf, isFlow } from "../text/textobject.ts";
import { boundsOf, expandGroups, moveObjects, moveToPage } from "./objectOps.ts";
import { deletePage, insertPage, setupOf } from "./pageOps.ts";

/**
 * Ouvrir ou refermer de l'espace dans une page : tout ce qui commence sous une ligne horizontale monte ou descend
 * d'un bloc. Les objets verrouillés et le pied de page (ce qui commence dans la marge du bas) ne bougent pas, les objets ancrés suivent leur texte, un groupe reste entier.
 */

const EPS = 1e-6;
/** Tolérance au bas de la page : les positions enregistrées sont arrondies. */
const SLACK = 0.05;
/** Hauteur gardée sur la page d'un texte de cours, qui se poursuit page suivante. */
const FLOW_MIN = 10;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;

interface Below { page: Page; ids: Id[]; top: number; /** Place restante avant le bas de la page (planche : sans limite). */ room: number }

/** Ligne de départ : le curseur, ou le haut de l'objet dont il survole la moitié haute. */
export function spaceLine(doc: SpecDocument, pageId: Id, x: number, y: number): number {
  const page = doc.pages.find(p => p.id === pageId);
  for (const id of [...(page?.order ?? [])].reverse()) {
    const o = doc.objects[id];
    if (!o || o.hidden || o.locked || o.type === "connector") continue;
    const b = boundsOf(o);
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return y < b.y + b.h / 2 ? b.y : y;
  }
  return y;
}

/** Objets (fils à part) qui commencent sous la ligne `y`. */
function below(doc: SpecDocument, pageId: Id, y: number): Below | null {
  const page = doc.pages.find(p => p.id === pageId);
  if (!page) return null;
  const anchored = new Set(Object.values(doc.objects).filter(o => o.type === "text").flatMap(o => embedsOf(o).flatMap(e => (e.kind === SCHEMA && doc.objects[e.ref]?.group ? doc.groups[doc.objects[e.ref]!.group!]?.members ?? [e.ref] : [e.ref]))));
  const limit = page.size.h - page.margins[2];
  const starts = (o: SpecObject) => { const t = boundsOf(o).y; return t >= y - EPS && (page.kind === "board" || t < limit - SLACK); };
  const objs = page.order.map(id => doc.objects[id]!).filter(o => o && o.type !== "connector" && !o.locked && !anchored.has(o.id)
    && (o.group && doc.groups[o.group] ? doc.groups[o.group]!.members.every(m => { const g = doc.objects[m]; return !g || g.type === "connector" || starts(g); }) : starts(o)));
  let top = Infinity, room = Infinity;
  for (const o of objs) {
    const b = boundsOf(o), bottom = b.y + (isFlow(o) ? Math.min(b.h, FLOW_MIN) : b.h);
    top = Math.min(top, b.y);
    if (page.kind === "board") continue;
    // Déjà dans la marge : jusqu'au bord de la page ; déjà dehors : il ne retient plus rien.
    if (bottom <= page.size.h + SLACK) room = Math.min(room, Math.max(0, (bottom <= limit + SLACK ? limit : page.size.h) - bottom));
  }
  return { page, ids: objs.map(o => o.id), top, room };
}

/** Points d'un fil qui ne dépendent que de lui : bouts libres et coudes. */
const loosePoints = (o: SpecObject): number[] => {
  const c = connectorProps(o);
  return [c.from, c.to].filter(isFree).map(e => e.y).concat((c.waypoints ?? []).map(w => w[1]));
};
const wires = (doc: SpecDocument, page: Page): SpecObject[] => page.order.map(id => doc.objects[id]!).filter(o => o?.type === "connector" && !o.locked);

/**
 * Décale de `dy` mm tout ce qui commence sous `y`. Vers le bas, s'arrête au bas de la page ; vers le haut, à la ligne ou sous l'objet qu'elle traverse.
 * Les bouts libres et les coudes des fils suivent aussi. Renvoie le décalage fait, ou null s'il n'y a rien sous `y`.
 */
export function shiftBelow(doc: SpecDocument, pageId: Id, y: number, dy: number): number | null {
  const b = below(doc, pageId, y);
  if (!b) return null;
  const loose = wires(doc, b.page).filter(o => loosePoints(o).some(p => p >= y - EPS));
  if (!b.ids.length && !loose.length) return null;
  const ys = loose.flatMap(loosePoints).filter(p => p >= y - EPS);
  const top = Math.min(b.top, ...ys), room = b.page.kind === "board" ? Infinity : Math.min(b.room, ...ys.map(p => Math.max(0, b.page.size.h - p)));
  // Vers le haut : jusqu'à la ligne, ou sous l'objet qu'elle traverse.
  const ids = new Set(b.ids), floor = dy > 0 ? y : Math.max(y, ...contentOf(doc, b.page).filter(o => !ids.has(o.id)).map(bottomOf).filter(v => v <= top + EPS));
  const d = r4(dy > 0 ? Math.min(dy, room) : -Math.min(-dy, Math.max(0, top - floor)));
  if (!d) return 0;
  moveObjects(doc, b.ids, 0, d);
  const down = (v: number) => (v >= y - EPS ? r4(v + d) : v);
  const end = (e: End): End => (isFree(e) ? { x: e.x, y: down(e.y) } : e);
  for (const o of loose) {
    const c = connectorProps(o);
    o.props = { ...c, from: end(c.from), to: end(c.to), ...(c.waypoints ? { waypoints: c.waypoints.map(([x, v]) => [x, down(v)]) } : {}) } as unknown as Record<string, unknown>;
  }
  return d;
}

export interface Pushed { /** Décalage fait (mm). */ moved: number; /** Page qui a reçu ce qui débordait, et si elle vient d'être créée. */ to?: Page; created?: boolean }

/** Bas d'un objet, sans compter la suite d'un texte de cours. */
const bottomOf = (o: SpecObject): number => { const b = boundsOf(o); return b.y + (isFlow(o) ? Math.min(b.h, FLOW_MIN) : b.h); };
/** Contenu d'une page : ni les fils, ni ce qui est verrouillé, ni l'en-tête et le pied (dans les marges). */
const contentOf = (doc: SpecDocument, p: Page): SpecObject[] => p.order.map(id => doc.objects[id]!)
  .filter(o => o && o.type !== "connector" && !o.locked && bottomOf(o) > p.margins[0] && boundsOf(o).y < p.size.h - p.margins[2] - SLACK);

/** Place `h` mm en haut du contenu de la page, s'il y en a la place ; faux sinon (rien n'a bougé). */
function makeRoom(doc: SpecDocument, page: Page, h: number): boolean {
  const top = Math.min(Infinity, ...contentOf(doc, page).map(o => boundsOf(o).y)), need = r4(page.margins[0] + h - top);
  if (need <= 0) return true;
  const b = below(doc, page.id, top), loose = wires(doc, page).flatMap(loosePoints);
  if (!b || b.room < need || loose.some(p => p < top || p + need > page.size.h)) return false;
  return shiftBelow(doc, page.id, top, need) === need;
}

/**
 * Ouvre `dy` mm sous `y`. Seul ce qui ne tient plus passe en haut de la page suivante, ou d'une nouvelle si elle n'a pas
 * la place. « wire » : un fil relie les deux parties ; « full » : la page resterait vide. Null : rien sous `y`.
 */
export function pushBelow(doc: SpecDocument, pageId: Id, y: number, dy: number): Pushed | "wire" | "full" | null {
  const b = below(doc, pageId, y);
  if (!b) return null;
  const { page } = b, ws = wires(doc, page), loose = ws.flatMap(loosePoints).filter(p => p >= y - EPS);
  if (!b.ids.length && !loose.length) return null;
  if (page.kind === "board" || (b.room >= dy && loose.every(p => p + dy <= page.size.h))) return { moved: shiftBelow(doc, pageId, y, dy)! };
  // Le premier objet qui déborde, et tout ce qui commence plus bas que lui.
  const limit = page.size.h - page.margins[2], objs = b.ids.map(id => doc.objects[id]!);
  const over = objs.filter(o => { const v = bottomOf(o); return v + dy > (v <= limit + SLACK ? limit : page.size.h) + SLACK; }).map(o => boundsOf(o).y);
  const cut = Math.min(...over, ...loose.filter(p => p + dy > page.size.h));
  const out = new Set(expandGroups(doc, objs.filter(o => boundsOf(o).y >= cut - EPS).map(o => o.id)));
  if (!contentOf(doc, page).some(o => !out.has(o.id))) return "full";
  for (const o of ws) {
    const c = connectorProps(o), sides = [...[c.from, c.to].map(endObject).filter((x): x is Id => x !== null).map(id => out.has(id)), ...loosePoints(o).map(p => p >= cut - EPS)];
    if (sides.includes(true) && sides.includes(false)) return "wire";
    if (sides.includes(true)) out.add(o.id);
  }
  const moving = [...out].map(id => doc.objects[id]!).filter(o => o.type !== "connector");
  const top = Math.min(cut, ...moving.map(o => boundsOf(o).y)), h = Math.max(cut, ...moving.map(bottomOf)) - top;
  let at = doc.pages.indexOf(page) + 1;
  while (doc.pages[at]?.continues) at++; // après les pages de suite d'un tableau
  let to = doc.pages[at], created = false;
  if (!to || to.kind !== "page" || to.size.w !== page.size.w || to.size.h !== page.size.h || !makeRoom(doc, to, h + dy)) {
    to = insertPage(doc, at, setupOf(page));
    if (page.master) to.master = page.master;
    created = true;
  }
  moveToPage(doc, [...out], to.id, 0, r4(to.margins[0] - top));
  return { moved: shiftBelow(doc, pageId, y, dy) ?? 0, to, created };
}

/** Refermer quand il n'y a plus d'espace sous `y` : le contenu de la page suivante remonte à `gap` mm du reste, s'il tient en entier ; elle disparaît. */
export function joinNext(doc: SpecDocument, pageId: Id, y: number, gap: number): boolean {
  const i = doc.pages.findIndex(p => p.id === pageId), page = doc.pages[i], next = doc.pages[i + 1];
  if (!page || !next || page.kind !== "page" || next.kind !== "page" || next.continues || next.size.w !== page.size.w || next.size.h !== page.size.h) return false;
  const objs = contentOf(doc, next), ids = new Set(objs.map(o => o.id));
  // Un en-tête, un pied ou un objet verrouillé : la page a une raison d'être.
  if (next.order.some(id => { const o = doc.objects[id]; return o && o.type !== "connector" && !ids.has(id); })) return false;
  const from = Math.max(y, page.margins[0], ...contentOf(doc, page).map(o => bottomOf(o) + gap));
  if (objs.length) {
    const top = Math.min(...objs.map(o => boundsOf(o).y)), points = wires(doc, next).flatMap(loosePoints);
    if (from + Math.max(...objs.map(bottomOf)) - top > page.size.h - page.margins[2] + SLACK || points.some(p => p < top || p + from - top > page.size.h)) return false;
    moveToPage(doc, [...next.order], page.id, 0, r4(from - top));
  } else if (next.order.length) return false;
  deletePage(doc, next.id);
  return true;
}
