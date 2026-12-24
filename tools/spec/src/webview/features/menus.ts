import { SHAPE_PRESETS } from "../canvas/shapeTools.ts";
import { fieldMenuItems, insertFieldAnywhere } from "./fields.ts";
import { CATEGORIES } from "../../core/blocks/blocks.ts";
import { BLOCK_PRESETS } from "../../core/blocks/catalog.ts";
import { analogIcon } from "../../core/blocks/analog.ts";
import type { Tool } from "../canvas/gesture.ts";
import { bloom } from "../canvas/motion.ts";
import { createFromGesture } from "../canvas/creation.ts";
import { TABLE_TEMPLATES } from "../../core/tables/tables.ts";
import { CAPTION_LABEL, TOC_LABEL, type CaptionKind, type TocKind } from "../../core/docs/docfields.ts";
import { documentMenuItems, insertMenuItems } from "../panels/docPanel.ts";
import { componentMenuItems, openCreateComponent } from "../panels/components.ts";
import { createComponent, removeComponent } from "./componentOps.ts";
import { parsePhrase, type Phrase } from "../../core/library/phrase.ts";
import { withDefaults } from "./defaults.ts";
import { openGrid, openPageSetup } from "../dialogs/pageSetup.ts";
import { icon } from "../app/icons.ts";
import { showMenu, type MenuItem } from "../dialogs/menu.ts";
import { actions } from "../app/actions.ts";
import { $, currentPage, edit, flash, fonts, pointer, sel, sync, vscode, workspace } from "../app/context.ts";
import { openFonts } from "./docFonts.ts";
import { hasPhone, requestImage, requestPhonePhotos } from "./images.ts";
import { hasPdf, requestPdf } from "./pdf.ts";
import { gridCtx, newMaster, setupCtx } from "./pages.ts";
import { openCoverPicker } from "./cover.ts";
import { openTables } from "./tables.ts";
import { addText, editor } from "./text.ts";
import { anchorMenuItems, anchorSelection, detachSelection, insertTableInText } from "./embed.ts";
import { makeRevisionSheet, pasteMarkdown } from "./notes.ts";
import { openFind } from "./find.ts";
import { openCheck } from "./check.ts";
import { arrangeDiagram, canArrange } from "./arrange.ts";
import { IN_VSCODE, present } from "./present.ts";
import { fit, fitMode, setZoom, zoom } from "./zoom.ts";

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
  const comps = componentMenuItems(sync.doc, sel.tool, (key, def) => choose(`comp:${key}`, def.name), sync.editable ? removeComponent : undefined);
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

/** Objets décrits d'une phrase, posés sous la souris, sinon au milieu de ce qu'on voit. */
function placePhrase(p: Phrase, at: { pageId: string; x: number; y: number } | null): void {
  const r = $("#ws").getBoundingClientRect(), c = at ?? workspace.pageAt(r.left + r.width / 2, r.top + r.height / 3, true);
  if (!c || !fonts) return;
  let ids: string[] = [];
  bloom(c, () => edit(d => { ids = p.put(d, c.pageId, Math.max(0, Math.round(c.x)), Math.max(0, Math.round(c.y)), fonts!); for (const i of ids) withDefaults(d.objects[i]!); }));
  // Une suite : le dernier objet est choisi, Ctrl+→ la continue.
  const last = ids.filter(i => sync.doc?.objects[i]?.type !== "connector").at(-1);
  if (last) sel.select([last]);
}

/** Nombre d'usages de chaque ajout, sur ce poste. */
const uses = (label: string): number => habits()[label] ?? 0;
function habits(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem("spec.adds") ?? "{}") as Record<string, number>; } catch { return {}; }
}
function use(label: string): void {
  const h = habits();
  h[label] = (h[label] ?? 0) + 1;
  try { localStorage.setItem("spec.adds", JSON.stringify(h)); } catch { /* sans stockage : rien à retenir */ }
}

