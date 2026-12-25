import { cropping } from "../features/crop.ts";
import { pdfDoubleClick } from "../features/pdf.ts";
import { openSpace } from "../features/space.ts";
import { selectPlainLine } from "../editor/line.ts";
import { blockProps } from "../../core/blocks/blocks.ts";
import { editTree, treeDoubleClick, treeEditing, treePointerDown } from "../features/treeEdit.ts";
import { selectionImageItems } from "../features/export.ts";
import { reorder, setProps, ungroupObjects } from "../../core/model/index.ts";
import { insertToc } from "../features/toc.ts";
import { closeHelp, hoverHint, toggleHelp } from "../features/help.ts";
import { fieldMenuItems } from "../features/fields.ts";
import { anchorMenuItems } from "../features/embed.ts";
import { portUnder, renameBlockInline, renamePortInline } from "../features/blockInline.ts";
import { autoPorts, hasManualPorts, straightenByBlock, straightenByPorts, straightenWires } from "../features/align.ts";
import { signalTable } from "../features/signals.ts";
import { copyStyle, defaultAction, hasCopiedStyle, hasDefault, pasteStyleToSelection } from "../features/defaults.ts";
import { defaultKey } from "../../core/model/defaults.ts";
import { bitSel, bitfieldEdit, bitfieldKey, editBitfieldInline, mergeBitfieldEdge, renameBitfieldAt } from "../features/bitfield.ts";
import { presetByKey } from "../canvas/shapeTools.ts";
import { connectorProps } from "../../core/connectors/connectors.ts";
import { layoutTable, mergeAt, tableProps } from "../../core/tables/tables.ts";
import { componentKeyOf } from "../../core/library/library.ts";
import { openCreateComponent } from "../panels/components.ts";
import { closePopover, openPageSetup } from "../dialogs/pageSetup.ts";
import { evenCols } from "../../core/tables/grid.ts";
import { arrangeDiagram, canArrange, selectSimilar } from "../features/arrange.ts";
import { closeDock } from "../features/dock.ts";
import { closeMenu, showMenu, type MenuItem } from "../dialogs/menu.ts";
import { $, edit, flash, fonts, props, sel, sync, workspace, ws, pointer } from "./context.ts";
import { armCutFallback, armPasteFallback, copySelection, hasClip, pasteFrom } from "../features/clipboard.ts";
import { createComponent, dissociate } from "../features/componentOps.ts";
import { openBlockMenu, openQuickAdd, toggleShapeTool } from "../features/menus.ts";
import { flipSelection, turnSelection, orientSelection } from "../features/analog.ts";
import { cycle, deleteSelection, duplicateSelection, editSelection, editableText, groupSelection, nudge, redo, selectAll, toggleLock, undo } from "../features/objects.ts";
import { goRelative, setupCtx } from "../features/pages.ts";
import { allBooktabs, copyForSpreadsheet, fitColumns, gridTables, groupUnderTitle, openTables, outsideRow, runTableOp, tableEdit } from "../features/tables.ts";
import { openSlash } from "../features/plume.ts";
import { closeEditor, editor, openCellEditor, openEditor } from "../features/text.ts";
import { editMath, mathDoubleClick, mathEditing, mathPointerDown } from "../features/mathEdit.ts";
import { embedAt } from "../../core/text/textobject.ts";
import { flowPartAt } from "../../core/docs/docfields.ts";
import { timingKey } from "../features/timing.ts";
import { commitPending } from "../features/pending.ts";
import { leaveTask } from "../features/leave.ts";
import { growToward } from "../features/grow.ts";
import type { Dir } from "../../core/connectors/grow.ts";

/** Webview de VS Code (et non banc d'essai) : les raccourcis Annuler / Rétablir passent par l'hôte. */
const IN_VSCODE = location.protocol === "vscode-webview:";
import { fit, setZoom, stepZoom, zoom } from "../features/zoom.ts";

/** Entrées : double-clic, molette, position du curseur, menu contextuel, pointeur, clavier. */



/* Coordonnées du curseur en mm, dans le repère de la page survolée. */

/* ---------- Menu contextuel des objets ---------- */


/* ---------- Pointeur : vue, sélection et gestes ---------- */

