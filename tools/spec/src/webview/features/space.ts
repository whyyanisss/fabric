import { joinNext, pushBelow, shiftBelow, spaceLine } from "../../core/model/space.ts";
import { flash, pointer, sel, sync } from "../app/context.ts";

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
  const step = `space:${pageId}:${dir}`, mm = doc.settings.grid.size;
  if (dir > 0) {
    let r: ReturnType<typeof pushBelow> = null;
    sync.update(d => { r = pushBelow(d, pageId, y, mm); }, step);
    const done = r as ReturnType<typeof pushBelow>;
    if (done === null) flash("Rien à décaler plus bas.");
    else if (done === "wire") flash("Page pleine, et un fil relie les deux parties.");
    else if (done === "full") flash("Page pleine.");
    else if (done.to) flash(done.created ? "Page pleine : la fin passe sur une nouvelle page." : "Page pleine : la fin passe sur la page suivante.");
  } else {
    let done: number | null = 0, joined = false;
    sync.update(d => { done = shiftBelow(d, pageId, y, -mm); if (!done && !repeat) joined = joinNext(d, pageId, y, mm); }, step);
    if (done === null && !joined) flash("Rien à remonter.");
  }
  sel.draw();
}