/** « Garder comme ajout » : le groupe choisi, nommé, revient ensuite par la touche A, dans tous les documents. */
function keepAsAdd(): MenuItem[] {
  const n = sel.ids.length;
  if (!n) return [];
  const el = $("#tool-block");
  return [{ label: "Garder la sélection comme ajout…", icon: icon("group"), hint: n > 1 ? `${n} objets` : "", keywords: "mien personnel composant bibliotheque enregistrer creer", run: () => openCreateComponent(el, sync.doc, n, createComponent) }];
}

/**
 * Ajout rapide (touche A) : la recherche s'ouvre sous la souris et ce qu'on choisit — texte, forme, bloc, fil, tableau,
 * formule, image… — est posé à cet endroit. Souris hors d'une page : posé au clic suivant, comme avec les outils. `el` : bouton « Ajouter… », sous lequel la recherche s'ouvre.
 */
export function openQuickAdd(el?: HTMLElement): void {
  const at = !el && pointer.inside && pointer.pageId ? { pageId: pointer.pageId, x: pointer.x, y: pointer.y } : null;
  const box = (el ?? $("#tool-block")).getBoundingClientRect();
  const where = at ? workspace.toClient(at.pageId, at.x, at.y) : { x: box.left, y: box.bottom + 2 };
  const place = (tool: Tool, label: string) => {
    use(label);
    if (!at) { sel.setTool(tool); flash(`${label} : clic sur la page`); return; }
    bloom(at, () => createFromGesture(sel, { kind: "create", tool, pageId: at.pageId, x0: at.x, y0: at.y, x1: at.x, y1: at.y, moved: false, shift: false }));
  };
  const item = (tool: Tool, label: string, keywords = "", hint = "", icon?: string): MenuItem => ({ label, keywords, hint, icon, run: () => place(tool, label) });
  showMenu(where.x, where.y, [
    item("text", "Texte", "zone paragraphe titre ecrire", "T", icon("text")),
    { label: "Texte de cours", icon: icon("flow"), hint: "suite sur les pages", keywords: "zone paragraphe flux", run: () => addText(undefined, true, true) },
    // Un fil se tire d'un point à un autre : l'outil s'active, il n'y a rien à poser sous la souris.
    { label: "Fil (connexion)", icon: icon("connector"), hint: "C", keywords: "connecteur lien fleche relier", run: () => { sel.setTool("connector"); flash("Fil : glisser d'un point à un autre"); } },
    ...SHAPE_PRESETS.map(p => item(`shape:${p.id}`, p.label, "forme dessin", p.key?.toUpperCase(), p.icon)),
    item("state", "État de machine", "fsm automate bulle", "S", icon("state")),
    item("table:3x3", "Tableau", "vide grille cases", "3 × 3", icon("table")),
    { label: "Tableau : choisir la taille…", icon: icon("table"), hint: "G", keywords: "lignes colonnes grille", run: () => openTables() },
    ...TABLE_TEMPLATES.map(t => item(`table:${t.id}`, t.label, `tableau ${t.keywords}`, "Tableau", icon("table"))),
    { label: "Image…", icon: icon("image"), hint: "PNG, JPEG, SVG", keywords: "photo figure", run: () => requestImage(at) },
    ...(hasPhone() ? [{ label: "Photo du téléphone", icon: icon("image"), keywords: "iphone image qr", run: () => requestPhonePhotos(at) }] : []),
    ...(hasPdf() ? [{ label: "Pages d'un PDF…", icon: icon("image"), keywords: "td sujet importer reprendre modifier", run: () => requestPdf() }] : []),
    item("math", "Formule", "equation maths tex latex", "M", icon("math")),
    item("plot", "Graphique (courbes)", "courbe fonction axes plot", "", icon("plot")),
    item("code", "Bloc de code", "verilog programme source", "K", icon("code")),
    item("timing", "Chronogramme", "signaux horloge cycles", "W", icon("timing")),
    item("bitfield", "Champs de bits", "registre instruction barre", "F", icon("bitfield")),
    item("asmpipe", "Pipeline assembleur", "mips schema etages", "MIPS32", icon("pipeline")),
    item("filetree", "Arborescence de fichiers", "dossier arbre", "", icon("tree")),
    ...(Object.keys(CAPTION_LABEL) as CaptionKind[]).map(k => item(`caption:${k}`, k === "equation" ? "Légende d'équation" : `Légende de ${CAPTION_LABEL[k].toLowerCase()}`, "numero titre", "", icon("caption"))),
    ...(Object.keys(TOC_LABEL) as TocKind[]).map(k => item(`toc:${k}`, TOC_LABEL[k], "sommaire table liste", "", icon("toc"))),
    ...fieldMenuItems(at).map(f => ({ ...f, icon: icon("field"), keywords: "champ" })),
    ...keepAsAdd(),
    // Les phrases déjà tapées (« mux 4 32 ») reviennent comme les autres ajouts.
    ...Object.keys(habits()).flatMap((text): MenuItem[] => { const p = parsePhrase(text); return p ? [{ label: text, hint: p.hint, icon: icon("text"), run: () => { use(text); placePhrase(p, at); } }] : []; }),
    ...catalogItems(place)
  ], { search: "Ajouter : texte, bloc, mux 4…", typedOnly: true, used: uses, phrase: text => {
    const p = parsePhrase(text);
    return p && { label: p.label, hint: p.hint, icon: icon("text"), run: () => { use(text.trim()); placePhrase(p, at); } };
  } });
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
  const r = el.getBoundingClientRect(), can = anchorMenuItems(false);
  const has = (run: () => void) => can.some(x => x !== "-" && x.run === run);
  showMenu(r.left, r.bottom + 2, insertMenuItems({
    inText: !!editor || (sel.ids.length === 1 && sync.doc?.objects[sel.ids[0]!]?.type === "text"),
    canAnchor: has(anchorSelection), canDetach: has(detachSelection),
    doc: sync.doc, tool: sel.tool, editing: !!editor,
    setTool: (tool, hint) => { sel.setTool(tool); if (tool !== "select") flash(hint); },
    insertField: f => insertFieldAnywhere(f),
    tables: () => openTables(el),
    image: () => requestImage(null),
    ...(hasPdf() ? { pdf: () => requestPdf() } : {}),
    ...(hasPhone() ? { phone: () => requestPhonePhotos(null) } : {}),
    flowText: () => addText(undefined, true, true),
    tableInText: () => insertTableInText(),
    anchor: () => anchorSelection(),
    detach: () => detachSelection()
  }), { search: "Rechercher…" });
}

