import { relinkPlot } from "../plot/fromTable.ts";
import type { Group, Id, Margins, Orientation, Page, PageSizeName, Size, SpecDocument, SpecObject } from "./types.ts";
import { newId } from "./ids.ts";
import { pageSize } from "./pages.ts";
import { aabb } from "../geometry/geometry.ts";

/**
 * Opérations sur les pages. PURES vis-à-vis de l'interface : elles modifient le document reçu (appelées dans
 * `DocSync.update`) et ne laissent jamais de référence orpheline — le document reste valide après chaque appel
 * (vérifié par les tests avec `validateDocument`).
 */

/** Bornes d'un format personnalisé, en mm (au-delà : planche, jalon ultérieur). */
export const PAGE_MIN = 20;
export const PAGE_MAX = 2000;

export interface PageSetupInput {
  format: PageSizeName;
  orientation: Orientation;
  /** Obligatoire pour le format personnalisé (dimensions telles que saisies). */
  size?: Size;
  margins: Margins;
}

export function pageIndex(doc: SpecDocument, pageId: Id): number {
  const i = doc.pages.findIndex(p => p.id === pageId);
  if (i < 0) throw new Error(`page inconnue : ${pageId}`);
  return i;
}

/** Nom libre « Page N » (N = plus petit entier non utilisé à partir du nombre de pages). */
export function nextPageName(doc: SpecDocument): string {
  const used = new Set(doc.pages.map(p => p.name));
  let n = doc.pages.length + 1;
  while (used.has(`Page ${n}`)) n++;
  return `Page ${n}`;
}

/** Mise en page résolue : taille réelle (orientation appliquée), marges ramenées dans des bornes utilisables. */
export function resolveSetup(input: PageSetupInput): { format: PageSizeName; orientation: Orientation; size: Size; margins: Margins } {
  let size: Size;
  let orientation = input.orientation;
  if (input.format === "custom") {
    if (!input.size) throw new Error("format personnalisé sans dimensions");
    size = { w: clamp(input.size.w, PAGE_MIN, PAGE_MAX), h: clamp(input.size.h, PAGE_MIN, PAGE_MAX) };
    orientation = size.w > size.h ? "landscape" : "portrait";
  } else {
    size = pageSize(input.format, orientation);
  }
  return { format: input.format, orientation, size, margins: clampMargins(input.margins, size) };
}

/** Marges positives laissant au moins 10 mm de zone utile dans chaque direction. */
export function clampMargins(m: Margins, size: Size): Margins {
  const pos = m.map(v => Math.max(0, Number.isFinite(v) ? v : 0)) as Margins;
  const fit = (a: number, b: number, total: number): [number, number] => {
    const room = total - 10;
    if (a + b <= room) return [a, b];
    const k = Math.max(0, room) / (a + b);
    return [a * k, b * k];
  };
  const [t, b] = fit(pos[0], pos[2], size.h);
  const [r, l] = fit(pos[1], pos[3], size.w);
  return [t, r, b, l];
}

/** Insère une page vide à `index` (0 = en tête), avec la mise en page donnée (ou celle par défaut). */
export function insertPage(doc: SpecDocument, index: number, setup?: PageSetupInput, name?: string): Page {
  const d = doc.settings.defaultPage;
  const r = resolveSetup(setup ?? { format: d.size, orientation: d.orientation, margins: d.margins, size: d.customSize });
  const page: Page = { id: newId("p"), name: name ?? nextPageName(doc), kind: "page", format: r.format, orientation: r.orientation, size: r.size, margins: r.margins, order: [] };
  doc.pages.splice(clamp(index, 0, doc.pages.length), 0, page);
  return page;
}

/** Mise en page d'une page existante, réutilisable pour en créer une semblable. */
export function setupOf(p: Page): PageSetupInput {
  return { format: p.format, orientation: p.orientation, size: { ...p.size }, margins: [...p.margins] };
}

/**
 * Duplique une page juste après elle : nouveaux ids pour la page, ses objets et ses groupes ; les références
 * internes (groupes, et plus tard connexions) sont renommées. Retourne la copie.
 */
export function duplicatePage(doc: SpecDocument, pageId: Id): Page {
  const i = pageIndex(doc, pageId);
  const src = doc.pages[i]!;
  const copy: Page = { ...structuredClone(src), id: newId("p"), name: copyName(doc, src.name), order: [] };
  const ids = new Map<Id, Id>();
  for (const oid of src.order) ids.set(oid, newId("o"));
  const groups = new Map<Id, Id>();
  for (const oid of src.order) {
    const g = doc.objects[oid]?.group;
    if (g && !groups.has(g)) groups.set(g, newId("g"));
  }
  for (const oid of src.order) {
    const o = doc.objects[oid];
    if (!o) continue;
    const n: SpecObject = { ...structuredClone(o), id: ids.get(oid)!, page: copy.id, group: o.group ? groups.get(o.group)! : null };
    relinkPlot(n, ids);
    doc.objects[n.id] = n;
    copy.order.push(n.id);
  }
  for (const [oldG, newG] of groups) {
    const g = doc.groups[oldG];
    if (g) doc.groups[newG] = { ...g, id: newG, members: g.members.map(m => ids.get(m) ?? m).filter(m => doc.objects[m]) } satisfies Group;
  }
  doc.pages.splice(i + 1, 0, copy);
  return copy;
}

