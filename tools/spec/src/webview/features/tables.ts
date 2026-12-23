import { plainDoc } from "../../core/text/index.ts";
import {
  deleteCol, deleteRow, insertCol, insertRow, mergeAt, mergeCells, setCells, splitCell, tableProps, gridSpan, layoutTable, isBooktabs, toBooktabs, type TableProps, formatCells
} from "../../core/tables/tables.ts";
import { evenCols, fitCol, fitCols, groupCols, toggleOutside, gridText, parseGrid, pasteGrid, sortRows } from "../../core/tables/grid.ts";
import { openTablePicker } from "../dialogs/tablePicker.ts";
import { $, edit, flash, fonts, props, sel, sync } from "../app/context.ts";
import { plotTable } from "./tablePlot.ts";
import { openCellEditor } from "./text.ts";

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

/** Tri sous l'en-tête ; des cases fusionnées sur plusieurs lignes l'empêchent. */
function sorted(p: TableProps, col: number, dir: 1 | -1): TableProps {
  const q = sortRows(p, col, dir);
  if (!q) flash("Tri impossible : des cases sont fusionnées sur plusieurs lignes.");
  return q ?? p;
}

/** Tableaux du document encore en grille, que la commande passerait à filets. */
export const gridTables = () => Object.values(sync.doc?.objects ?? {}).filter(o => o.type === "table" && !o.locked && !isBooktabs(tableProps(o)));

/** Passe tous les tableaux (non verrouillés) du document à la présentation à filets, en une étape. */
export function allBooktabs(): void {
  const ids = gridTables().map(o => o.id);
  if (!ids.length) return;
  edit(d => {
    for (const id of ids) {
      const o = d.objects[id]!, { headerFill: _h, headerText: _t, borderColor: _b, zebraFill: _z, ...style } = o.style as Record<string, unknown>;
      o.props = toBooktabs(tableProps(o)) as unknown as Record<string, unknown>;
      o.style = style;
    }
  });
  flash(`${ids.length} tableau${ids.length > 1 ? "x" : ""} à filets (Ctrl+Z pour annuler).`);
}

/** Cases choisies, en texte à coller dans un tableur ; sans case choisie, tout le tableau. */
export function cellsText(whole = false): string | null {
  const c = whole ? null : sel.cell, o = sync.doc?.objects[c?.id ?? sel.ids[0] ?? ""];
  if (o?.type !== "table") return null;
  return c ? gridText(tableProps(o), c.r1, c.c1, c.r2, c.c2) : gridText(tableProps(o));
}

export function copyForSpreadsheet(): void {
  const t = cellsText(true);
  if (t !== null) navigator.clipboard.writeText(t).then(() => flash("Tableau copié : à coller dans un tableur."), () => flash("Le navigateur refuse l'accès au presse-papiers."));
}

/** Colle des valeurs à partir de la case choisie ; faux si aucune case ne l'est. */
export function pasteCells(text: string): boolean {
  const c = sel.cell;
  if (!c || sel.ids[0] !== c.id) return false;
  const rows = parseGrid(text) ?? [[text.trim()]], r = Math.min(c.r1, c.r2), k = Math.min(c.c1, c.c2);
  sel.cell = { id: c.id, r1: r, c1: k, r2: r + rows.length - 1, c2: k + rows[0]!.length - 1 };
  tableEdit(p => pasteGrid(p, r, k, rows));
  return true;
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
  sortUp: (p, c) => sorted(p, c.c1, 1),
  sortDown: (p, c) => sorted(p, c.c1, -1),
  even: p => evenCols(p),
  clear: (p, c) => setCells(p, c.r1, c.c1, c.r2, c.c2, { text: plainDoc() }),
  bold: (p, c) => formatCells(p, c.r1, c.c1, c.r2, c.c2, { op: "toggle", mark: "strong" }),
  italic: (p, c) => formatCells(p, c.r1, c.c1, c.r2, c.c2, { op: "toggle", mark: "em" }),
  plain: (p, c) => formatCells(p, c.r1, c.c1, c.r2, c.c2, { op: "clear" })
};

/** Le tableau choisi, seul et modifiable. */
function current() {
  const o = sel.ids.length === 1 ? sync.doc?.objects[sel.ids[0]!] : undefined;
  return o?.type === "table" && !o.locked && sync.editable ? o : null;
}

/** Titre au-dessus du tableau ou note en dessous : ajouté puis ouvert à la frappe, ou ôté s'il y est. */
export function outsideRow(which: "title" | "note"): void {
  const o = current();
  if (!o || !fonts) return;
  sel.cell = null;
  const f = fonts, head = (t: typeof o) => { const n = gridSpan(tableProps(t))[0]; return layoutTable(t, f).ys[n]!; };
  edit(d => {
    const t = d.objects[o.id]!, before = head(t), margin = d.pages.find(p => p.id === t.page)?.margins[0] ?? 0;
    t.props = toggleOutside(tableProps(t), which) as unknown as Record<string, unknown>;
    // Le tableau reste où il est : son titre se pose au-dessus, dans la marge au plus.
    const y = t.y - (head(t) - before);
    t.y = y < t.y ? Math.max(Math.min(t.y, margin), y) : y;
  });
  props.render();
  const p = tableProps(sync.doc!.objects[o.id]!), [top, end] = gridSpan(p);
  if (which === "title" && top) openCellEditor(o.id, 0, 0, true);
  else if (which === "note" && end < p.cells.length) openCellEditor(o.id, end, 0, true);
}

/** Réunit les colonnes choisies sous un titre commun, ouvert à la frappe. */
export function groupUnderTitle(): void {
  const o = current(), c = sel.cell;
  if (!o || !c) return;
  let at: { row: number; col: number } | null = null;
  tableEdit(p => { const g = groupCols(p, c.c1, c.c2); at ??= g; return g.props; });
  if (at) openCellEditor(o.id, (at as { row: number }).row, (at as { col: number }).col, true);
}

/** Colonne à la mesure de son contenu ; sans numéro, toutes, sans dépasser la marge de droite. */
export function fitColumns(i?: number): void {
  const o = current(), page = o && sync.doc!.pages.find(p => p.id === o.page);
  if (!o || !page || !fonts) return;
  const f = fonts;
  tableEdit(p => (i === undefined ? fitCols(p, o.style, f, Math.max(30, page.size.w - page.margins[1] - o.x)) : fitCol(p, i, o.style, f)));
}

export function runTableOp(name: string): void {
  if (name === "title" || name === "note") { outsideRow(name); return; }
  if (name === "plot") { plotTable(); return; }
  const op = tableOps[name];
  if (op) tableEdit((p, c) => (c ? op(p, c) : p));
}

