import { deleteObjects, insertPage, setupOf } from "../../core/model/index.ts";
import type { Asset, Page, SpecDocument, SpecObject } from "../../core/model/types.ts";
import { createImage, imageSize } from "../../core/images/image.ts";
import { textContent } from "../../core/scene/scene.ts";
import { plainText } from "../../core/text/index.ts";
import { flowBreakList, isFlow } from "../../core/text/textobject.ts";
import { currentPage, fonts, sel, sync, workspace, ws } from "../app/context.ts";
import type { TextEditor } from "../editor/textEditor.ts";
import { closeEditor, editingId, editor, openEditor } from "./text.ts";

/**
 * Prendre des notes diapo par diapo : une page de cours arrive en image sur la page où l'on écrivait. L'endroit de la
 * dernière saisie est retenu par document : au retour du mur, on tape sans rien chercher.
 */

/** Largeur d'une page de cours dans les notes (mm) : elle se lit encore, et laisse voir le texte autour. Hauteur d'une feuille. */
const SLIDE_MM = 110, TALL_MM = 156;

const KEY = "fabric.spec.plume";
interface Caret { id: string; pos: number }
const file = () => new URLSearchParams(location.search).get("file")?.replaceAll("\\", "/").toLowerCase() ?? "";
const all = (): Record<string, Caret> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Caret>; } catch { return {}; } };
let last: Caret | null = null;

/** Le curseur a bougé dans une zone de texte. */
export function note(): void {
  if (editor && editingId && sync.doc?.objects[editingId]?.type === "text") last = { id: editingId, pos: editor.caret };
}

/** Là où l'on en était : un texte, ou la dernière image posée. */
function place(): Caret | null {
  const c = last ?? all()[file()], o = c && sync.doc?.objects[c.id];
  return c && o && !o.hidden ? c : null;
}
function caret(): Caret | null {
  const c = place(), o = c && sync.doc!.objects[c.id]!;
  return o?.type === "text" && !o.locked ? c : null;
}

/** L'image se voit en entier, avec un peu de feuille dessous. */
function reveal(o: SpecObject): void {
  const r = ws.getBoundingClientRect(), y = workspace.toClient(o.page, 0, o.y).y, low = workspace.toClient(o.page, 0, o.y + o.h).y;
  if (y < r.top + 60 || low > r.bottom - 40) ws.scrollBy({ top: Math.min(y - r.top - 60, low - (r.top + r.height * .66)) });
}

