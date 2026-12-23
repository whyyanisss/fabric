import { createTiming } from "../../core/timing/timing.ts";
import { createAsmPipe, fitAsmPipe } from "../../core/asmpipe/asmpipe.ts";
import { openAsmEditor } from "../dialogs/asmEditor.ts";
import { createFileTree, fitFileTree } from "../../core/filetree/filetree.ts";
import { SAMPLE_PLOT, createPlot } from "../../core/plot/plot.ts";
import { createBitfield } from "../../core/bitfield/bitfield.ts";
import type { Id, SpecObject } from "../../core/model/types.ts";
import { newId } from "../../core/model/ids.ts";
import { presetById } from "./shapeTools.ts";
import { createBlock } from "../../core/blocks/catalog.ts";
import { instantiate } from "../../core/library/library.ts";
import { SAMPLE_CODE, layoutCode } from "../../core/code/code.ts";
import { nextLabel, type CaptionKind } from "../../core/docs/docfields.ts";
import { createState } from "../../core/fsm/fsm.ts";
import { EMPTY } from "../../core/math/tree.ts";
import { createTable } from "../../core/tables/tables.ts";

import type { Interaction } from "./interact.ts";
import { drawOverlay } from "./overlay.ts";
import { shapeFromGesture, tableFromTool } from "./interact.ts";
import { type Gesture } from "./gesture.ts";

/** Outils de création : un geste « create » terminé devient un objet du document (une étape d'annulation). */

export function createText(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const doc = ix.ctx.doc(), fonts = ix.ctx.fonts();
  const page = doc?.pages.find(p => p.id === g.pageId);
  ix.setTool("select");
  if (!doc || !fonts || !page) return;
  const [, mr, , ml] = page.margins;
  let x = g.x0, w: number;
  if (g.moved) { x = Math.min(g.x0, g.x1); w = Math.max(10, Math.abs(g.x1 - g.x0)); }
  else {
    // Clic simple : largeur jusqu'à la marge droite (au moins 20 mm, au plus 120 mm).
    x = Math.max(0, Math.min(x, page.size.w - 20));
    w = Math.min(120, Math.max(20, page.size.w - mr - x));
    if (x < ml && x + w > page.size.w - mr) w = page.size.w - mr - x;
  }
  const id = newId("o");
  ix.ctx.edit(d => {
    const o: SpecObject = { id, page: page.id, type: "text", x, y: g.y0, w, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { content: { type: "doc", content: [{ type: "paragraph" }] } }, style: {} };
    o.h = ix.ctx.objects.get(o, fonts)?.h ?? 5;
    d.objects[id] = o;
    d.pages.find(p => p.id === page.id)!.order.push(id);
  });
  ix.select([id]);
  ix.ctx.openEditor(id, true);
}

export function createShape(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const preset = presetById(g.tool.slice(6));
  ix.setTool("select");
  const doc = ix.ctx.doc();
  if (!preset || !doc) return;
  const o = shapeFromGesture(preset, g);
  o.page = g.pageId;
  for (const k of ["x", "y", "w", "h"] as const) o[k] = Math.round(o[k] * 1e4) / 1e4;
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
  if (preset.editLabel) ix.ctx.openEditor(o.id, false);
}

/** Bloc du catalogue : clic = largeur par défaut, glisser = largeur choisie ; la hauteur suit les ports. */
export function blockFromGesture(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): SpecObject | null {
  const fonts = ix.ctx.fonts();
  if (!fonts) return null;
  const x = g.moved ? Math.min(g.x0, g.x1) : g.x0;
  return createBlock(g.tool.slice(6), g.pageId, x, g.y0, fonts, { doc: ix.ctx.doc(), ...(g.moved ? { w: Math.abs(g.x1 - g.x0) } : {}) });
}

export function createBlockAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const o = blockFromGesture(ix, g);
  ix.setTool("select");
  if (!o) return;
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
}

/** Largeur disponible pour un tableau vide posé en x : jusqu'à la marge droite, entre 60 et 160 mm. */
export function pageWidth(ix: Interaction, pageId: Id, x: number): number {
  const page = ix.ctx.doc()?.pages.find(p => p.id === pageId);
  return page ? Math.max(60, Math.min(160, page.size.w - page.margins[1] - x)) : 120;
}

