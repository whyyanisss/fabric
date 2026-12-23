import { breakBelow, shiftBelow, spaceLine } from "../../core/model/space.ts";
import { flash, pointer, sel, sync, workspace } from "../app/context.ts";

/**
 * Ctrl+Entrée : ouvre un carreau d'espace sous la souris (touche tenue : en continu), tout ce qui est plus bas descend.
 * Ctrl+Maj+Entrée le referme. Pendant la saisie d'un texte, la ligne de départ est celle du curseur de texte.
 */
export function openSpace(dir: 1 | -1, repeat: boolean): void {
  if (!sync.doc || !sync.editable) return;
  if (!pointer.inside || !pointer.pageId) { flash("Placez la souris là où ouvrir l'espace."); return; }
  spaceAt(pointer.pageId, spaceLine(sync.doc, pointer.pageId, pointer.x, pointer.y), dir, repeat);
}

/** `sync.update`, et non `edit` : un texte en cours de saisie reste ouvert. */
export function spaceAt(pageId: string, y: number, dir: 1 | -1, repeat = false): void {
  const doc = sync.doc;
  if (!doc || !sync.editable) return;
  let done: number | null = 0;
  sync.update(d => { done = shiftBelow(d, pageId, y, dir * d.settings.grid.size); }, `space:${pageId}:${dir}`);
  if (done === null) flash("Rien à décaler plus bas.");
  else if (done === 0 && dir > 0 && !repeat) {
    let id = "";
    sync.update(d => { id = breakBelow(d, pageId, y)?.id ?? ""; }, true);
    if (id) { requestAnimationFrame(() => workspace.scrollToPage(id)); flash("Page pleine : la suite passe sur une nouvelle page."); }
    else flash("Page pleine, et un fil relie les deux parties.");
  }
  sel.draw();
}