/** Reprend la saisie où elle s'était arrêtée. */
export function resume(): void {
  const c = caret(), at = place();
  if (!c && at) reveal(sync.doc!.objects[at.id]!);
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

type Box = { x: number; y: number; w: number; h: number };

/**
 * Où poser une image de cette taille : à partir de `y`, sous ce qui la gênerait ; sinon en haut d'une page suivante qui a la
 * place, sinon sur une nouvelle, ajoutée au document.
 */
function freeSpot(doc: SpecDocument, from: string, at: { x: number; y: number }, w: number, h: number): { page: Page; x: number; y: number } {
  const start = Math.max(0, doc.pages.findIndex(p => p.id === from)), pages = doc.pages.slice(start).filter(p => p.kind === "page");
  for (const page of pages) {
    const [top, , bottom, left] = page.margins, first = page.id === from, x = first ? at.x : left;
    const there = page.order.map(id => doc.objects[id]).filter((o): o is SpecObject => !!o && !o.hidden && o.x < x + w && o.x + o.w > x).sort((a, b) => a.y - b.y);
    let y = first ? at.y : top;
    for (const o of there) if (o.y < y + h + GAP && o.y + o.h > y - GAP) y = o.y + o.h + GAP;
    if (y + h <= page.size.h - bottom) return { page, x, y };
  }
  const page = insertPage(doc, start + pages.length, setupOf(pages.at(-1) ?? doc.pages[start]!));
  return { page, x: page.margins[3], y: page.margins[0] };
}
/** Entre deux objets posés l'un sous l'autre (mm). */
const GAP = 4;

/** Le bas de ce qu'il y a sur la page. */
const lowest = (doc: SpecDocument, page: Page): number => Math.max(page.margins[0] - GAP, ...page.order.map(id => doc.objects[id]).filter(o => o && !o.hidden).map(o => o!.y + o!.h)) + GAP;

export interface Slide { asset: Asset; /** px. */ w: number; h: number }

/**
 * Pose des pages de cours, déjà rangées à côté du document : de simples images, les unes sous les autres. `here` : sous le texte
 * qu'on est en train d'écrire (menu « / »), sinon sous ce que porte la page. Dans un texte de cours, qui coule de page en page,
 * elles s'ancrent au curseur : le texte les suivrait mal autrement.
 */
export function placeSlides(list: Slide[], here = false): void {
  if (!sync.doc || !sync.editable || !fonts || !list.length) return;
  const size = (s: Slide) => imageSize(s.w, s.h, Math.min(SLIDE_MM, TALL_MM * s.w / s.h)), c = editor && editingId ? { id: editingId, pos: editor.caret } : place(), text = c && sync.doc.objects[c.id];
  if (c && text && isFlow(text) && !text.locked && (editor || openAt(c))) {
    const made = anchorSlides(list.map(s => ({ asset: s.asset, ...size(s) })), text);
    if (!here) { closeEditor(true); sel.select(made); }
    return;
  }
  closeEditor(true);
  const now = sync.doc, own = c ? now.objects[c.id] ?? text : null, page = now.pages.find(p => p.id === own?.page) ?? currentPage(), ids: string[] = [];
  if (!page) return;
  // Le texte n'avait que « / » (fermé vide, il a pu disparaître) : l'image prend sa place.
  const blank = here && own?.type === "text" && !plainText(textContent(own)).trim();
  let at: { page: string } & Pick<Box, "x" | "y"> = here && own ? { page: page.id, x: own.x, y: blank ? own.y : own.y + own.h + GAP } : { page: page.id, x: page.margins[3], y: lowest(now, page) };
  sync.update(d => {
    if (blank && d.objects[own.id]) deleteObjects(d, [own.id]);
    for (const s of list) {
      const { w, h } = size(s), spot = freeSpot(d, at.page, at, w, h), o = createImage(spot.page.id, s.asset, Math.round(spot.x), Math.round(spot.y), w, h);
      d.assets[s.asset.id] = s.asset;
      d.objects[o.id] = o;
      spot.page.order.push(o.id);
      ids.push(o.id);
      at = { page: spot.page.id, x: spot.x, y: spot.y + h + GAP };
    }
  }, true);
  sel.select(ids);
  // Plusieurs pages : on se retrouve à la dernière, là où l'on continue.
  last = { id: ids.at(-1)!, pos: 0 };
  reveal(sync.doc.objects[last.id]!);
}

function anchorSlides(list: { asset: Asset; w: number; h: number }[], text: SpecObject): string[] {
  const made = list.map(s => createImage(text.page, s.asset, Math.round(text.x), Math.round(text.y), Math.min(s.w, text.w), s.h * Math.min(1, text.w / s.w)));
  // `sync.update`, et non `edit` : la saisie reste ouverte.
  sync.update(d => { list.forEach((s, i) => { const o = made[i]!; d.assets[s.asset.id] = s.asset; d.objects[o.id] = o; d.pages.find(p => p.id === o.page)!.order.push(o.id); }); }, true);
  editor!.insertEmbeds(made.map(o => ({ ref: o.id, h: o.h, kind: "Image" })));
  editor!.save();
  // La suite est passée à la page suivante : on y va.
  const now = { id: text.id, pos: editor!.caret };
  if (pageAt(sync.doc!.objects[text.id]!, now.pos) !== shown) openAt(now);
  roomBelow();
  return made.map(o => o.id);
}

/** Un fichier de code, en bloc, dans le texte qu'on écrit. */
export function placeCode(source: string, language: string): void {
  if (!editor) return;
  editor.insertCode(source, language);
  editor.save();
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
