import type { Id, SpecObject } from "../../core/model/types.ts";
import { union } from "../../core/geometry/geometry.ts";
import { boxOf } from "../../core/model/objectOps.ts";
import { stateMinD } from "../../core/fsm/fsm.ts";
import { machineOf, machineVerilog, outputTable, transitionTable, vIdent } from "../../core/fsm/machine.ts";
import { createTable } from "../../core/tables/tables.ts";
import { fitCode } from "../../core/code/code.ts";
import { newId } from "../../core/model/ids.ts";
import { insertPage, setupOf } from "../../core/model/pageOps.ts";
import { edit, flash, fonts, sel, sync } from "../app/context.ts";

/**
 * Actions sur une machine à états entière (celle des états sélectionnés) : la sélectionner, ajuster toutes ses
 * bulles, poser son tableau des transitions, son tableau des sorties ou son squelette Verilog sous le diagramme.
 */

export type FsmAction = "select" | "fit" | "table" | "outputs" | "verilog";

export function fsmAction(kind: FsmAction): void {
  const doc = sync.doc;
  if (!doc || !fonts) return;
  const m = machineOf(doc, sel.ids);
  if (!m.states.length) return;
  const all: Id[] = [...m.states.map(s => s.id), ...m.transitions.map(t => t.o.id)];
  if (kind === "select") { sel.select(all); return; }
  if (kind === "fit") {
    edit(d => {
      for (const s of m.states) {
        const o = d.objects[s.id];
        if (!o || o.locked) continue;
        const n = stateMinD(o, fonts!), cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        Object.assign(o, { x: cx - n / 2, y: cy - n / 2, w: n, h: n });
      }
    });
    flash(`${m.states.length} bulle${m.states.length > 1 ? "s ajustées" : " ajustée"}`);
    return;
  }
  // Code Verilog : sur une nouvelle page après celle du diagramme (il est long). Tableaux : sous le diagramme, à la
  // première place libre (sous les objets déjà posés là), sinon en haut de la page.
  const page = doc.pages.find(p => p.id === m.states[0]!.page)!;
  const [mt, mr, mb, ml] = page.margins;
  const box = union(all.map(id => boxOf(doc.objects[id]!)))!;
  if (kind === "verilog") {
    const init = m.states.find(s => (s.props as { initial?: boolean }).initial);
    const name = vIdent(`fsm_${(init?.props as { name?: string } | undefined)?.name ?? "machine"}`.toLowerCase());
    let id = "";
    edit(d => {
      const pg = insertPage(d, d.pages.findIndex(p => p.id === page.id) + 1, setupOf(page), `${page.name} — Verilog`);
      if (page.master) pg.master = page.master;
      const o: SpecObject = { id: newId("o"), page: pg.id, type: "code", x: ml, y: mt, w: page.size.w - ml - mr, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { language: "verilog", source: machineVerilog(m, name), lineNumbers: true, size: 7 }, style: {} };
      fitCode(o, fonts!);
      d.objects[o.id] = o; pg.order.push(o.id); id = o.id;
    });
    sel.select([id]);
    flash("Squelette Verilog ajouté sur une nouvelle page : à relire.");
    return;
  }
  const props = kind === "table" ? transitionTable(m) : outputTable(m);
  if (!props) { flash("Aucune sortie de Moore dans cette machine."); return; }
  const o = createTable(page.id, Math.max(ml, Math.min(box.x, page.size.w - mr - 1)), 0, props, fonts);
  o.x = Math.max(ml, Math.min(o.x, page.size.w - mr - o.w));
  const others = page.order.map(id => doc.objects[id]).filter((x): x is SpecObject => !!x && !x.hidden).map(boxOf);
  let y = box.y + box.h + 8;
  for (let moved = true; moved;) {
    moved = false;
    for (const b of others) if (b.x < o.x + o.w && b.x + b.w > o.x && b.y < y + o.h + 6 && b.y + b.h + 6 > y) { y = b.y + b.h + 6; moved = true; }
  }
  o.y = y + o.h <= page.size.h - mb ? y : mt;
  edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === page.id)!.order.push(o.id); });
  sel.select([o.id]);
  flash(kind === "table" ? "Tableau des transitions ajouté." : "Tableau des sorties ajouté.");
}
