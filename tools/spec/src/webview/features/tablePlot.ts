import { newId } from "../../core/model/ids.ts";
import { boxOf } from "../../core/model/objectOps.ts";
import { plotFromTable } from "../../core/plot/fromTable.ts";
import { createPlot } from "../../core/plot/plot.ts";
import { tableProps } from "../../core/tables/tables.ts";
import { edit, flash, sel, sync } from "../app/context.ts";
import { placeBelow } from "./place.ts";

/** Graphique du tableau choisi, ou de ses cases choisies, posé dessous ; il suit ensuite les valeurs du tableau. */
export function plotTable(): void {
  const doc = sync.doc, t = sel.ids.length === 1 ? doc?.objects[sel.ids[0]!] : undefined;
  if (!doc || !sync.editable || t?.type !== "table") return;
  const props = plotFromTable(t.id, tableProps(t), sel.cell?.id === t.id ? sel.cell : null);
  if (!props) { flash("Aucune colonne de nombres à tracer."); return; }
  const page = doc.pages.find(p => p.id === t.page)!, o = createPlot(page.id, newId("o"), t.x, 0, props);
  placeBelow(doc, page, boxOf(t), o);
  edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === o.page)!.order.push(o.id); });
  sel.select([o.id]);
}