/** Supprime une page, ses objets et ses groupes. Refuse de supprimer la dernière page. */
export function deletePage(doc: SpecDocument, pageId: Id): void {
  if (doc.pages.length <= 1) throw new Error("un document garde au moins une page");
  const i = pageIndex(doc, pageId);
  const p = doc.pages[i]!;
  for (const oid of p.order) {
    const g = doc.objects[oid]?.group;
    if (g) delete doc.groups[g];
    delete doc.objects[oid];
  }
  doc.pages.splice(i, 1);
}

/** Déplace une page à l'indice `to` (indice final dans la liste). */
export function movePage(doc: SpecDocument, pageId: Id, to: number): void {
  const i = pageIndex(doc, pageId);
  const [p] = doc.pages.splice(i, 1);
  doc.pages.splice(clamp(to, 0, doc.pages.length), 0, p!);
}

export function renamePage(doc: SpecDocument, pageId: Id, name: string): void {
  doc.pages[pageIndex(doc, pageId)]!.name = name.trim() || nextPageName(doc);
}

/**
 * Applique une mise en page. Les objets gardent leur position (mm, coin haut-gauche) : rien n'est déplacé ni
 * redimensionné à l'insu de l'utilisateur. Retourne le nombre d'objets qui dépassent désormais de la page.
 */
export function applyPageSetup(doc: SpecDocument, pageIds: Id[], setup: PageSetupInput): number {
  const r = resolveSetup(setup);
  let outside = 0;
  for (const id of pageIds) {
    const p = doc.pages[pageIndex(doc, id)]!;
    p.format = r.format;
    p.orientation = r.orientation;
    p.size = { ...r.size };
    p.margins = [...r.margins];
    outside += objectsOutside(doc, p);
  }
  return outside;
}

/** Définit la mise en page des nouvelles pages. */
export function setDefaultSetup(doc: SpecDocument, setup: PageSetupInput): void {
  const r = resolveSetup(setup);
  doc.settings.defaultPage = { size: r.format, orientation: r.orientation, margins: [...r.margins], ...(r.format === "custom" ? { customSize: { ...r.size } } : {}) };
}

/** Objets visibles dont la boîte dépasse de la page. */
export function outsideObjects(doc: SpecDocument, p: Page): SpecObject[] {
  const out: SpecObject[] = [];
  for (const oid of p.order) {
    const o = doc.objects[oid];
    if (!o || o.hidden) continue;
    const b = aabb(o, o.rot);
    if (b.x < -1e-6 || b.y < -1e-6 || b.x + b.w > p.size.w + 1e-6 || b.y + b.h > p.size.h + 1e-6) out.push(o);
  }
  return out;
}
export const objectsOutside = (doc: SpecDocument, p: Page): number => outsideObjects(doc, p).length;

/** Marge laissée en ramenant un objet : de quoi garder le départ d'un fil dans la page. */
const INSET = 5;
/** Objets qu'on peut réduire s'ils sont plus grands que la page (les autres suivent leur contenu). */
const SHRINKABLE = new Set(["block", "shape", "image", "plot", "text"]);

/**
 * Ramène dans la page les objets donnés qui en sortent (tous par défaut), verrouillés compris : c'est demandé. Un
 * groupe se déplace d'un bloc ; un objet plus grand que la page est réduit quand son genre le permet. Un fil suit ses
 * extrémités : ses coudes fixés sont oubliés et ses points libres ramenés sur la page.
 */
export function bringInside(doc: SpecDocument, p: Page, ids?: readonly string[]): void {
  const wanted = outsideObjects(doc, p).filter(o => !ids || ids.includes(o.id));
  const done = new Set<string>();
  /** Décalage d'un intervalle [lo, lo + len] pour tenir dans [0, size]. */
  const shift = (lo: number, len: number, size: number) => {
    if (lo >= -1e-6 && lo + len <= size + 1e-6) return 0;
    const m = len + 2 * INSET <= size ? INSET : 0;
    return Math.max(m, Math.min(lo, size - len - m)) - lo;
  };
  for (const o of wanted) {
    if (done.has(o.id)) continue;
    if (o.type === "connector") {
      const c = o.props as { from: Record<string, unknown>; to: Record<string, unknown>; waypoints?: unknown };
      const clamp = (e: Record<string, unknown>) => (typeof e.x === "number" && typeof e.y === "number"
        ? { x: Math.max(0, Math.min(p.size.w, e.x)), y: Math.max(0, Math.min(p.size.h, e.y)) } : e);
      const { waypoints: _w, ...rest } = o.props as Record<string, unknown>;
      o.props = { ...rest, from: clamp(c.from), to: clamp(c.to), points: [] };
      continue;
    }
    const unit = o.group ? p.order.map(id => doc.objects[id]!).filter(q => q && q.group === o.group && q.type !== "connector") : [o];
    for (const q of unit) if (SHRINKABLE.has(q.type) && !q.rot) { q.w = Math.min(q.w, p.size.w); if (q.type !== "text") q.h = Math.min(q.h, p.size.h); }
    const boxes = unit.map(q => aabb(q, q.rot));
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
    const dx = shift(x, Math.max(...boxes.map(b => b.x + b.w)) - x, p.size.w), dy = shift(y, Math.max(...boxes.map(b => b.y + b.h)) - y, p.size.h);
    for (const q of unit) { q.x = Math.round((q.x + dx) * 100) / 100; q.y = Math.round((q.y + dy) * 100) / 100; done.add(q.id); }
  }
}

function copyName(doc: SpecDocument, name: string): string {
  const base = name.replace(/ \(copie(?: \d+)?\)$/, "");
  const used = new Set(doc.pages.map(p => p.name));
  let candidate = `${base} (copie)`;
  for (let k = 2; used.has(candidate); k++) candidate = `${base} (copie ${k})`;
  return candidate;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
