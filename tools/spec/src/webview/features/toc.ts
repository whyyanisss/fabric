import { headings } from "../../core/docs/docfields.ts";
import { newId } from "../../core/model/ids.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { currentPage, edit, flash, pointer, sel, sync } from "../app/context.ts";
import { withDefaults } from "./defaults.ts";

/**
 * Sommaire en un geste (clic droit sur la page, bouton « Démarrer ») : posé à l'endroit voulu, sur la largeur
 * restante de la page, rempli à partir des titres (Titre 1, 2, 3) des zones de texte.
 */
export function insertToc(at?: { pageId: string; x: number; y: number } | null): void {
  const doc = sync.doc;
  if (!doc || !sync.editable) return;
  const where = at ?? (pointer.inside && pointer.pageId ? { pageId: pointer.pageId, x: pointer.x, y: pointer.y } : null);
  const page = (where && doc.pages.find(p => p.id === where.pageId)) || currentPage();
  if (!page) return;
  const [mt, mr, , ml] = page.margins, x = where ? Math.max(ml, Math.round(where.x)) : ml;
  const o: SpecObject = withDefaults({ id: newId("o"), page: page.id, type: "toc", x, y: where ? Math.round(where.y) : mt, w: Math.max(40, page.size.w - mr - x), h: 6, rot: 0, locked: false, hidden: false, group: null, props: { kind: "headings", entries: [] }, style: {} });
  edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === page.id)!.order.push(o.id); });
  sel.select([o.id]);
  flash(headings(doc).length ? "Sommaire ajouté : niveaux et numérotation dans le panneau." : "Sommaire ajouté, vide pour l'instant : il reprendra les titres (Titre 1, 2, 3) de vos zones de texte.");
}
