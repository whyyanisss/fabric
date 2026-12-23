import type { Group, Id, SpecDocument, SpecObject } from "./types.ts";
import { newId } from "./ids.ts";
import { relinkPlot } from "../plot/fromTable.ts";
import { aabb, align, distribute, type AlignMode, type Box } from "../geometry/geometry.ts";
import { connectorProps, endObject, isFree, shiftConnector, type End } from "../connectors/connectors.ts";

/**
 * Opérations sur les objets. Mêmes règles que les opérations de pages : elles modifient le document reçu et le
 * laissent toujours VALIDE (aucune référence orpheline, groupes cohérents, un objet = une page).
 * Les objets verrouillés ne sont ni déplacés ni redimensionnés ; ils restent sélectionnables et supprimables.
 */

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Étend une liste d'ids aux groupes complets (sélectionner un membre sélectionne le groupe). Ordre conservé. */
export function expandGroups(doc: SpecDocument, ids: Id[]): Id[] {
  const out: Id[] = [], seen = new Set<Id>();
  const add = (id: Id) => { if (!seen.has(id) && doc.objects[id]) { seen.add(id); out.push(id); } };
  for (const id of ids) {
    const g = doc.objects[id]?.group;
    if (g && doc.groups[g]) doc.groups[g]!.members.forEach(add); else add(id);
  }
  return out;
}

export const boxOf = (o: SpecObject): Box => ({ x: o.x, y: o.y, w: o.w, h: o.h });

/** Encombrement réel dans la page (rotation comprise). */
export const boundsOf = (o: SpecObject): Box => aabb(boxOf(o), o.rot);

/** Déplace les objets (non verrouillés) de (dx, dy) mm. */
/** Coordonnées arrondies au 1/10 000 mm : pas de résidus flottants (171.99999999999997) dans le fichier. */
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;

export function moveObjects(doc: SpecDocument, ids: Id[], dx: number, dy: number): void {
  for (const id of ids) {
    const o = doc.objects[id];
    if (o && !o.locked) {
      o.x = r4(o.x + dx); o.y = r4(o.y + dy);
      // Connexion : ses points libres et ses coudes suivent ; ses extrémités reliées restent aux objets.
      if (o.type === "connector") shiftConnector(o, dx, dy);
    }
  }
}

export function setBox(doc: SpecDocument, id: Id, b: Box): void {
  const o = doc.objects[id];
  if (!o || o.locked) return;
  o.x = r4(b.x); o.y = r4(b.y); o.w = r4(Math.max(1, b.w)); o.h = r4(Math.max(0, b.h));
}

/**
 * Supprime des objets ; un groupe réduit à moins de deux membres est dissous. Les connexions reliées à un objet
 * supprimé partent avec lui (comme dans Venturi). Retourne le nombre d'objets réellement supprimés.
 */
export function deleteObjects(doc: SpecDocument, ids: Id[]): number {
  const gone = new Set(ids.filter(id => doc.objects[id]));
  if (!gone.size) return 0;
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector" || gone.has(o.id)) continue;
    const c = connectorProps(o);
    if ([c.from, c.to].some(e => { const id = endObject(e); return id !== null && gone.has(id); })) gone.add(o.id);
  }
  for (const p of doc.pages) if (p.order.some(id => gone.has(id))) p.order = p.order.filter(id => !gone.has(id));
  for (const id of gone) delete doc.objects[id];
  for (const g of Object.values(doc.groups)) {
    g.members = g.members.filter(m => !gone.has(m));
    if (g.members.length < 2) dissolve(doc, g.id);
  }
  return gone.size;
}

function dissolve(doc: SpecDocument, gid: Id): void {
  const g = doc.groups[gid];
  if (!g) return;
  for (const m of g.members) { const o = doc.objects[m]; if (o && o.group === gid) o.group = null; }
  delete doc.groups[gid];
}

/* ---------- Presse-papiers ---------- */

/** Contenu copiable : objets (ordre d'empilement) et groupes entièrement inclus. Indépendant du document. */
export interface Clip {
  format: "spec-clip";
  version: 1;
  objects: SpecObject[];
  groups: Group[];
}

export function copyObjects(doc: SpecDocument, ids: Id[]): Clip {
  const set = new Set(expandGroups(doc, ids));
  // Connexions internes : celles dont toutes les extrémités reliées sont copiées viennent avec (Ctrl+D, Ctrl+C).
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector" || set.has(o.id)) continue;
    const ends = [connectorProps(o).from, connectorProps(o).to].map(endObject).filter((x): x is Id => x !== null);
    if (ends.length && ends.every(id => set.has(id)) && doc.objects[ends[0]!]?.page === o.page) set.add(o.id);
  }
  const page = doc.pages.find(p => p.order.some(id => set.has(id)));
  const ordered = page ? page.order.filter(id => set.has(id)) : [...set];
  const groups = Object.values(doc.groups).filter(g => g.members.every(m => set.has(m)));
  return { format: "spec-clip", version: 1, objects: ordered.map(id => clone(doc.objects[id]!)), groups: clone(groups) };
}

