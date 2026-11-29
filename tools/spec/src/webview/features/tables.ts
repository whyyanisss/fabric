import { plainDoc } from "../../core/text/index.ts";
import {
  deleteCol, deleteRow, insertCol, insertRow, mergeAt, mergeCells, setCells, splitCell, tableProps, type TableProps, formatCells
} from "../../core/tables/tables.ts";
import { openTablePicker } from "../dialogs/tablePicker.ts";
import { $, edit, flash, props, sel, sync } from "../app/context.ts";

/** Tableaux : choix du modèle, opérations sur les cases. */

/* ---------- Tableaux ---------- */

export function openTables(el: HTMLElement = $("#tool-insert")): void {
  openTablePicker(el, (tool, label) => { sel.setTool(tool); flash(`${label} : clic sur la page`); });
}

/** Modifie le tableau sélectionné (nouvelles propriétés) ; la cellule sélectionnée reste valide. */
export function tableEdit(fn: (p: TableProps, c: { r1: number; c1: number; r2: number; c2: number } | null) => TableProps): void {
  const c = sel.cell, id = c?.id ?? sel.ids[0];
  const t = id ? sync.doc?.objects[id] : undefined;
  if (!t || t.type !== "table") return;
  edit(d => { const o = d.objects[t.id]!; o.props = fn(tableProps(o), c) as unknown as Record<string, unknown>; });
  const p = tableProps(sync.doc!.objects[t.id]!);
  if (sel.cell) {
    const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
    sel.cell = { ...sel.cell, r1: clamp(sel.cell.r1, p.cells.length), r2: clamp(sel.cell.r2, p.cells.length), c1: clamp(sel.cell.c1, p.cols.length), c2: clamp(sel.cell.c2, p.cols.length) };
    sel.draw();
    props.render();
  }
}

/** Opérations sur les lignes, colonnes et fusions (panneau, menu contextuel). */
export const tableOps: Record<string, (p: TableProps, c: { r1: number; c1: number; r2: number; c2: number }) => TableProps> = {
  rowAbove: (p, c) => insertRow(p, Math.min(c.r1, c.r2)),
  rowBelow: (p, c) => insertRow(p, Math.max(c.r1, c.r2) + (mergeAt(p, Math.max(c.r1, c.r2), c.c1)?.rs ?? 1)),
  colLeft: (p, c) => insertCol(p, Math.min(c.c1, c.c2)),
  colRight: (p, c) => insertCol(p, Math.max(c.c1, c.c2) + (mergeAt(p, c.r1, Math.max(c.c1, c.c2))?.cs ?? 1)),
  delRow: (p, c) => { let q = p; for (let r = Math.max(c.r1, c.r2); r >= Math.min(c.r1, c.r2); r--) q = deleteRow(q, r); return q; },
  delCol: (p, c) => { let q = p; for (let k = Math.max(c.c1, c.c2); k >= Math.min(c.c1, c.c2); k--) q = deleteCol(q, k); return q; },
  merge: (p, c) => mergeCells(p, c.r1, c.c1, c.r2, c.c2),
  split: (p, c) => splitCell(p, c.r1, c.c1),
  clear: (p, c) => setCells(p, c.r1, c.c1, c.r2, c.c2, { text: plainDoc() }),
  bold: (p, c) => formatCells(p, c.r1, c.c1, c.r2, c.c2, { op: "toggle", mark: "strong" }),
  italic: (p, c) => formatCells(p, c.r1, c.c1, c.r2, c.c2, { op: "toggle", mark: "em" }),
  plain: (p, c) => formatCells(p, c.r1, c.c1, c.r2, c.c2, { op: "clear" })
};

export function runTableOp(name: string): void {
  const op = tableOps[name];
  if (op) tableEdit((p, c) => (c ? op(p, c) : p));
}

