import { reorder, setProps, ungroupObjects } from "../../core/model/index.ts";
import { presetByKey } from "../canvas/shapeTools.ts";
import { connectorProps } from "../../core/connectors/connectors.ts";
import { layoutTable, mergeAt, tableProps } from "../../core/tables/tables.ts";
import { componentKeyOf } from "../../core/library/library.ts";
import { openCreateComponent } from "../panels/components.ts";
import { closePopover, openPageSetup } from "../dialogs/pageSetup.ts";
import { closeMenu, showMenu, type MenuItem } from "../dialogs/menu.ts";
import { $, edit, flash, fonts, props, sel, sync, workspace, ws } from "./context.ts";
import { armCutFallback, armPasteFallback, copySelection, hasClip, pasteFrom } from "../features/clipboard.ts";
import { createComponent, dissociate } from "../features/componentOps.ts";
import { openBlockMenu, toggleShapeTool } from "../features/menus.ts";
import { cycle, deleteSelection, duplicateSelection, editSelection, editableText, groupSelection, nudge, redo, selectAll, toggleLock, undo } from "../features/objects.ts";
import { goRelative, setupCtx } from "../features/pages.ts";
import { openTables, runTableOp } from "../features/tables.ts";
import { closeEditor, editor, openCellEditor, openEditor } from "../features/text.ts";
import { timingKey } from "../features/timing.ts";
import { fit, setZoom, stepZoom, zoom } from "../features/zoom.ts";

/** Entrées : double-clic, molette, position du curseur, menu contextuel, pointeur, clavier. */



/* Coordonnées du curseur en mm, dans le repère de la page survolée. */

/* ---------- Menu contextuel des objets ---------- */


/* ---------- Pointeur : vue, sélection et gestes ---------- */

export let space = false;
export let pan: { x: number; y: number; l: number; t: number } | null = null;