/** Tableau posé au clic (coin haut-gauche), sélectionné avec sa première cellule. */
export function createTableAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const fonts = ix.ctx.fonts();
  ix.setTool("select");
  if (!fonts) return;
  const o = createTable(g.pageId, g.x0, g.y0, tableFromTool(g.tool, pageWidth(ix, g.pageId, g.x0)), fonts);
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
  ix.cell = { id: o.id, r1: 0, c1: 0, r2: 0, c2: 0 };
  ix.ctx.changed();
  drawOverlay(ix);
  ix.ctx.flash("Tableau créé.");
}

/** Instance d'un composant de bibliothèque posée au clic (sa définition est copiée dans le document). */
export function createComponentAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const fonts = ix.ctx.fonts(), def = ix.ctx.component(g.tool.slice(5));
  ix.setTool("select");
  if (!fonts || !def) return;
  let id = "";
  ix.ctx.edit(d => {
    const o = instantiate(d, def, g.pageId, g.x0, g.y0, fonts);
    d.objects[o.id] = o;
    d.pages.find(p => p.id === g.pageId)!.order.push(o.id);
    id = o.id;
  });
  ix.select([id]);
  ix.ctx.flash(def.params.length ? `${def.name} posé.` : `${def.name} posé.`);
}

/** Bloc de code : clic = largeur jusqu'à la marge, glisser = largeur choisie ; exemple Verilog, prêt à modifier. */
export function createCodeAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const fonts = ix.ctx.fonts();
  ix.setTool("select");
  if (!fonts) return;
  const x = g.moved ? Math.min(g.x0, g.x1) : g.x0, w = Math.max(40, g.moved ? Math.abs(g.x1 - g.x0) : pageWidth(ix, g.pageId, g.x0));
  const o: SpecObject = { id: newId("o"), page: g.pageId, type: "code", x, y: g.y0, w, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { language: "verilog", source: SAMPLE_CODE, lineNumbers: true }, style: {} };
  o.h = layoutCode(o, fonts).height;
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
  ix.ctx.flash("Bloc de code créé.");
}

/** Chronogramme d'exemple posé au clic (signaux modifiables dans le panneau). */
export function createTimingAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const fonts = ix.ctx.fonts();
  ix.setTool("select");
  if (!fonts) return;
  const o = createTiming(g.pageId, g.x0, g.y0, fonts);
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
  ix.ctx.flash("Chronogramme créé.");
}

/** Pipeline assembleur : le clic choisit l'emplacement, le schéma est posé quand la fenêtre le génère. */
export function createAsmPipeAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const fonts = ix.ctx.fonts(), page = ix.ctx.doc()?.pages.find(p => p.id === g.pageId);
  ix.setTool("select");
  if (!fonts || !page) return;
  openAsmEditor({
    fonts, create: true, pageWidth: page.size.w, props: { source: "" },
    apply: props => {
      const o = createAsmPipe(page.id, g.x0, g.y0, fonts, props.source);
      o.props = { ...props };
      fitAsmPipe(o, fonts);
      // Le schéma reste sur la page, même posé près du bord droit.
      o.x = Math.max(0, Math.min(o.x, page.size.w - o.w));
      ix.ctx.withDefaults(o);
      o.props = { ...o.props, ...props }; // les réglages choisis dans la fenêtre l'emportent
      ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === page.id)!.order.push(o.id); });
      ix.select([o.id]);
      ix.ctx.flash("Schéma généré : double-clic pour le modifier.");
    }
  });
}

/** Arborescence : posée au clic avec un seul dossier, et aussitôt en saisie sur la page. */
export function createFileTreeAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const fonts = ix.ctx.fonts(), page = ix.ctx.doc()?.pages.find(p => p.id === g.pageId);
  ix.setTool("select");
  if (!fonts || !page) return;
  const o = createFileTree(page.id, g.x0, g.y0, fonts, [{ name: "projet", depth: 0, folder: true }]);
  ix.ctx.withDefaults(o);
  fitFileTree(o, fonts);
  o.x = Math.max(0, Math.min(o.x, page.size.w - o.w));
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === page.id)!.order.push(o.id); });
  ix.select([o.id]);
  ix.ctx.editTree(o.id);
}

/** Champs de bits d'exemple posés au clic (champs modifiables dans le panneau). */
export function createBitfieldAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const fonts = ix.ctx.fonts();
  ix.setTool("select");
  if (!fonts) return;
  const o = createBitfield(g.pageId, g.x0, g.y0, fonts);
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
  ix.ctx.flash("Champs de bits créés.");
}