export let space = false;
/** Cible dans une zone de saisie (éditeur de code, champ posé sur le dessin) ? */
const inField = (t: EventTarget | null) => t instanceof Element && !!t.closest("textarea, input, select, .code-edit, .bf-inline");
export let pan: { x: number; y: number; l: number; t: number } | null = null;

/* ---------- Clavier global (hors édition de texte et hors champs de saisie) ---------- */

let lastEdge = { id: "", t: 0 };

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  ws.addEventListener("dblclick", e => {
    if (inField(e.target)) return; // double-clic dans le code : choisir un mot, pas rouvrir l'éditeur
    if (cropping() || mathDoubleClick() || treeDoubleClick()) return;
    // La capture du pointeur (geste de sélection) fait viser #ws : on retrouve l'objet sous le curseur.
    const seen = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element), at0 = workspace.pageAt(e.clientX, e.clientY);
    const inText = at0 && sync.doc ? embedAt(sync.doc, seen.closest?.("svg.page g.obj")?.getAttribute("data-id") ?? null, at0.x, at0.y) : null;
    const under: Element = (inText && workspace.objectEl(inText)) || seen;
    if (pdfDoubleClick(under, e.clientX, e.clientY)) return;
    // Champs de bits : double-clic sur une frontière = fusion des deux cases ; sur une case = la renommer sur place.
    const bfe = under.closest?.("[data-handle^='bfe:']")?.getAttribute("data-handle");
    if (bfe && sel.ids.length === 1 && sync.editable) { mergeBitfieldEdge(sel.ids[0]!, Number(bfe.slice(4))); return; }
    // Bloc : double-clic sur un port ou son nom = le renommer sur place ; ailleurs sur le bloc = son titre.
    if (sync.editable && sync.doc) {
      const hit = workspace.pageAt(e.clientX, e.clientY);
      const page = hit ? sync.doc.pages.find(p => p.id === hit.pageId) : undefined;
      if (hit && page) for (let i = page.order.length - 1; i >= 0; i--) {
        const o = sync.doc.objects[page.order[i]!];
        if (!o || o.hidden || o.type !== "block" || o.locked) continue;
        const port = portUnder(o, hit.x, hit.y);
        if (port) { renamePortInline(o.id, port); return; }
      }
    }
    const bfg = under.closest?.("svg.page g.obj.bitfield");
    if (bfg && sync.editable) {
      const id = bfg.getAttribute("data-id")!, o = sync.doc!.objects[id]!, pt = workspace.toPage(o.page, e.clientX, e.clientY);
      if (renameBitfieldAt(id, pt.x, pt.y)) return;
    }
    const tree = under.closest?.("svg.page g.obj.filetree");
    if (tree && sync.editable) {
      editTree(tree.getAttribute("data-id")!, { x: e.clientX, y: e.clientY });
      return;
    }
    // Double-clic sur un coude d'une flèche sélectionnée : il disparaît.
    const wp = under.closest?.("[data-handle^='wp:']")?.getAttribute("data-handle");
    if (wp && sel.ids.length === 1 && sync.editable) {
      const i = Number(wp.slice(3)), id = sel.ids[0]!;
      edit(d => { const o = d.objects[id]; if (!o) return; const w = [...(connectorProps(o).waypoints ?? [])]; w.splice(i, 1); setProps(d, [id], w.length ? { waypoints: w } : { waypoints: undefined, points: [] }); });
      return;
    }
    const g = under.closest?.("svg.page g.obj.text, svg.page g.obj.shape, svg.page g.obj.block, svg.page g.obj.connector, svg.page g.obj.state, svg.page g.obj.table, svg.page g.obj.code, svg.page g.obj.math, svg.page g.obj.caption, svg.page g.obj.timing, svg.page g.obj.bitfield, svg.page g.obj.asmpipe, svg.page g.obj.filetree, svg.page g.obj.plot, svg.page g.obj.image");
    const id = g?.getAttribute("data-id");
    if (!id && sync.editable && fonts) {
      // Suite d'un texte de cours : on modifie le texte d'origine, calé sur la page où l'on a cliqué.
      const at = workspace.pageAt(e.clientX, e.clientY), part = at ? flowPartAt(sync.doc!, at.pageId, at.x, at.y, fonts) : null;
      if (part) { sel.select([part.src.id]); openEditor(part.src.id, false, { pageId: at!.pageId, clientX: e.clientX, clientY: e.clientY }); }
      return;
    }
    if (!id || !sync.editable) return;
    if (g!.classList.contains("math")) { sel.select([id]); editMath(id, { x: e.clientX, y: e.clientY }); return; }
    if (g!.classList.contains("code") || g!.classList.contains("caption") || g!.classList.contains("timing") || g!.classList.contains("bitfield") || g!.classList.contains("asmpipe") || g!.classList.contains("filetree") || g!.classList.contains("plot") || g!.classList.contains("image")) { sel.select([id]); editSelection(); return; }
    if (g!.classList.contains("table")) {
      // Double-clic : édition de la cellule visée.
      const t = sync.doc!.objects[id]!, pt = workspace.toPage(t.page, e.clientX, e.clientY);
      const cell = fonts ? layoutTable(t, fonts).cells.find(b => pt.x - t.x >= b.x && pt.x - t.x <= b.x + b.w && pt.y - t.y >= b.y && pt.y - t.y <= b.y + b.h) : undefined;
      if (sel.ids[0] !== id) sel.select([id]);
      openCellEditor(id, cell?.r ?? 0, cell?.c ?? 0);
      return;
    }
    if (g!.classList.contains("block")) { sel.select([id]); renameBlockInline(id); } // bloc : son titre, sur place
    else if (g!.classList.contains("connector") || g!.classList.contains("state")) { sel.select([id]); editSelection(); } // fil : étiquette ; état : nom — sur place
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
    // Aide d'une ligne (barre d'état) selon l'objet survolé.
    const og = (e.target as Element).closest?.("svg.page g.obj")?.getAttribute("data-id");
    hoverHint(og ? sync.doc?.objects[og]?.type ?? "" : "");
    pointer.inside = !!hit;
    if (hit) { pointer.pageId = hit.pageId; pointer.x = hit.x; pointer.y = hit.y; }
    if (!hit) { cur.textContent = ""; return; }
    const idx = (sync.doc?.pages.findIndex(p => p.id === hit.pageId) ?? -1) + 1;
    cur.textContent = `p. ${idx} · x ${hit.x.toFixed(1)} · y ${hit.y.toFixed(1)} mm`;
  });
  ws.addEventListener("contextmenu", e => {
    if (editor || inField(e.target)) return; // menu natif (copier, coller) dans une zone de saisie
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
        { label: "Coller ici", hint: "Ctrl+V", disabled: !hasClip() || !sync.editable, run: () => pasteFrom(null, hit) },
        { label: "Insérer un champ", run: () => {}, items: fieldMenuItems(hit) },
        { label: "Insérer un sommaire", disabled: !sync.editable, run: () => insertToc(hit) },
        { label: "Tout sélectionner", hint: "Ctrl+A", run: () => { const p = doc.pages.find(x => x.id === hit.pageId); if (p) sel.select([...p.order], p.id); } },
        ...(canArrange() ? [{ label: "Ranger le schéma de la page", hint: "de gauche à droite", run: arrangeDiagram }] : []),
        "-",
        { label: "Mise en page…", disabled: !sync.editable, run: () => openPageSetup($("#pagefmt"), hit.pageId, setupCtx) }
      ]);
      return;
    }
    const objs = sel.selectedObjects(), ro = !sync.editable;
    const locked = objs.every(o => o.locked), grouped = objs.some(o => o.group);
    const items: (MenuItem | "-")[] = [];
    const anchorEl = $("#tool-block");
    const blocks = objs.filter(o => o.type === "block"), wires = objs.filter(o => o.type === "connector");
    const one = objs.length === 1 ? objs[0]! : null;
    const tbl = one?.type === "table" ? one : null;
    // 0. La sélection en image : copier ou exporter.
    items.push(...selectionImageItems(), "-");
    // 1. Actions propres à ce qui est sélectionné (en tête, sans sous-menu).
    const et = editableText();
    if (et) items.push({ label: et.type === "text" ? "Modifier le texte" : "Modifier l'étiquette", hint: "Entrée", disabled: ro || locked, run: editSelection });
    else if (one?.type === "block") items.push({ label: "Renommer", hint: "double-clic", disabled: ro, run: () => renameBlockInline(one.id) });
    else if (tbl) items.push({ label: "Modifier la cellule", hint: "Entrée", disabled: ro, run: editSelection });
    if (one?.type === "text") items.push({ label: "Insérer un champ", run: () => {}, items: fieldMenuItems() });
    if (blocks.length) items.push({ label: blocks.length > 1 ? `Créer les tableaux des signaux (${blocks.length} blocs)` : "Créer le tableau des signaux", disabled: ro, run: signalTable });
    if (blocks.length) items.push({ label: "Redresser les fils", hint: "ports", disabled: ro, run: straightenByPorts });
    if (canArrange()) items.push({ label: objs.filter(o => o.type !== "connector").length > 1 ? "Ranger ces objets" : "Ranger le schéma", hint: "de gauche à droite", run: arrangeDiagram });
    if (wires.length) items.push({ label: wires.length > 1 ? "Redresser ces fils" : "Redresser ce fil", disabled: ro, run: straightenWires });
    if (items.length) items.push("-");
    // 2. Presse-papiers.
    items.push(
      { label: "Couper", hint: "Ctrl+X", disabled: ro, run: () => copySelection(true, null) },
      { label: "Copier", hint: "Ctrl+C", run: () => copySelection(false, null) },
      { label: "Coller ici", hint: "Ctrl+V", disabled: ro || !hasClip(), run: () => pasteFrom(null) },
      { label: "Dupliquer", hint: "Ctrl+D", disabled: ro, run: duplicateSelection },
      ...(one ? [{ label: "Sélectionner le même genre", hint: "Ctrl+Maj+A", run: selectSimilar }] : []),
      "-"
    );
    if (objs.length && blocks.length === objs.length) items.push(
      { label: "Retourner (entrée ↔ sortie)", hint: "X", disabled: ro, run: () => { flipSelection(); } },
      { label: "Pivoter d'un quart de tour", hint: "R", disabled: ro, run: () => { turnSelection(); } },
      ...(blocks.some(o => blockProps(o).symbol) ? [{ label: "Orienter selon les fils", disabled: ro, run: orientSelection }] : []),
      "-"
    );
    items.push(...anchorMenuItems(ro));
    // 3. Sous-menus : tableau, fils, style, disposition, composant.
    if (tbl) {
      const c = sel.cell?.id === tbl.id ? sel.cell : null;
      const range = !!c && (c.r1 !== c.r2 || c.c1 !== c.c2);
      const merged = !!c && !!mergeAt(tableProps(tbl), c.r1, c.c1);
      const dis = ro || !c;
      items.push({ label: "Tableau", run: () => {}, items: [
        { label: "Ligne au-dessus", disabled: dis, run: () => runTableOp("rowAbove") },
        { label: "Ligne au-dessous", disabled: dis, run: () => runTableOp("rowBelow") },
        { label: "Colonne à gauche", disabled: dis, run: () => runTableOp("colLeft") },
        { label: "Colonne à droite", disabled: dis, run: () => runTableOp("colRight") },
        "-",
        { label: "Grouper les colonnes sous un titre", disabled: dis, run: groupUnderTitle },
        { label: tableProps(tbl).titleRows ? "Ôter le titre" : "Titre au-dessus", disabled: ro, run: () => outsideRow("title") },
        { label: tableProps(tbl).noteRows ? "Ôter la note" : "Note ou source en dessous", disabled: ro, run: () => outsideRow("note") },
        "-",
        { label: "Fusionner les cellules", disabled: dis || !range, run: () => runTableOp("merge") },
        { label: "Scinder la cellule", disabled: dis || !merged, run: () => runTableOp("split") },
        "-",
        { label: "Trier par cette colonne, croissant", hint: "A → Z", disabled: dis, run: () => runTableOp("sortUp") },
        { label: "Trier par cette colonne, décroissant", hint: "Z → A", disabled: dis, run: () => runTableOp("sortDown") },
        { label: "Colonnes à la mesure du contenu", hint: "double-clic sur un bord", disabled: ro, run: () => fitColumns() },
        { label: "Colonnes de même largeur", disabled: ro, run: () => tableEdit(p => evenCols(p)) },
        { label: "Créer un graphique", hint: range ? "cases choisies" : "", disabled: ro, run: () => runTableOp("plot") },
        { label: "Copier pour un tableur", run: copyForSpreadsheet },
        { label: "Tous les tableaux à filets", hint: "tout le document", disabled: ro || !gridTables().length, run: allBooktabs },
        "-",
        { label: "Supprimer la ligne", disabled: dis, danger: true, run: () => runTableOp("delRow") },
        { label: "Supprimer la colonne", disabled: dis, danger: true, run: () => runTableOp("delCol") }
      ] });
    }
    if (one?.type === "bitfield") {
      const b = bitSel();
      items.push({ label: "Barre de bits", run: () => {}, items: [
        { label: "Renommer la case", hint: "double-clic", disabled: ro || !b, run: () => b && editBitfieldInline(one.id, b.a, b.b) },
        { label: "Couper la case en deux", hint: "Alt+clic", disabled: ro || !b, run: () => bitfieldEdit({ op: "split" }) },
        { label: "Fusionner avec la case de gauche", disabled: ro || !b, run: () => bitfieldEdit({ op: "merge", dir: 1 }) },
        { label: "Fusionner avec la case de droite", disabled: ro || !b, run: () => bitfieldEdit({ op: "merge", dir: -1 }) },
        { label: "Réserver", hint: "Suppr", disabled: ro || !b, run: () => bitfieldEdit({ op: "clear" }) }
      ] });
    }
    if (blocks.length) items.push({ label: "Fils et ports", run: () => {}, items: [
      { label: "Aligner les ports sur les fils", disabled: ro, run: straightenByPorts },
      { label: "Déplacer le bloc pour redresser", disabled: ro || blocks.length !== 1, run: straightenByBlock },
      { label: "Répartir les ports automatiquement", disabled: ro || !hasManualPorts(blocks), run: autoPorts }
    ] });
    if (one && defaultKey(one) || hasCopiedStyle()) items.push({ label: "Style", run: () => {}, items: [
      { label: "Copier le style", hint: "Ctrl+Alt+C", disabled: !(one && defaultKey(one)), run: copyStyle },
      { label: "Coller le style", hint: "Ctrl+Alt+V", disabled: ro || !hasCopiedStyle(), run: pasteStyleToSelection },
      "-",
      { label: "Définir comme style par défaut", disabled: ro || !(one && defaultKey(one)), run: () => defaultAction("save") },
      { label: "Oublier le style par défaut", disabled: ro || !(one && hasDefault(one)), run: () => defaultAction("clear") }
    ] });
    items.push({ label: "Disposition", run: () => {}, items: [
      { label: "Premier plan", hint: "Ctrl+Maj+]", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "front")) },
      { label: "Avancer", hint: "Ctrl+]", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "forward")) },
      { label: "Reculer", hint: "Ctrl+[", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "backward")) },
      { label: "Arrière-plan", hint: "Ctrl+Maj+[", disabled: ro, run: () => edit(d => reorder(d, sel.ids, "back")) },
      "-",
      { label: "Grouper", hint: "Ctrl+G", disabled: ro || objs.length < 2, run: groupSelection },
      { label: "Dégrouper", hint: "Ctrl+Maj+G", disabled: ro || !grouped, run: () => edit(d => ungroupObjects(d, sel.ids)) },
      { label: locked ? "Déverrouiller" : "Verrouiller", hint: "Ctrl+L", disabled: ro, run: toggleLock },
      { label: "Masquer", hint: "liste des objets pour le revoir", disabled: ro, run: () => { const ids = [...sel.ids]; sel.clear(); edit(d => { for (const i of ids) d.objects[i]!.hidden = true; }); flash("Masqué : l'onglet « Objets », à gauche, le remontre."); } }
    ] });
    items.push({ label: "Composant", run: () => {}, items: [
      { label: "Créer un composant…", disabled: ro, run: () => openCreateComponent(anchorEl, doc, objs.length, createComponent) },
      { label: "Dissocier le composant", disabled: ro || !(one && componentKeyOf(one)), run: dissociate }
    ] });
    items.push("-", { label: "Supprimer", hint: "Suppr", danger: true, disabled: ro, run: deleteSelection });
    showMenu(e.clientX, e.clientY, items);
  });
  ws.addEventListener("pointerdown", e => {
    // Dans une zone de saisie posée sur la page (code, nom…) : le clic lui appartient (placer le curseur, choisir
    // du texte). Sans ce garde-fou, l'espace de travail prenait le focus et refermait l'éditeur de code.
    if (inField(e.target)) return;
    if (mathPointerDown(e) || treePointerDown(e)) return;
    if (editor && !editor.contains(e.target)) closeEditor(true);
    if (editor) return;
    // Second clic sur un bord de colonne : à la mesure de son contenu. (Pas de « dblclick » : le premier clic redessine la poignée.)
    const edge = (e.target as Element).closest?.("[data-handle^='col:']")?.getAttribute("data-handle") ?? "";
    const again = edge !== "" && edge === lastEdge.id && e.timeStamp - lastEdge.t < 400;
    lastEdge = { id: again ? "" : edge, t: e.timeStamp };
    if (again && e.button === 0) { fitColumns(Number(edge.slice(4)) - 1); return; }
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
    if (!mathEditing() && !treeEditing() && !cropping()) sel.move(e); // en saisie dans une formule ou une arborescence : pas d'accroches de fils sous le pointeur
  });
  ws.addEventListener("pointerup", e => {
    if (pan) { pan = null; return; }
    sel.up(e);
  });
  ws.addEventListener("pointercancel", () => { pan = null; sel.cancel(); });
  ws.addEventListener("pointerleave", () => { pointer.inside = false; });
  addEventListener("keydown", e => {
    const t = e.target instanceof Element ? e.target : null;
    if (editor || t?.matches("input,select,textarea,[contenteditable]")) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const hasSel = sel.ids.length > 0, ed = sync.editable;
    let handled = true;
    if (e.key === " ") { space = true; ws.classList.add("pan"); }
    else if (sel.cell && ed && !mod && !e.altKey && e.key.length === 1) { // comme dans un tableur : la frappe remplace la case
      const c = sel.cell;
      openCellEditor(c.id, c.r1, c.c1, true, e.key);
    }
    else if (sel.tcell && ed && !mod && timingKey(e)) { /* touche du chronogramme */ }
    else if (bitSel() && ed && !mod && bitfieldKey(e)) { /* touche des champs de bits */ }
    else if (e.key === "?" && !mod) toggleHelp();
    else if (e.key === "/" && !mod && !e.altKey && ed) openSlash();
    else if (e.key === "Escape") handled = closeHelp() || closeMenu() || closePopover() || closeDock() || sel.cancel()
      || (sel.cell ? (sel.cell = null, sel.draw(), props.render(), true) : false) // quitter les cellules avant de désélectionner
      || (sel.tcell ? (sel.tcell = null, sel.draw(), props.render(true), true) : false)
      || (sel.bsel ? (sel.bsel = null, sel.draw(), props.render(true), true) : false)
      || (sel.tool !== "select" ? (sel.setTool("select"), true) : false) || (hasSel ? (sel.clear(), true) : false);
    else if (mod && (k === "b" || k === "i") && sel.cell && ed) runTableOp(k === "b" ? "bold" : "italic"); // cases choisies
    // Dans VS Code, Ctrl+Z / Ctrl+Y arrivent par l'hôte (message « undo » / « redo ») : les traiter aussi ici
    // annulerait deux fois. Hors de VS Code (banc d'essai), on les traite directement.
    else if (mod && e.altKey && k === "c") copyStyle();
    else if (mod && e.altKey && k === "v" && ed) pasteStyleToSelection();
    else if (mod && k === "z" && !e.shiftKey) { if (!IN_VSCODE) undo(); }
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { if (!IN_VSCODE) redo(); }
    else if (mod && k === "a" && e.shiftKey && hasSel) selectSimilar();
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
    else if (mod && e.key === "Enter" && ed) openSpace(e.shiftKey ? -1 : 1, e.repeat);
    else if (e.key === "Enter" && hasSel) editSelection();
    else if (e.key === "Tab" && sel.cell) sel.moveCell(0, e.shiftKey ? -1 : 1, false);
    else if (e.key === "Tab") cycle(e.shiftKey ? -1 : 1);
    else if (e.key.startsWith("Arrow") && sel.cell && !mod) sel.moveCell(e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0, e.shiftKey);
    else if (e.key.startsWith("Arrow") && hasSel && ed && !mod) nudge(e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0, e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, e);
    else if (e.key === "PageDown") goRelative(1);
    else if (e.key === "PageUp") goRelative(-1);
    else if (mod && e.key === "Home") { const p = sync.doc?.pages[0]; if (p) workspace.scrollToPage(p.id); }
    else if (mod && e.key === "End") { const d = sync.doc; const p = d?.pages[d.pages.length - 1]; if (p) workspace.scrollToPage(p.id); }
    else if (!mod && !e.altKey && k === "t" && ed) sel.setTool(sel.tool === "text" ? "select" : "text");
    else if (!mod && !e.altKey && k === "v") sel.setTool("select");
    else if (!mod && !e.altKey && k === "a" && ed) openQuickAdd();
    else if (!mod && !e.altKey && k === "r" && ed && turnSelection()) { /* composant analogique tourné */ }
    else if (!mod && !e.altKey && k === "x" && ed && flipSelection()) { /* bornes inversées */ }
    else if (!mod && !e.altKey && presetByKey(k) && ed) toggleShapeTool(presetByKey(k)!.id);
    else if (!mod && !e.altKey && k === "b" && ed) openBlockMenu();
    else if (!mod && !e.altKey && k === "c" && ed) sel.setTool(sel.tool === "connector" ? "select" : "connector");
    else if (!mod && !e.altKey && k === "s" && ed) sel.setTool(sel.tool === "state" ? "select" : "state");
    else if (!mod && !e.altKey && k === "g" && ed) openTables();
    else if (!mod && !e.altKey && k === "k" && ed) sel.setTool(sel.tool === "code" ? "select" : "code");
    else if (!mod && !e.altKey && k === "w" && ed) sel.setTool(sel.tool === "timing" ? "select" : "timing");
    else if (!mod && !e.altKey && k === "f" && ed) sel.setTool(sel.tool === "bitfield" ? "select" : "bitfield");
    else if (!mod && !e.altKey && k === "m" && ed) sel.setTool(sel.tool === "math" ? "select" : "math");
    else handled = false;
    if (handled) e.preventDefault();
  });
  // Ctrl+→ ← ↓ (sdk/arrows.ts) : un objet est choisi, la flèche pose le suivant.
  addEventListener("fabric:toward", e => { if (growToward((e as CustomEvent<Dir>).detail)) e.preventDefault(); });
  addEventListener("fabric:leave", e => { leaveTask(); e.preventDefault(); }); // Ctrl+↑ (sdk/arrows.ts)
  // VS Code enregistre lui-même : ce qui est en cours de saisie part avant. (Fabric : desktop/boot.ts.)
  addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "l" || !(e.target instanceof HTMLTextAreaElement)) return;
    e.preventDefault();
    e.stopPropagation();
    selectPlainLine(e.target);
  }, true);
  addEventListener("keydown", e => { if (IN_VSCODE && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") commitPending(); }, true);
  addEventListener("keyup", e => { if (e.key === " ") { space = false; ws.classList.remove("pan"); } if (e.key === "Alt") document.body.classList.remove("alt-held"); });
  // Alt maintenu : curseurs dédiés (ciseaux sur une barre de bits, déplacement sur un port).
  addEventListener("keydown", e => { if (e.key === "Alt") document.body.classList.add("alt-held"); });
  addEventListener("blur", () => document.body.classList.remove("alt-held"));
  // Maj+F10 / touche Menu : menu du clic droit sur la sélection (accessibilité au clavier).
  addEventListener("keydown", e => {
    if (!((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") || !sel.ids.length) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("input,textarea,select,[contenteditable]")) return;
    const o = sync.doc?.objects[sel.ids[0]!];
    if (!o) return;
    const c = workspace.toClient(o.page, o.x + o.w / 2, o.y + o.h / 2);
    const g = document.querySelector(`svg.page g.obj[data-id="${o.id}"]`) ?? ws;
    g.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: c.x, clientY: c.y }));
    e.preventDefault();
  });
}