/** Reconnaît un presse-papiers SPEC (texte JSON venu d'une autre fenêtre ou d'un autre document). */
export function parseClip(text: string): Clip | null {
  try {
    const c = JSON.parse(text) as Clip;
    return c && c.format === "spec-clip" && Array.isArray(c.objects) && Array.isArray(c.groups) ? c : null;
  } catch {
    return null;
  }
}

/**
 * Colle sur une page, décalé de (dx, dy) : nouveaux ids, groupes renommés, objets au premier plan.
 * Les objets collés sont déverrouillés. Retourne les ids créés (dans l'ordre d'empilement).
 */
export function pasteObjects(doc: SpecDocument, clip: Clip, pageId: Id, dx: number, dy: number): Id[] {
  const page = doc.pages.find(p => p.id === pageId);
  if (!page) return [];
  const ids = new Map<Id, Id>(), groups = new Map<Id, Id>();
  for (const o of clip.objects) ids.set(o.id, newId("o"));
  for (const g of clip.groups) groups.set(g.id, newId("g"));
  const out: Id[] = [];
  for (const src of clip.objects) {
    const o: SpecObject = { ...clone(src), id: ids.get(src.id)!, page: pageId, x: src.x + dx, y: src.y + dy, locked: false, group: src.group ? groups.get(src.group) ?? null : null };
    if (o.type === "connector") {
      // Extrémités vers les copies ; vers un objet non copié, l'extrémité devient un point libre à sa position.
      const c = connectorProps(o), pts = c.points ?? [];
      const remap = (e: End, i: number): End => {
        if (isFree(e)) return e;
        const nid = ids.get(e.obj);
        if (nid) return { ...e, obj: nid };
        const p = pts[i] ?? [0, 0];
        return { x: src.x + p[0], y: src.y + p[1] };
      };
      o.props = { ...c, from: remap(c.from, 0), to: remap(c.to, pts.length - 1) } as unknown as Record<string, unknown>;
      shiftConnector(o, dx, dy);
    }
    relinkPlot(o, ids);
    doc.objects[o.id] = o;
    page.order.push(o.id);
    out.push(o.id);
  }
  for (const g of clip.groups) {
    const members = g.members.map(m => ids.get(m)).filter((m): m is Id => !!m);
    if (members.length >= 2) doc.groups[groups.get(g.id)!] = { id: groups.get(g.id)!, members, locked: false };
    else for (const m of members) doc.objects[m]!.group = null;
  }
  return out;
}

export function duplicateObjects(doc: SpecDocument, ids: Id[], dx: number, dy: number): Id[] {
  const clip = copyObjects(doc, ids);
  const pageId = clip.objects[0]?.page;
  return pageId ? pasteObjects(doc, clip, pageId, dx, dy) : [];
}

/* ---------- Groupes, verrou, ordre ---------- */

/** Groupe les objets (même page, au moins deux) ; les groupes existants des membres sont fusionnés. */
export function groupObjects(doc: SpecDocument, ids: Id[]): Id | null {
  const members = expandGroups(doc, ids);
  if (members.length < 2) return null;
  const page = doc.objects[members[0]!]!.page;
  if (members.some(id => doc.objects[id]!.page !== page)) return null;
  for (const id of members) { const g = doc.objects[id]!.group; if (g) dissolve(doc, g); }
  const gid = newId("g");
  const order = doc.pages.find(p => p.id === page)!.order;
  const sorted = order.filter(id => members.includes(id));
  doc.groups[gid] = { id: gid, members: sorted, locked: false };
  for (const id of sorted) doc.objects[id]!.group = gid;
  return gid;
}

export function ungroupObjects(doc: SpecDocument, ids: Id[]): void {
  const gs = new Set(ids.map(id => doc.objects[id]?.group).filter((g): g is Id => !!g));
  for (const g of gs) dissolve(doc, g);
}

export function setLocked(doc: SpecDocument, ids: Id[], locked: boolean): void {
  for (const id of ids) { const o = doc.objects[id]; if (o) o.locked = locked; }
}

export type ZMove = "front" | "back" | "forward" | "backward";

