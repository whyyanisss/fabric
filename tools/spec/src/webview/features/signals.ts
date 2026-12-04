import { blockProps } from "../../core/blocks/blocks.ts";
import { signalTableProps } from "../../core/blocks/signals.ts";
import { boxOf } from "../../core/model/objectOps.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { createTable, fitTable } from "../../core/tables/tables.ts";
import { edit, flash, fonts, sel, sync } from "../app/context.ts";
import { withDefaults } from "./defaults.ts";
import { placeBelow } from "./place.ts";

/**
 * « Tableau des signaux » : pour chaque bloc sélectionné, un tableau de ses ports (Signal · Description)
 * posé sous lui, au style par défaut des tableaux. Une seule étape d'annulation.
 */
export function signalTable(): void {
  const doc = sync.doc;
  if (!doc || !fonts) return;
  const blocks = sel.selectedObjects().filter(o => o.type === "block" && blockProps(o).ports.length);
  if (!blocks.length) { flash("Sélectionner un bloc qui a des ports."); return; }
  const made: SpecObject[] = [];
  for (const o of blocks) {
    const page = doc.pages.find(x => x.id === o.page)!;
    const t = withDefaults(createTable(page.id, o.x, 0, signalTableProps(blockProps(o)), fonts));
    fitTable(t, fonts);
    // Les tableaux déjà posés dans cette action comptent comme obstacles.
    placeBelow({ ...doc, objects: { ...doc.objects, ...Object.fromEntries(made.map(m => [m.id, m])) } }, { ...page, order: [...page.order, ...made.filter(m => m.page === page.id).map(m => m.id)] }, boxOf(o), t);
    made.push(t);
  }
  edit(d => { for (const t of made) { d.objects[t.id] = t; d.pages.find(x => x.id === t.page)!.order.push(t.id); } });
  sel.select(made.map(t => t.id));
  flash(made.length > 1 ? `${made.length} tableaux des signaux ajoutés.` : `Tableau des signaux de « ${blockProps(blocks[0]!).title} » ajouté : description à compléter.`);
}
