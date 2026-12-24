import { insertPage, newId, setupOf } from "../../core/model/index.ts";
import type { Asset, Page, SpecDocument, SpecObject } from "../../core/model/types.ts";
import { createImage, imageSize } from "../../core/images/image.ts";
import { layoutTextObject } from "../../core/scene/scene.ts";
import { plainDoc } from "../../core/text/index.ts";
import { flowBreakList, isFlow } from "../../core/text/textobject.ts";
import { currentPage, fonts, sync, ws } from "../app/context.ts";
import type { TextEditor } from "../editor/textEditor.ts";
import { closeEditor, editingId, editor, openEditor } from "./text.ts";

/**
 * Prendre des notes diapo par diapo : une page de cours arrive là où l'on écrivait, et le curseur passe dessous. L'endroit
 * de la dernière saisie est retenu par document : au retour du mur, on tape sans rien chercher.
 */

/** Largeur d'une page de cours dans les notes (mm) : elle se lit encore, et laisse voir le texte autour. */
const SLIDE_MM = 110;
/** Place gardée sous la page de cours pour commencer à écrire (mm). */
const ROOM = 14;

const KEY = "fabric.spec.plume";
interface Caret { id: string; pos: number }
const file = () => new URLSearchParams(location.search).get("file")?.replaceAll("\\", "/").toLowerCase() ?? "";
const all = (): Record<string, Caret> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Caret>; } catch { return {}; } };
let last: Caret | null = null;

/** Le curseur a bougé dans une zone de texte. */
export function note(): void {
  if (editor && editingId && sync.doc?.objects[editingId]?.type === "text") last = { id: editingId, pos: editor.caret };
}

function caret(): Caret | null {
  const c = last ?? all()[file()], o = c && sync.doc?.objects[c.id];
  return c && o?.type === "text" && !o.locked && !o.hidden ? c : null;
}

/** Reprend la saisie où elle s'était arrêtée. */
export function resume(): void {
  const c = caret();
  if (!c || !sync.editable || editor) return;
  openAt(c);
  roomBelow();
}

/** La ligne où l'on écrit, aux deux tiers de l'écran au plus bas : de quoi noter sans défiler. */
function roomBelow(): void {
  if (!editor) return;
  const r = ws.getBoundingClientRect(), over = editor.view.coordsAtPos(editor.caret).bottom - (r.top + r.height * .66);
  if (over > 0) ws.scrollBy({ top: over });
}

/** Page où se voit ce point d'un texte : celle du texte, ou une de ses pages de suite. */
function pageAt(o: SpecObject, pos: number): string {
  const content = (o.props.content as { content?: unknown[] } | undefined)?.content;
  if (!isFlow(o) || !content || !editor) return o.page;
  const block = editor.blockAt(pos), part = flowBreakList(o).filter(b => b[1] <= block).length;
  return (part && sync.doc!.pages.filter(p => p.continues === o.id)[part - 1]?.id) || o.page;
}

/** Ouvre le texte sur la page où est le curseur, et l'y remet. */
function openAt(c: Caret): TextEditor | null {
  openEditor(c.id);
  const page = editor && pageAt(sync.doc!.objects[c.id]!, c.pos);
  if (page && page !== sync.doc!.objects[c.id]!.page) openEditor(c.id, false, { pageId: page, clientX: -1, clientY: -1 });
  shown = page;
  const ed = editor as TextEditor | null;
  ed?.restore(c.pos);
  return ed;
}
/** Page sur laquelle le texte est ouvert. */
let shown: string | null = null;

/** Sous le dernier objet de la page, sinon sur la première suivante qui a la place, sinon sur une nouvelle. */
function freeSpot(doc: SpecDocument, from: string, h: number): { page: Page; x: number; y: number; fresh?: boolean } {
  const pages = doc.pages.slice(Math.max(0, doc.pages.findIndex(p => p.id === from))).filter(p => p.kind === "page");
  for (const page of pages) {
    const [top, , bottom, left] = page.margins, low = Math.max(top - 6, ...page.order.map(id => doc.objects[id]).filter(o => o && !o.hidden).map(o => o!.y + o!.h));
    if (low + 6 + h <= page.size.h - bottom) return { page, x: left, y: low + 6 };
  }
  const base = pages.at(-1) ?? doc.pages.at(-1)!, copy = structuredClone(doc), page = insertPage(copy, copy.pages.length, setupOf(base));
  return { page, x: page.margins[3], y: page.margins[0], fresh: true };
}

/** Le texte de cours qui reçoit la page : celui où l'on écrit, celui de la page affichée, sinon un nouveau, à la première place libre. */
function openFlow(h: number): boolean {
  const doc = sync.doc!, flow = (id: string | null | undefined) => { const o = id ? doc.objects[id] : undefined; return o && isFlow(o) && !o.locked ? o : null; };
  if (editor && flow(editingId)) return true;
  const c = caret(), here = c ? doc.pages.find(p => p.id === doc.objects[c.id]!.page) : currentPage();
  const own = flow(c?.id) ?? flow(here?.continues) ?? flow(here?.order.find(id => flow(id)));
  if (own) {
    return !!openAt(c?.id === own.id ? c : { id: own.id, pos: Infinity });
  }
  if (!here) return false;
  closeEditor(true);
  const spot = freeSpot(sync.doc!, here.id, h + ROOM), id = newId("o");
  sync.update(d => {
    if (spot.fresh) d.pages.push(structuredClone(spot.page));
    const p = d.pages.find(x => x.id === spot.page.id)!;
    const o: SpecObject = { id, page: p.id, type: "text", x: spot.x, y: spot.y, w: Math.max(20, p.size.w - p.margins[1] - p.margins[3]), h: 0, rot: 0, locked: false, hidden: false, group: null, props: { content: plainDoc(), flow: true }, style: {} };
    o.h = layoutTextObject(o, fonts!).height;
    d.objects[id] = o;
    p.order.push(id);
  }, true);
  return !!openAt({ id, pos: 0 });
}

/** Pose une page de cours, déjà rangée à côté du document. */
export function placeSlide(asset: Asset, size: { w: number; h: number }): void {
  if (!sync.doc || !sync.editable || !fonts) return;
  const fit = imageSize(size.w, size.h, SLIDE_MM * Math.min(1, size.w / size.h));
  if (!openFlow(fit.h) || !editor || !editingId) return;
  const t = sync.doc.objects[editingId]!, o = createImage(t.page, asset, Math.round(t.x), Math.round(t.y), Math.min(fit.w, t.w), fit.h * Math.min(1, t.w / fit.w));
  // `sync.update`, et non `edit` : la saisie reste ouverte.
  sync.update(d => { d.assets[asset.id] = asset; d.objects[o.id] = o; d.pages.find(p => p.id === o.page)!.order.push(o.id); }, true);
  editor.insertEmbed(o.id, o.h, "Image");
  editor.save();
  // La suite est passée à la page suivante : on y va.
  const now = { id: editingId, pos: editor.caret };
  if (pageAt(sync.doc.objects[editingId]!, now.pos) !== shown) openAt(now);
  roomBelow();
}

export function install(): void {
  addEventListener("pagehide", () => {
    note();
    if (!last || !file()) return;
    const { [file()]: _old, ...rest } = all();
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-60), [file(), last]]))); } catch { /* stockage indisponible */ }
  });
}
