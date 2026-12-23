import { cropImage } from "./crop.ts";
import { editAsmPipe } from "./asmpipe.ts";
import { editTree } from "./treeEdit.ts";
import { editMath } from "./mathEdit.ts";
import { deleteObjects, duplicateObjects, groupObjects, moveObjects, newId, setBox, setLocked, type SpecObject } from "../../core/model/index.ts";
import { editPrimaryInline } from "./primaryEdit.ts";
import { layoutTextObject } from "../../core/scene/scene.ts";
import { union } from "../../core/geometry/geometry.ts";
import { boxOf } from "../../core/model/objectOps.ts";
import { labelFrame } from "../../core/shapes/shapes.ts";
import { fitBlock } from "../../core/blocks/blocks.ts";
import { createConnector } from "../../core/connectors/connectors.ts";
import { fitState } from "../../core/fsm/fsm.ts";
import { PASTE_OFFSET, currentPage, edit, flash, fonts, props, sel, sync } from "../app/context.ts";
import { closeEditor, editCode, openCellEditor, openEditor } from "./text.ts";

/** Objets sélectionnés : géométrie, déplacement au clavier, suppression, duplication, groupes, verrou, édition, flèche entre deux objets, annuler / rétablir. */

/* ---------- Objets ---------- */

export function setGeometry(field: "x" | "y" | "w" | "h", v: number): void {
  const objs = sel.selectedObjects();
  if (!objs.length || !fonts) return;
  const u = union(objs.map(boxOf))!;
  edit(d => {
    if (field === "x" || field === "y") moveObjects(d, sel.ids, field === "x" ? v - u.x : 0, field === "y" ? v - u.y : 0);
    else if (objs.length === 1) {
      const o = d.objects[objs[0]!.id]!;
      const b = { ...boxOf(o), [field]: Math.max(field === "w" ? 5 : 1, v) };
      setBox(d, o.id, b);
      if (o.type === "text") o.h = layoutTextObject(o, fonts!).height;
      if (o.type === "block") fitBlock(o, fonts!);
      if (o.type === "state") { const c = field === "w" ? o.w : o.h; o.x += (o.w - c) / 2; o.y += (o.h - c) / 2; o.w = o.h = c; fitState(o, fonts!); } // reste un cercle
    }
  });
}

/** Déplacement au clavier : un pas de grille (1/subdivisions), Maj ×10, Alt 0,1 mm ; les répétitions forment une étape. */
export function nudge(dxs: number, dys: number, e: KeyboardEvent): void {
  const doc = sync.doc;
  if (!doc || !sel.ids.length) return;
  const g = doc.settings.grid;
  const step = e.altKey ? 0.1 : (g.size / Math.max(1, g.subdivisions)) * (e.shiftKey ? 10 : 1);
  edit(d => moveObjects(d, sel.ids, dxs * step, dys * step), "nudge");
  sel.draw();
}

export function deleteSelection(): void {
  const n = sel.ids.length;
  if (!n) return;
  const ids = [...sel.ids];
  sel.clear();
  edit(d => deleteObjects(d, ids));
  flash(`${n} objet${n > 1 ? "s supprimés" : " supprimé"}`);
}

export function duplicateSelection(): void {
  if (!sel.ids.length) return;
  let ids: string[] = [];
  edit(d => { ids = duplicateObjects(d, sel.ids, PASTE_OFFSET, PASTE_OFFSET); });
  sel.select(ids);
}

export function groupSelection(): void {
  if (sel.ids.length < 2) return;
  let gid: string | null = null;
  edit(d => { gid = groupObjects(d, sel.ids); });
  if (gid) { sel.select(sel.ids); flash("Objets groupés."); }
}

export function toggleLock(): void {
  const objs = sel.selectedObjects();
  if (!objs.length) return;
  const lock = !objs.every(o => o.locked);
  edit(d => setLocked(d, sel.ids, lock));
  flash(lock ? "Verrouillé." : "Déverrouillé.");
}