/** Légende (numérotée automatiquement) ou sommaire / liste, sur la largeur choisie (par défaut jusqu'à la marge). */
export function createDocObjectAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const doc = ix.ctx.doc();
  ix.setTool("select");
  if (!doc) return;
  const x = g.moved ? Math.min(g.x0, g.x1) : g.x0, w = Math.max(30, g.moved ? Math.abs(g.x1 - g.x0) : pageWidth(ix, g.pageId, g.x0));
  const [kind, sub] = g.tool.split(":") as ["caption" | "toc", string];
  const props = kind === "caption" ? { kind: sub, text: "", label: nextLabel(doc, sub as CaptionKind) } : { kind: sub, entries: [] };
  const o: SpecObject = { id: newId("o"), page: g.pageId, type: kind, x, y: g.y0, w, h: 6, rot: 0, locked: false, hidden: false, group: null, props, style: {} };
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
  ix.ctx.flash(kind === "caption" ? "Légende créée." : "Sommaire créé.");
}

/** Formule posée au clic, vide, et aussitôt en saisie sur la page. */
export function createMathAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  ix.setTool("select");
  const o: SpecObject = { id: newId("o"), page: g.pageId, type: "math", x: g.x0, y: g.y0, w: 10, h: 5, rot: 0, locked: false, hidden: false, group: null, props: { tex: EMPTY, display: true }, style: {} };
  // MathJax est chargé à la première formule (quelques dixièmes de seconde la première fois).
  void ix.ctx.math().then(retypeset => {
    ix.ctx.withDefaults(o);
    retypeset(o);
    ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
    ix.select([o.id]);
    ix.ctx.editMath(o.id);
  }).catch(err => ix.ctx.flash(String((err as Error).message)));
}

/** Graphique posé au clic, courbes et axes dans le panneau. */
export function createPlotAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  const page = ix.ctx.doc()?.pages.find(p => p.id === g.pageId);
  ix.setTool("select");
  if (!page) return;
  const o = createPlot(page.id, newId("o"), g.x0, g.y0, SAMPLE_PLOT);
  o.x = Math.max(0, Math.min(o.x, page.size.w - o.w));
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === page.id)!.order.push(o.id); });
  ix.select([o.id]);
  ix.ctx.flash("Graphique posé : courbes et axes dans le panneau de droite.");
}

/** État centré sur le clic (Maj : état final). L'outil reste actif pour poser plusieurs états à la suite. */
export function createStateAt(ix: Interaction, g: Extract<Gesture, { kind: "create" }>, final: boolean): void {
  const doc = ix.ctx.doc(), fonts = ix.ctx.fonts();
  if (!doc || !fonts) return;
  const o = createState(doc, g.pageId, g.x0, g.y0, fonts, { final });
  ix.ctx.withDefaults(o);
  ix.ctx.edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === g.pageId)!.order.push(o.id); });
  ix.select([o.id]);
  ix.ctx.flash(`État ${String(o.props.name)} créé.`);
}

/** Pose l'objet d'un geste de création (relâcher de l'outil, ou ajout rapide sous la souris). */
export function createFromGesture(ix: Interaction, g: Extract<Gesture, { kind: "create" }>): void {
  if (g.tool === "text") createText(ix, g);
  else if (g.tool.startsWith("block:")) createBlockAt(ix, g);
  else if (g.tool === "state") createStateAt(ix, g, g.shift);
  else if (g.tool.startsWith("table:")) createTableAt(ix, g);
  else if (g.tool.startsWith("comp:")) createComponentAt(ix, g);
  else if (g.tool === "code") createCodeAt(ix, g);
  else if (g.tool === "timing") createTimingAt(ix, g);
  else if (g.tool === "asmpipe") createAsmPipeAt(ix, g);
  else if (g.tool === "filetree") createFileTreeAt(ix, g);
  else if (g.tool === "bitfield") createBitfieldAt(ix, g);
  else if (g.tool.startsWith("caption:") || g.tool.startsWith("toc:")) createDocObjectAt(ix, g);
  else if (g.tool === "math") createMathAt(ix, g);
  else if (g.tool === "plot") createPlotAt(ix, g);
  else createShape(ix, g);
}