/** Ordre d'empilement d'objets d'une même page ; l'ordre relatif de la sélection est conservé. */
export function reorder(doc: SpecDocument, ids: Id[], move: ZMove): void {
  const set = new Set(ids);
  for (const p of doc.pages) {
    if (!p.order.some(id => set.has(id))) continue;
    const sel = p.order.filter(id => set.has(id)), rest = p.order.filter(id => !set.has(id));
    if (move === "front") { p.order = [...rest, ...sel]; continue; }
    if (move === "back") { p.order = [...sel, ...rest]; continue; }
    // Un cran : la sélection passe au-dessus (ou au-dessous) du premier objet non sélectionné qui la chevauche
    // dans l'ordre ; à défaut, d'un cran dans la liste.
    const o = [...p.order];
    if (move === "forward") {
      for (let i = o.length - 2; i >= 0; i--) if (set.has(o[i]!) && !set.has(o[i + 1]!)) [o[i], o[i + 1]] = [o[i + 1]!, o[i]!];
    } else {
      for (let i = 1; i < o.length; i++) if (set.has(o[i]!) && !set.has(o[i - 1]!)) [o[i], o[i - 1]] = [o[i - 1]!, o[i]!];
    }
    p.order = o;
  }
}

/** Déplace des objets vers une autre page (au premier plan), avec un décalage en mm. Groupes conservés. */
export function moveToPage(doc: SpecDocument, ids: Id[], pageId: Id, dx: number, dy: number): void {
  const target = doc.pages.find(p => p.id === pageId);
  const all = expandGroups(doc, ids);
  // Les connexions entre objets déplacés changent de page avec eux.
  const moving = new Set(all);
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector" || moving.has(o.id)) continue;
    const ends = [connectorProps(o).from, connectorProps(o).to].map(endObject).filter((x): x is Id => x !== null);
    if (ends.length && ends.every(id => moving.has(id))) all.push(o.id);
  }
  if (!target || !all.length) return;
  const set = new Set(all);
  for (const p of doc.pages) if (p.id !== pageId && p.order.some(id => set.has(id))) p.order = p.order.filter(id => !set.has(id));
  for (const id of all) {
    const o = doc.objects[id]!;
    if (o.page !== pageId) { target.order.push(id); o.page = pageId; }
    o.x += dx; o.y += dy;
    if (o.type === "connector") shiftConnector(o, dx, dy);
  }
}

/** Alignement sur les encombrements réels (rotation comprise) ; chaque objet est translaté du même écart. */
export function alignObjects(doc: SpecDocument, ids: Id[], mode: AlignMode): void {
  const objs = ids.map(id => doc.objects[id]!).filter(o => o && !o.locked);
  const before = objs.map(boundsOf);
  align(before, mode).forEach((b, i) => { objs[i]!.x += b.x - before[i]!.x; objs[i]!.y += b.y - before[i]!.y; });
}

export function distributeObjects(doc: SpecDocument, ids: Id[], axis: "h" | "v"): void {
  const objs = ids.map(id => doc.objects[id]!).filter(o => o && !o.locked);
  const before = objs.map(boundsOf);
  distribute(before, axis).forEach((b, i) => { objs[i]!.x += b.x - before[i]!.x; objs[i]!.y += b.y - before[i]!.y; });
}

/** Rotation (degrés) d'objets non verrouillés. */
export function setRotation(doc: SpecDocument, ids: Id[], deg: number): void {
  const a = ((deg % 360) + 540) % 360 - 180;
  for (const id of ids) { const o = doc.objects[id]; if (o && !o.locked) o.rot = Math.round(a * 10) / 10 || 0; }
}

/** Fusionne des réglages de style (null efface une couleur) ; le style est REMPLACÉ, jamais muté. */
export function setStyle(doc: SpecDocument, ids: Id[], patch: Record<string, unknown>): void {
  for (const id of ids) { const o = doc.objects[id]; if (o) o.style = { ...o.style, ...patch }; }
}

/** Fusionne des propriétés ; l'objet de propriétés est REMPLACÉ (le cache de rendu en dépend). */
export function setProps(doc: SpecDocument, ids: Id[], patch: Record<string, unknown>): void {
  for (const id of ids) { const o = doc.objects[id]; if (o) o.props = { ...o.props, ...patch }; }
}

/**
 * Objets posés dans un conteneur : sur la même page, au-dessus de lui dans l'empilement, et dont l'encombrement
 * est entièrement à l'intérieur. Ils suivent le conteneur quand on le déplace.
 */
export function containedObjects(doc: SpecDocument, containerId: Id): Id[] {
  const c = doc.objects[containerId];
  const page = c && doc.pages.find(p => p.id === c.page);
  if (!c || !page) return [];
  const cb = boundsOf(c), from = page.order.indexOf(containerId);
  return page.order.slice(from + 1).filter(id => {
    const o = doc.objects[id];
    if (!o || o.hidden) return false;
    const b = boundsOf(o);
    return b.x >= cb.x - 1e-6 && b.y >= cb.y - 1e-6 && b.x + b.w <= cb.x + cb.w + 1e-6 && b.y + b.h <= cb.y + cb.h + 1e-6;
  });
}