export function openDocumentMenu(el: HTMLElement = $("#docbtn")): void {
  const r = el.getBoundingClientRect();
  showMenu(r.left, r.bottom + 2, documentMenuItems({
    doc: sync.doc, editable: sync.editable,
    fonts: () => openFonts(),
    pageSetup: () => { const p = currentPage(); if (p) openPageSetup($("#pagefmt"), p.id, setupCtx); },
    grid: () => openGrid($("#gridbtn"), gridCtx),
    cover: () => openCoverPicker(),
    newMaster: kind => newMaster(currentPage()?.id ?? sync.doc?.pages[0]?.id ?? "", kind),
    viewJson: () => actions.viewJson!(el),
    find: () => openFind(), replace: () => openFind(true), check: openCheck, ...(IN_VSCODE ? {} : { present }), ...(canArrange() ? { arrange: arrangeDiagram } : {}), pasteMarkdown: () => void pasteMarkdown(), revision: makeRevisionSheet
  }));
}

export function openZoomMenu(el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  showMenu(r.left, r.top - 4, [
    ...[0.5, 0.75, 1, 1.5, 2].map((z): MenuItem => ({ label: `${z * 100} %`, hint: z === 1 ? "Ctrl+0" : "", checked: !fitMode && Math.abs(zoom - z) < 1e-3, run: () => setZoom(z) })),
    "-",
    { label: "Automatique", hint: "100 % au plus", checked: fitMode === "auto", run: () => fit("auto") },
    { label: "Page entière", hint: "Ctrl+1", checked: fitMode === "page", run: () => fit("page") },
    { label: "Largeur de page", hint: "Ctrl+2", checked: fitMode === "width", run: () => fit("width") }
  ]);
}