/** Un seul objet sélectionné dont on peut éditer le texte : zone de texte, ou forme à étiquette. */
export function editableText(): SpecObject | null {
  const objs = sel.selectedObjects();
  const o = objs.length === 1 ? objs[0]! : null;
  return o && (o.type === "text" || (o.type === "shape" && labelFrame(o))) ? o : null;
}

export function editSelection(): void {
  const objs = sel.selectedObjects();
  // Règle unique : le texte principal s'édite sur place (fil, état, bloc, légende, formule, case de barre de bits).
  if (objs.length === 1 && editPrimaryInline(objs[0]!)) return;
  if (objs.length === 1 && objs[0]!.type === "timing") { props.focusTitle(); return; } // chronogramme : texte des signaux
  if (objs.length === 1 && objs[0]!.type === "asmpipe") { editAsmPipe(objs[0]!); return; } // pipeline : sa fenêtre
  if (objs.length === 1 && objs[0]!.type === "filetree") { editTree(objs[0]!.id); return; } // arborescence : sur la page
  if (objs.length === 1 && objs[0]!.type === "math") { editMath(objs[0]!.id); return; } // formule : sur la page
  if (objs.length === 1 && objs[0]!.type === "image") { cropImage(objs[0]!.id); return; } // image : son cadre, sur la page
  if (objs.length === 1 && objs[0]!.type === "plot") { props.focusTitle(); return; } // dans le panneau
  if (objs.length === 1 && objs[0]!.type === "code") { editCode(objs[0]!.id); return; }
  if (objs.length === 1 && objs[0]!.type === "table") {
    const c = sel.cell?.id === objs[0]!.id ? sel.cell : { r1: 0, c1: 0 };
    openCellEditor(objs[0]!.id, c.r1, c.c1);
    return;
  }
  const o = editableText();
  if (o) openEditor(o.id);
}

export function selectAll(): void {
  const p = sel.pageId ? sync.doc?.pages.find(x => x.id === sel.pageId) : currentPage();
  if (p) sel.select([...p.order], p.id);
}

/** Tab / Maj+Tab : objet suivant / précédent de la page, dans l'ordre d'empilement. */
export function cycle(dir: 1 | -1): void {
  const doc = sync.doc, p = sel.pageId ? doc?.pages.find(x => x.id === sel.pageId) : currentPage();
  if (!p || !p.order.length) return;
  const cur = sel.ids.length ? p.order.indexOf(sel.ids[0]!) : -1;
  const next = p.order[(cur + dir + p.order.length) % p.order.length]!;
  sel.select([next]);
}


/* ---------- Flèche entre deux objets ---------- */

export function linkSelection(): void {
  const [a, b] = sel.ids.map(id => sync.doc?.objects[id]);
  if (!a || !b || a.page !== b.page) return;
  // Bords qui se font face : axe où les centres sont le plus éloignés.
  const dx = b.x + b.w / 2 - (a.x + a.w / 2), dy = b.y + b.h / 2 - (a.y + a.h / 2);
  const [sa, sb] = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? ["right", "left"] : ["left", "right"]) : (dy >= 0 ? ["bottom", "top"] : ["top", "bottom"]);
  const id = newId("o");
  edit(d => {
    const c = createConnector(d, id, a.page, { obj: a.id, anchor: { side: sa as "right", t: 0.5 } }, { obj: b.id, anchor: { side: sb as "left", t: 0.5 } });
    d.objects[id] = c;
    d.pages.find(p => p.id === a.page)!.order.push(id);
  }, true);
  sel.select([id]);
  flash("Flèche créée.");
}

/* ---------- Actions ---------- */

export function undo(): void {
  closeEditor(true);
  sel.cancel();
  if (sync.undo()) flash("Annulé.");
}

export function redo(): void {
  closeEditor(true);
  sel.cancel();
  if (sync.redo()) flash("Rétabli.");
}
