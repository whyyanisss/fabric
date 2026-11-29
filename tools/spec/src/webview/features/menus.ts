import { SHAPE_PRESETS } from "../canvas/shapeTools.ts";
import { CATEGORIES } from "../../core/blocks/blocks.ts";
import { BLOCK_PRESETS } from "../../core/blocks/catalog.ts";
import { documentMenuItems, insertMenuItems } from "../panels/docPanel.ts";
import { componentMenuItems } from "../panels/components.ts";
import { openGrid, openPageSetup } from "../dialogs/pageSetup.ts";
import { showMenu, type MenuItem } from "../dialogs/menu.ts";
import { actions } from "../app/actions.ts";
import { $, currentPage, flash, sel, sync, vscode } from "../app/context.ts";
import { openFonts } from "./docFonts.ts";
import { requestImage } from "./images.ts";
import { gridCtx, newMaster, setupCtx } from "./pages.ts";
import { openTables } from "./tables.ts";
import { editor } from "./text.ts";
import { fit, setZoom, zoom } from "./zoom.ts";

/** Menus de la barre d'outils : blocs, formes, Insérer, Document, zoom. */

/** Pastille de la couleur d'une catégorie (icône du menu des blocs). */
export const chip = (color: string) => `<svg viewBox="0 0 18 14" width="18" height="14"><rect x="2" y="2" width="14" height="10" rx="1" fill="${color}"/></svg>`;

/** Catalogue des blocs : recherche (nom, catégorie, mots-clés), puis clic ou glisser sur la page. */
export function openBlockMenu(el: HTMLElement = $("#tool-block")): void {
  const r = el.getBoundingClientRect();
  const item = (p: (typeof BLOCK_PRESETS)[number]): MenuItem => ({
    label: p.label, icon: chip(p.color ?? CATEGORIES[p.props.category].color),
    hint: p.props.glyph ?? CATEGORIES[p.props.category].label,
    keywords: `${p.keywords} ${CATEGORIES[p.props.category].label}`, checked: sel.tool === `block:${p.id}`,
    run: () => { sel.setTool(`block:${p.id}`); flash(`${p.label} : clic sur la page`); }
  });
  // Blocs de base (style Venturi), blocs fonctionnels détaillés, puis composants des bibliothèques et du document.
  const comps = componentMenuItems(sync.doc, sel.tool, (key, def) => { sel.setTool(`comp:${key}`); flash(`${def.name} : clic sur la page`); });
  showMenu(r.left, r.bottom + 2, [
    ...BLOCK_PRESETS.filter(p => p.group === "base").map(item), "-",
    ...BLOCK_PRESETS.filter(p => p.group === "function").map(item),
    ...(comps.length ? ["-" as const, ...comps] : []),
    "-",
    { label: "Importer un module Verilog…", hint: ".v .sv", keywords: "verilog systemverilog module import rtl", run: () => vscode.postMessage({ type: "pickVerilog" }) }
  ], { search: "Rechercher un bloc ou un composant…" });
}

/** Active (ou désactive, si elle l'est déjà) l'outil de création d'une forme. */
export function toggleShapeTool(id: string): void {
  sel.setTool(sel.tool === `shape:${id}` ? "select" : `shape:${id}`);
}

export function openShapeMenu(el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  showMenu(r.left, r.bottom + 2, SHAPE_PRESETS.map(p => ({
    label: p.label, icon: p.icon, hint: p.key?.toUpperCase(), checked: sel.tool === `shape:${p.id}`,
    run: () => toggleShapeTool(p.id)
  })));
}

/* ---------- Fonctions de document (J11) ---------- */

export function openInsertMenu(el: HTMLElement = $("#tool-insert")): void {
  const r = el.getBoundingClientRect();
  showMenu(r.left, r.bottom + 2, insertMenuItems({
    doc: sync.doc, tool: sel.tool, editing: !!editor,
    setTool: (tool, hint) => { sel.setTool(tool); if (tool !== "select") flash(hint); },
    insertField: f => {
      if (!editor) return;
      const v = editor.view;
      v.focus();
      v.dispatch(v.state.tr.insertText(`{{${f}}}`));
    },
    tables: () => openTables(el),
    image: () => requestImage(null),
    timing: () => { sel.setTool(sel.tool === "timing" ? "select" : "timing"); if (sel.tool === "timing") flash("Chronogramme : clic sur la page"); }
  }));
}

export function openDocumentMenu(el: HTMLElement = $("#docbtn")): void {
  const r = el.getBoundingClientRect();
  showMenu(r.left, r.bottom + 2, documentMenuItems({
    doc: sync.doc, editable: sync.editable,
    fonts: () => openFonts(),
    pageSetup: () => { const p = currentPage(); if (p) openPageSetup($("#pagefmt"), p.id, setupCtx); },
    grid: () => openGrid($("#gridbtn"), gridCtx),
    newMaster: () => newMaster(currentPage()?.id ?? sync.doc?.pages[0]?.id ?? ""),
    viewJson: () => actions.viewJson!(el)
  }));
}

export function openZoomMenu(el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  showMenu(r.left, r.top - 4, [
    ...[0.5, 0.75, 1, 1.5, 2].map((z): MenuItem => ({ label: `${z * 100} %`, hint: z === 1 ? "Ctrl+0" : "", checked: Math.abs(zoom - z) < 1e-3, run: () => setZoom(z) })),
    "-",
    { label: "Page entière", hint: "Ctrl+1", run: () => fit("page") },
    { label: "Largeur de page", hint: "Ctrl+2", run: () => fit("width") }
  ]);
}
