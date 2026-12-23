import { copyObjects, parseClip, pasteObjects, type Clip } from "../../core/model/index.ts";
import { type RtDoc } from "../../core/text/index.ts";
import { isImageMime } from "../../core/images/image.ts";
import { createTable } from "../../core/tables/tables.ts";
import { gridTable, parseGrid } from "../../core/tables/grid.ts";
import { cellsText, pasteCells, runTableOp } from "./tables.ts";
import { PASTE_OFFSET, currentPage, edit, flash, fonts, pointer, sel, sync } from "../app/context.ts";
import { boxOf } from "../../core/model/objectOps.ts";
import { union } from "../../core/geometry/geometry.ts";
import { sendImageFile } from "./images.ts";
import { deleteSelection } from "./objects.ts";
import { addText, editor } from "./text.ts";

/** Presse-papiers : copier, couper, coller (objets SPEC, texte, images). */

/** Presse-papiers interne (repli si le presse-papiers du système n'est pas accessible). */
let clipboard: { clip: Clip; pasted: number } | null = null;


/* ---------- Presse-papiers ---------- */

export function copySelection(cut: boolean, data: DataTransfer | null): boolean {
  const doc = sync.doc;
  if (!doc || !sel.ids.length) return false;
  // Des cases choisies : leur contenu, à coller ici ou dans un tableur.
  const cells = sel.cell ? cellsText() : null;
  if (cells !== null) {
    clipboard = null;
    if (data) data.setData("text/plain", cells); else void navigator.clipboard?.writeText(cells).catch(() => {});
    if (cut) runTableOp("clear");
    flash(cut ? "Cases coupées." : "Cases copiées.");
    return true;
  }
  const clip = copyObjects(doc, sel.ids);
  clipboard = { clip, pasted: 0 };
  data?.setData("text/plain", JSON.stringify(clip));
  if (cut) deleteSelection();
  else flash(`${clip.objects.length} objet${clip.objects.length > 1 ? "s copiés" : " copié"}.`);
  return true;
}

/** Colle un presse-papiers SPEC, ou du texte brut (nouvelle zone de texte). */
/**
 * Colle le presse-papiers. Si le pointeur est sur une page (ou si `at` est donné : clic droit), la copie y est
 * centrée ; sinon, sur la page courante, décalée à chaque collage.
 */
export function pasteFrom(text: string | null, at?: { pageId: string; x: number; y: number } | null): void {
  const here = at ?? (pointer.inside && pointer.pageId ? { pageId: pointer.pageId, x: pointer.x, y: pointer.y } : null);
  const page = (here && sync.doc?.pages.find(p => p.id === here.pageId)) || (sel.pageId && sync.doc?.pages.find(p => p.id === sel.pageId)) || currentPage();
  if (!page || !sync.editable) return;
  const clip = text ? parseClip(text) : null;
  if (clip || (!text && clipboard)) {
    const c = clip ?? clipboard!.clip;
    if (!clipboard || JSON.stringify(clipboard.clip) !== JSON.stringify(c)) clipboard = { clip: c, pasted: 0 };
    clipboard.pasted++;
    // Coller sur la page d'origine décale chaque collage ; sur une autre page, à la même position.
    const samePage = c.objects[0]?.page === page.id;
    let dx = samePage ? PASTE_OFFSET * clipboard.pasted : 0, dy = dx;
    const solid = c.objects.filter(o => o.type !== "connector"), box = union((solid.length ? solid : c.objects).map(boxOf));
    if (here && box) { dx = Math.round(here.x - (box.x + box.w / 2)); dy = Math.round(here.y - (box.y + box.h / 2)); }
    let ids: string[] = [];
    edit(d => { ids = pasteObjects(d, c, page.id, dx, dy); });
    sel.select(ids);
    return;
  }
  if (text && !clip && pasteCells(text)) return;
  const grid = text ? parseGrid(text) : null;
  if (grid && fonts) {
    const [mt, mr, , ml] = page.margins, room = page.size.w - ml - mr, props = gridTable(grid, room), w = props.cols.reduce((a, b) => a + b, 0);
    const o = createTable(page.id, here ? Math.max(ml, Math.min(Math.round(here.x), page.size.w - mr - w)) : ml, here ? Math.round(here.y) : mt, props, fonts);
    edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === page.id)!.order.push(o.id); });
    sel.select([o.id]);
    flash(`Tableau collé : ${grid.length} lignes, ${grid[0]!.length} colonnes.`);
    return;
  }
  if (text && text.trim()) {
    const content: RtDoc = { type: "doc", content: text.replace(/\r/g, "").split(/\n{2,}/).map(par => ({ type: "paragraph" as const, content: par.trim() ? [{ type: "text" as const, text: par.replace(/\n/g, " ") }] : undefined })) };
    content.content.forEach(b => { if (!(b as { content?: unknown }).content) delete (b as { content?: unknown }).content; });
    addText(content, false);
  }
}

// Raccourcis Ctrl+X / Ctrl+V : les événements « cut » / « paste » du navigateur portent le presse-papiers du système
// (échange entre documents et fenêtres) ; s'ils n'arrivent pas (contexte sans accès), le repli interne agit.
let pasteFallback: ReturnType<typeof setTimeout> | undefined;
let cutFallback: ReturnType<typeof setTimeout> | undefined;
/** Ctrl+X / Ctrl+V : si le navigateur n'envoie pas d'événement « cut » / « paste », on agit quand même. */
export function armCutFallback(): void { cutFallback = setTimeout(() => copySelection(true, null), 60); }
export function armPasteFallback(): void { pasteFallback = setTimeout(() => pasteFrom(null), 60); }
/** Le presse-papiers interne contient-il quelque chose ? */
export const hasClip = () => clipboard !== null;

export function canActOnSelection(e: Event): boolean {
  const t = e.target instanceof Element ? e.target : null;
  return !editor && !t?.closest("input,select,textarea,[contenteditable]") && sync.editable;
}

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  document.addEventListener("copy", e => { if (canActOnSelection(e)) { if (copySelection(false, e.clipboardData)) e.preventDefault(); } });
  document.addEventListener("cut", e => {
    if (!canActOnSelection(e)) return;
    clearTimeout(cutFallback);
    if (copySelection(true, e.clipboardData)) e.preventDefault();
  });
  document.addEventListener("paste", e => {
    if (!canActOnSelection(e)) return;
    // Image du presse-papiers (capture d'écran, image copiée) : enregistrée à côté du document puis posée.
    const file = [...(e.clipboardData?.files ?? [])].find(f => isImageMime(f.type));
    if (file) { e.preventDefault(); clearTimeout(pasteFallback); void sendImageFile(file, null); return; }
    clearTimeout(pasteFallback);
    pasteFrom(e.clipboardData?.getData("text/plain") ?? null);
    e.preventDefault();
  });
}
