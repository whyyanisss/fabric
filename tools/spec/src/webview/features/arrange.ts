import { arrange, diagramOf } from "../../core/docs/arrange.ts";
import { similarTo } from "../../core/docs/objects.ts";
import type { Id } from "../../core/model/types.ts";
import { flow } from "../canvas/motion.ts";
import { currentPage, edit, flash, sel, sync } from "../app/context.ts";

/** Rangement d'un schéma ou d'une machine à états, et sélection des objets du même genre. */

const NODES = new Set(["block", "state", "shape"]);

/** Objets à ranger : ceux qu'on a choisis s'il y en a au moins deux, sinon tout le schéma de l'objet, sinon celui de la page. */
function targets(): Id[] {
  const doc = sync.doc, page = sel.ids.length ? sel.pageId : currentPage()?.id;
  if (!doc || !page) return [];
  const linked = diagramOf(doc, page, [...sel.ids]), picked = sel.ids.filter(id => NODES.has(doc.objects[id]?.type ?? ""));
  return picked.length > 1 ? linked.filter(id => picked.includes(id)) : linked;
}
export const canArrange = () => sync.editable && targets().length > 1;

export function arrangeDiagram(): void {
  const ids = targets();
  if (ids.length < 2) { flash("Rien à ranger : il faut au moins deux objets reliés par un fil."); return; }
  let fits = true;
  flow(() => edit(d => { fits = arrange(d, ids)?.fits ?? true; }));
  sel.draw();
  flash(`${ids.length} objets rangés${fits ? "" : ", plus larges que la page : la passer en paysage, ou ranger une partie à la fois"} (Ctrl+Z pour annuler).`);
}

export function selectSimilar(): void {
  const id = sel.ids[0], doc = sync.doc;
  if (!id || !doc) return;
  const ids = similarTo(doc, id);
  sel.select(ids);
  flash(ids.length > 1 ? `${ids.length} objets du même genre sur cette page.` : "Aucun autre objet de ce genre sur cette page.");
}
