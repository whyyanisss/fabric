import type { Id, Page, SpecDocument, SpecObject } from "./types.ts";
import { connectorProps, endObject, isFree, type End } from "../connectors/connectors.ts";
import { embedsOf, isFlow } from "../text/textobject.ts";
import { boundsOf, moveObjects, moveToPage } from "./objectOps.ts";
import { insertPage, setupOf } from "./pageOps.ts";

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
  const anchored = new Set(Object.values(doc.objects).filter(o => o.type === "text").flatMap(o => embedsOf(o).map(e => e.ref)));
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
 * Décale de `dy` mm tout ce qui commence sous `y`. Vers le bas, s'arrête au bas de la page ; vers le haut, à la ligne.
 * Les bouts libres et les coudes des fils suivent aussi. Renvoie le décalage fait, ou null s'il n'y a rien sous `y`.
 */
export function shiftBelow(doc: SpecDocument, pageId: Id, y: number, dy: number): number | null {
  const b = below(doc, pageId, y);
  if (!b) return null;
  const loose = wires(doc, b.page).filter(o => loosePoints(o).some(p => p >= y - EPS));
  if (!b.ids.length && !loose.length) return null;
  const ys = loose.flatMap(loosePoints).filter(p => p >= y - EPS);
  const top = Math.min(b.top, ...ys), room = b.page.kind === "board" ? Infinity : Math.min(b.room, ...ys.map(p => Math.max(0, b.page.size.h - p)));
  const d = r4(dy > 0 ? Math.min(dy, room) : -Math.min(-dy, Math.max(0, top - y)));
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

/** Page pleine : ce qui commence sous `y` passe en haut d'une nouvelle page. Null si un fil relie les deux parties. */
export function breakBelow(doc: SpecDocument, pageId: Id, y: number): Page | null {
  const b = below(doc, pageId, y);
  if (!b?.ids.length) return null;
  const moved = new Set(b.ids), loose: Id[] = [];
  for (const o of wires(doc, b.page)) {
    const c = connectorProps(o), sides = [...[c.from, c.to].map(endObject).filter((x): x is Id => x !== null).map(id => moved.has(id)), ...loosePoints(o).map(p => p >= y - EPS)];
    if (sides.includes(true) && sides.includes(false)) return null;
    if (sides.includes(true)) loose.push(o.id);
  }
  let at = doc.pages.indexOf(b.page) + 1;
  while (doc.pages[at]?.continues) at++; // après les pages de suite d'un tableau
  const page = insertPage(doc, at, setupOf(b.page));
  if (b.page.master) page.master = b.page.master;
  moveToPage(doc, [...b.ids, ...loose], page.id, 0, r4(page.margins[0] - b.top));
  return page;
}
