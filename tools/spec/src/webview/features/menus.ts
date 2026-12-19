import { SHAPE_PRESETS } from "../canvas/shapeTools.ts";
import { insertFieldAnywhere } from "./fields.ts";
import { CATEGORIES } from "../../core/blocks/blocks.ts";
import { BLOCK_PRESETS } from "../../core/blocks/catalog.ts";
import { analogIcon } from "../../core/blocks/analog.ts";
import { createBlockAt, createComponentAt } from "../canvas/creation.ts";
import { documentMenuItems, insertMenuItems } from "../panels/docPanel.ts";
import { componentMenuItems } from "../panels/components.ts";
import { openGrid, openPageSetup } from "../dialogs/pageSetup.ts";
import { showMenu, type MenuItem } from "../dialogs/menu.ts";
import { actions } from "../app/actions.ts";
import { $, currentPage, flash, pointer, sel, sync, vscode, workspace } from "../app/context.ts";
import { openFonts } from "./docFonts.ts";
import { requestImage } from "./images.ts";
import { gridCtx, newMaster, setupCtx } from "./pages.ts";
import { openCoverPicker } from "./cover.ts";
import { openTables } from "./tables.ts";
import { addText, editor } from "./text.ts";
import { anchorSelection, detachSelection, insertTableInText } from "./embed.ts";
import { copyMarkdown, makeRevisionSheet, openFind, pasteMarkdown } from "./notes.ts";
import { fit, setZoom, zoom } from "./zoom.ts";

/** Menus de la barre d'outils : blocs, formes, Insérer, Document, zoom. */

/** Pastille de la couleur d'une catégorie (icône du menu des blocs). */
export const chip = (color: string) => `<svg viewBox="0 0 18 14" width="18" height="14"><rect x="2" y="2" width="14" height="10" rx="1" fill="${color}"/></svg>`;

/**
 * Entrées du catalogue : blocs de base, fonctionnels, analogiques, puis composants des bibliothèques et du document.
 * `choose` reçoit l'outil de création (`block:…` ou `comp:…`) et le nom à afficher.
 */
function catalogItems(choose: (tool: `block:${string}` | `comp:${string}`, label: string) => void): (MenuItem | "-")[] {
  const item = (p: (typeof BLOCK_PRESETS)[number]): MenuItem => ({
    label: p.label, icon: p.props.symbol ? analogIcon(p.props.symbol) : chip(p.color ?? CATEGORIES[p.props.category].color),
    hint: p.props.glyph ?? CATEGORIES[p.props.category].label,
    keywords: `${p.keywords} ${CATEGORIES[p.props.category].label}`, checked: sel.tool === `block:${p.id}`,
    run: () => choose(`block:${p.id}`, p.label)
  });
  const comps = componentMenuItems(sync.doc, sel.tool, (key, def) => choose(`comp:${key}`, def.name));
  return [
    ...BLOCK_PRESETS.filter(p => p.group === "base").map(item), "-",
    ...BLOCK_PRESETS.filter(p => p.group === "function").map(item), "-",
    ...BLOCK_PRESETS.filter(p => p.group === "analog").map(item),
    ...(comps.length ? ["-" as const, ...comps] : [])
  ];
}

const arm = (tool: `block:${string}` | `comp:${string}`, label: string) => { sel.setTool(tool); flash(`${label} : clic sur la page`); };

/** Catalogue des blocs : recherche (nom, catégorie, mots-clés), puis clic ou glisser sur la page. */
export function openBlockMenu(el: HTMLElement = $("#tool-block")): void {
  const r = el.getBoundingClientRect();
  showMenu(r.left, r.bottom + 2, [
    ...catalogItems(arm),
    "-",
    { label: "Importer un module Verilog…", hint: ".v .sv", keywords: "verilog systemverilog module import rtl", run: () => vscode.postMessage({ type: "pickVerilog" }) }
  ], { search: "Rechercher un bloc ou un composant…" });
}

/**
 * Ajout rapide (touche A) : la recherche s'ouvre sous la souris et le bloc choisi est posé à cet endroit. Souris hors
 * d'une page : le bloc se pose au clic suivant, comme avec le catalogue.
 */
export function openQuickAdd(): void {
  const at = pointer.inside && pointer.pageId ? { pageId: pointer.pageId, x: pointer.x, y: pointer.y } : null;
  const box = $("#tool-block").getBoundingClientRect();
  const where = at ? workspace.toClient(at.pageId, at.x, at.y) : { x: box.left, y: box.bottom + 2 };
  showMenu(where.x, where.y, catalogItems((tool, label) => {
    if (!at) return arm(tool, label);
    const place = tool.startsWith("comp:") ? createComponentAt : createBlockAt;
    place(sel, { kind: "create", tool, pageId: at.pageId, x0: at.x, y0: at.y, x1: at.x, y1: at.y, moved: false, shift: false });
  }), { search: "Ajouter un bloc…", typedOnly: true });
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
    insertField: f => insertFieldAnywhere(f),
    tables: () => openTables(el),
    image: () => requestImage(null),
    flowText: () => addText(undefined, true, true),
    tableInText: () => insertTableInText(),
    anchor: () => anchorSelection(),
    detach: () => detachSelection(),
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
    cover: () => openCoverPicker(),
    newMaster: () => newMaster(currentPage()?.id ?? sync.doc?.pages[0]?.id ?? ""),
    viewJson: () => actions.viewJson!(el),
    find: openFind, copyMarkdown: () => void copyMarkdown(), pasteMarkdown: () => void pasteMarkdown(), revision: makeRevisionSheet,
    notebook: () => { sync.flush(); vscode.postMessage({ type: "exportNotebook" }); }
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