/* ---------- Clavier global (hors édition de texte et hors champs de saisie) ---------- */

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  ws.addEventListener("dblclick", e => {
    // La capture du pointeur (geste de sélection) fait viser #ws : on retrouve l'objet sous le curseur.
    const under = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element);
    // Double-clic sur un coude d'une flèche sélectionnée : il disparaît.
    const wp = under.closest?.("[data-handle^='wp:']")?.getAttribute("data-handle");
    if (wp && sel.ids.length === 1 && sync.editable) {
      const i = Number(wp.slice(3)), id = sel.ids[0]!;
      edit(d => { const o = d.objects[id]; if (!o) return; const w = [...(connectorProps(o).waypoints ?? [])]; w.splice(i, 1); setProps(d, [id], { waypoints: w.length ? w : undefined }); });
      return;
    }
    const g = under.closest?.("svg.page g.obj.text, svg.page g.obj.shape, svg.page g.obj.block, svg.page g.obj.connector, svg.page g.obj.state, svg.page g.obj.table, svg.page g.obj.code, svg.page g.obj.math, svg.page g.obj.caption, svg.page g.obj.timing");
    const id = g?.getAttribute("data-id");
    if (!id || !sync.editable) return;
    if (g!.classList.contains("code") || g!.classList.contains("math") || g!.classList.contains("caption") || g!.classList.contains("timing")) { sel.select([id]); editSelection(); return; }
    if (g!.classList.contains("table")) {
      // Double-clic : édition de la cellule visée.
      const t = sync.doc!.objects[id]!, pt = workspace.toPage(t.page, e.clientX, e.clientY);
      const cell = fonts ? layoutTable(t, fonts).cells.find(b => pt.x - t.x >= b.x && pt.x - t.x <= b.x + b.w && pt.y - t.y >= b.y && pt.y - t.y <= b.y + b.h) : undefined;
      if (sel.ids[0] !== id) sel.select([id]);
      openCellEditor(id, cell?.r ?? 0, cell?.c ?? 0);
      return;
    }
    if (g!.classList.contains("block")) { sel.select([id]); props.focusTitle(); } // bloc : son titre, dans le panneau
    else if (g!.classList.contains("connector") || g!.classList.contains("state")) { sel.select([id]); props.focusTitle(); } // fil : étiquette ; état : nom
    else openEditor(id);
  });
  ws.addEventListener("wheel", e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = ws.getBoundingClientRect();
    setZoom(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  ws.addEventListener("pointermove", e => {
    const hit = workspace.pageAt(e.clientX, e.clientY);
    const cur = $("#st-cursor");
    if (!hit) { cur.textContent = ""; return; }
    const idx = (sync.doc?.pages.findIndex(p => p.id === hit.pageId) ?? -1) + 1;
    cur.textContent = `p. ${idx} · x ${hit.x.toFixed(1)} · y ${hit.y.toFixed(1)} mm`;
  });
  ws.addEventListener("contextmenu", e => {
    if (editor) return;
    e.preventDefault();
    const doc = sync.doc;
    if (!doc) return;
    const id = (e.target as Element).closest?.("svg.page g.obj")?.getAttribute("data-id");
    if (id && !sel.ids.includes(id)) sel.select([id]);
    if (!id) {
      const hit = workspace.pageAt(e.clientX, e.clientY);
      if (!hit) return;
      sel.clear();
      showMenu(e.clientX, e.clientY, [
        { label: "Coller", hint: "Ctrl+V", disabled: !hasClip() || !sync.editable, run: () => pasteFrom(null) },
        { label: "Tout sélectionner", hint: "Ctrl+A", run: () => { const p = doc.pages.find(x => x.id === hit.pageId); if (p) sel.select([...p.order], p.id); } },
        "-",
        { label: "Mise en page…", disabled: !sync.editable, run: () => openPageSetup($("#pagefmt"), hit.pageId, setupCtx) }
      ]);
      return;
    }
    const objs = sel.selectedObjects(), ro = !sync.editable;
    const locked = objs.every(o => o.locked), grouped = objs.some(o => o.group);
    const items: (MenuItem | "-")[] = [];
    const anchorEl = $("#tool-block");
    items.push({ label: "Créer un composant…", disabled: ro, run: () => openCreateComponent(anchorEl, doc, objs.length, createComponent) });
    if (objs.length === 1 && componentKeyOf(objs[0]!)) items.push({ label: "Dissocier le composant", disabled: ro, run: dissociate });
    items.push("-");
    const tbl = objs.length === 1 && objs[0]!.type === "table" ? objs[0]! : null;
    if (tbl) {
      const c = sel.cell?.id === tbl.id ? sel.cell : null;
      const range = !!c && (c.r1 !== c.r2 || c.c1 !== c.c2);
      const merged = !!c && !!mergeAt(tableProps(tbl), c.r1, c.c1);
      const dis = ro || !c;
      items.push(
        { label: "Modifier la cellule", hint: "Entrée", disabled: ro, run: editSelection },
        "-",
        { label: "Insérer une ligne au-dessus", disabled: dis, run: () => runTableOp("rowAbove") },
        { label: "Insérer une ligne au-dessous", disabled: dis, run: () => runTableOp("rowBelow") },
        { label: "Insérer une colonne à gauche", disabled: dis, run: () => runTableOp("colLeft") },
        { label: "Insérer une colonne à droite", disabled: dis, run: () => runTableOp("colRight") },
        { label: "Supprimer la ligne", disabled: dis, danger: true, run: () => runTableOp("delRow") },
        { label: "Supprimer la colonne", disabled: dis, danger: true, run: () => runTableOp("delCol") },
        "-",
        { label: "Fusionner les cellules", disabled: dis || !range, run: () => runTableOp("merge") },
        { label: "Scinder la cellule", disabled: dis || !merged, run: () => runTableOp("split") },
        "-"
      );
    }
    const et = editableText();
    if (et) items.push({ label: et.type === "text" ? "Modifier le texte" : "Modifier l'étiquette", hint: "Entrée", disabled: ro || locked, run: editSelection }, "-");
    else if (objs.length === 1 && objs[0]!.type === "block") items.push({ label: "Modifier le bloc", hint: "Entrée", disabled: ro, run: editSelection }, "-");
    items.push(
      { label: "Couper", hint: "Ctrl+X", disabled: ro, run: () => copySelection(true, null) },
      { label: "Copier", hint: "Ctrl+C", run: () => copySelection(false, null) },
      { label: "Coller", hint: "Ctrl+V", disabled: ro || !hasClip(), run: () => pasteFrom(null) },
      { label: "Dupliquer", hint: "Ctrl+D", disabled: ro, run: duplicateSelection },
      "-",
      { label: "Grouper", hint: "Ctrl+G", disabled: ro || objs.length < 2, run: groupSelection },
      { label: "Dégrouper", hint: "Ctrl+Maj+G", disabled: ro || !grouped, run: () => edit(d => ungroupObjects(d, sel.ids)) },
      { label: locked ? "Déverrouiller" : "Verrouiller", hint: "Ctrl+L", disabled: ro, run: toggleLock },
      "-",
      { label: "Premier plan", hint: "Ctrl+Maj+]", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "front")) },
      { label: "Avancer", hint: "Ctrl+]", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "forward")) },
      { label: "Reculer", hint: "Ctrl+[", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "backward")) },
      { label: "Arrière-plan", hint: "Ctrl+Maj+[", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "back")) },
      "-",
      { label: "Supprimer", hint: "Suppr", danger: true, disabled: ro, run: deleteSelection }
    );
    showMenu(e.clientX, e.clientY, items);
  });
  ws.addEventListener("pointerdown", e => {
    if (editor && !editor.contains(e.target)) closeEditor(true);
    if (editor) return;
    if (space || e.button === 1) {
      pan = { x: e.clientX, y: e.clientY, l: ws.scrollLeft, t: ws.scrollTop };
      ws.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    ws.focus({ preventScroll: true });
    if (sel.down(e)) {
      ws.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  });
  ws.addEventListener("pointermove", e => {
    if (pan) {
      ws.scrollLeft = pan.l - (e.clientX - pan.x);
      ws.scrollTop = pan.t - (e.clientY - pan.y);
      return;
    }
    sel.move(e);
  });
  ws.addEventListener("pointerup", e => {
    if (pan) { pan = null; return; }
    sel.up(e);
  });
  ws.addEventListener("pointercancel", () => { pan = null; sel.cancel(); });
  addEventListener("keydown", e => {
    const t = e.target instanceof Element ? e.target : null;
    if (editor || t?.matches("input,select,textarea,[contenteditable]")) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const hasSel = sel.ids.length > 0, ed = sync.editable;
    let handled = true;
    if (e.key === " ") { space = true; ws.classList.add("pan"); }
    else if (sel.tcell && ed && !mod && timingKey(e)) { /* touche du chronogramme */ }
    else if (e.key === "Escape") handled = closeMenu() || closePopover() || sel.cancel()
      || (sel.cell ? (sel.cell = null, sel.draw(), props.render(), true) : false) // quitter les cellules avant de désélectionner
      || (sel.tcell ? (sel.tcell = null, sel.draw(), props.render(true), true) : false)
      || (sel.tool !== "select" ? (sel.setTool("select"), true) : false) || (hasSel ? (sel.clear(), true) : false);
    else if (mod && (k === "b" || k === "i") && sel.cell && ed) runTableOp(k === "b" ? "bold" : "italic"); // cases choisies
    else if (mod && k === "z" && !e.shiftKey) undo();
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) redo();
    else if (mod && k === "a") selectAll();
    else if (mod && k === "d" && hasSel && ed) duplicateSelection();
    else if (mod && k === "g" && !e.shiftKey && ed) groupSelection();
    else if (mod && k === "g" && e.shiftKey && hasSel && ed) { edit(d => ungroupObjects(d, sel.ids)); flash("Groupe dissous."); }
    else if (mod && k === "l" && hasSel && ed) toggleLock();
    else if (mod && (e.key === "]" || e.code === "BracketRight") && hasSel && ed) edit(d => reorder(d, sel.ids, e.shiftKey ? "front" : "forward"));
    else if (mod && (e.key === "[" || e.code === "BracketLeft") && hasSel && ed) edit(d => reorder(d, sel.ids, e.shiftKey ? "back" : "backward"));
    else if (mod && k === "c" && hasSel) { copySelection(false, null); handled = false; } // l'événement « copy » suit
    else if (mod && k === "x" && hasSel && ed) { armCutFallback(); handled = false; }
    else if (mod && k === "v" && ed) { armPasteFallback(); handled = false; } // repli si aucun « paste »
    else if (mod && e.key === "0") setZoom(1);
    else if (mod && e.key === "1") fit("page");
    else if (mod && e.key === "2") fit("width");
    else if (mod && (e.key === "=" || e.key === "+")) stepZoom(1);
    else if (mod && e.key === "-") stepZoom(-1);
    else if ((e.key === "Delete" || e.key === "Backspace") && sel.cell && ed) { runTableOp("clear"); flash("Cellules vidées"); }
    else if ((e.key === "Delete" || e.key === "Backspace") && hasSel && ed) deleteSelection();
    else if (e.key === "Enter" && hasSel) editSelection();
    else if (e.key === "Tab" && sel.cell) sel.moveCell(0, e.shiftKey ? -1 : 1, false);
    else if (e.key === "Tab") cycle(e.shiftKey ? -1 : 1);
    else if (e.key.startsWith("Arrow") && sel.cell && !mod) sel.moveCell(e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0, e.shiftKey);
    else if (e.key.startsWith("Arrow") && hasSel && ed) nudge(e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0, e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, e);
    else if (e.key === "PageDown") goRelative(1);
    else if (e.key === "PageUp") goRelative(-1);
    else if (mod && e.key === "Home") { const p = sync.doc?.pages[0]; if (p) workspace.scrollToPage(p.id); }
    else if (mod && e.key === "End") { const d = sync.doc; const p = d?.pages[d.pages.length - 1]; if (p) workspace.scrollToPage(p.id); }
    else if (!mod && !e.altKey && k === "t" && ed) sel.setTool(sel.tool === "text" ? "select" : "text");
    else if (!mod && !e.altKey && k === "v") sel.setTool("select");
    else if (!mod && !e.altKey && presetByKey(k) && ed) toggleShapeTool(presetByKey(k)!.id);
    else if (!mod && !e.altKey && k === "b" && ed) openBlockMenu();
    else if (!mod && !e.altKey && k === "c" && ed) sel.setTool(sel.tool === "connector" ? "select" : "connector");
    else if (!mod && !e.altKey && k === "s" && ed) sel.setTool(sel.tool === "state" ? "select" : "state");
    else if (!mod && !e.altKey && k === "g" && ed) openTables();
    else if (!mod && !e.altKey && k === "k" && ed) sel.setTool(sel.tool === "code" ? "select" : "code");
    else if (!mod && !e.altKey && k === "w" && ed) sel.setTool(sel.tool === "timing" ? "select" : "timing");
    else if (!mod && !e.altKey && k === "m" && ed) sel.setTool(sel.tool === "math" ? "select" : "math");
    else handled = false;
    if (handled) e.preventDefault();
  });
  addEventListener("keyup", e => { if (e.key === " ") { space = false; ws.classList.remove("pan"); } });
}
