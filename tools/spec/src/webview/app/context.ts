import { offPageMenu } from "../features/warnings.ts";
import { supplyWires } from "../../core/blocks/analog.ts";
import { deleteObjects } from "../../core/model/objectOps.ts";
import "./shell.ts";
import { fitTiming } from "../../core/timing/timing.ts";
import { fitAsmPipe } from "../../core/asmpipe/asmpipe.ts";
import { fitFileTree } from "../../core/filetree/filetree.ts";
import { fitBitfield } from "../../core/bitfield/bitfield.ts";
import { declutterConnectors } from "../../core/connectors/declutter.ts";
import { autoHelp } from "../features/help.ts";
import type { TimingEdit } from "../canvas/interact.ts";
import {
  alignObjects, distributeObjects, movePage, renamePage, reorder, setLocked, setProps, setRotation, setStyle, ungroupObjects, type Page
} from "../../core/model/index.ts";
import { TEXT_SIZE, layoutTextObject } from "../../core/scene/scene.ts";
import { type FontSet } from "../../core/text/index.ts";
import { blockNaturalSize, blockTightSize, fitBlock, hasVariant } from "../../core/blocks/blocks.ts";
import { relayoutConnectors } from "../../core/connectors/connectors.ts";
import { fitState, stateMinD } from "../../core/fsm/fsm.ts";
import { fitTable } from "../../core/tables/tables.ts";
import { refreshPlots } from "../../core/plot/fromTable.ts";
import { fitCode } from "../../core/code/code.ts";
import { relayoutDocument, setMaster as setMasterOp } from "../../core/docs/docfields.ts";
import { loadMath } from "../services/mathLoader.ts";
import { componentSection, findDef } from "../panels/components.ts";
import type { WebviewMessage } from "../../shared/protocol.ts";
import { DocSync } from "../services/sync.ts";
import { sourceOf } from "../../core/verilog/import.ts";
import { verilogSection } from "../panels/verilogPanel.ts";
import { ObjectCache } from "../canvas/objectCache.ts";
import { Workspace } from "../canvas/workspace.ts";
import { PagePanel } from "../panels/pagePanel.ts";
import { PropsPanel } from "../panels/props.ts";
import { Interaction } from "../canvas/interact.ts";
import { openPageSetup } from "../dialogs/pageSetup.ts";
import { render, updatePageChrome, updateToolButtons } from "./chrome.ts";
import { dissociate, setComponentParam, updateComponents } from "../features/componentOps.ts";
import { fontList, setTextFont } from "../features/docFonts.ts";
import { deleteSelection, duplicateSelection, editSelection, groupSelection, linkSelection, setGeometry } from "../features/objects.ts";
import { copyRef, duplicate, insertPageAt, newMaster, removePage, setupCtx } from "../features/pages.ts";
import { openCoverPicker } from "../features/cover.ts";
import { runTableOp, tableEdit } from "../features/tables.ts";
import { closeEditor, editingId, editor, formatWords, openEditor, richEdit, shownCodes } from "../features/text.ts";
import { busState, timingEdit } from "../features/timing.ts";
import { bitSel, bitfieldEdit, editBitfieldInline } from "../features/bitfield.ts";
import { defaultAction, hasDefault, withDefaults } from "../features/defaults.ts";
import { signalTable } from "../features/signals.ts";
import { addPortInline } from "../features/blockInline.ts";
import { fsmAction, type FsmAction } from "../features/fsm.ts";
import { sourceStatus, syncVerilog } from "../features/verilog.ts";
import { editMath } from "../features/mathEdit.ts";
import { zoom } from "../features/zoom.ts";

/**
 * Contexte partagé de la webview : canal vers l'hôte, document synchronisé, polices, et les quatre services de
 * l'interface (zone de travail, panneau des pages, interaction, panneau de droite). Chaque fonctionnalité
 * (`features/`) les importe d'ici ; l'état propre à une fonctionnalité reste dans son module.
 */

declare function acquireVsCodeApi(): { postMessage(m: WebviewMessage): void };
export const vscode = acquireVsCodeApi();
export const post = (m: WebviewMessage) => vscode.postMessage(m);

export const PASTE_OFFSET = 5; // mm
/** Dernière position du pointeur sur une page (coller à l'endroit de la souris) ; inside : il est sur l'espace de travail. */
export const pointer: { pageId: string | null; x: number; y: number; inside: boolean } = { pageId: null, x: 0, y: 0, inside: false };

export let fileName = "";
export const setFileName = (n: string) => { fileName = n; };
export let fonts: FontSet | null = null;
export const setFonts = (f: FontSet) => { fonts = f; };

export const sync = new DocSync(m => vscode.postMessage(m), () => render());
// Après chaque modification : les connexions suivent les objets qu'elles relient (même étape d'annulation).
// Les tableaux d'abord (leur hauteur suit leur contenu), puis les fils qui peuvent s'y accrocher.
sync.setAfterEdit(d => {
  if (fonts) for (const o of Object.values(d.objects)) { if (o.type === "table") fitTable(o, fonts); else if (o.type === "code") fitCode(o, fonts); else if (o.type === "timing") fitTiming(o, fonts); else if (o.type === "asmpipe") fitAsmPipe(o, fonts); else if (o.type === "filetree") fitFileTree(o, fonts); else if (o.type === "bitfield") fitBitfield(o, fonts); }
  refreshPlots(d); // les graphiques tirés d'un tableau suivent ses valeurs
  // Numéros des légendes, sommaires, pages modèles en fin de document (J11).
  if (fonts) relayoutDocument(d, fonts);
  relayoutConnectors(d);
  // Textes des fils (étiquettes, largeurs de bus) décalés s'ils chevauchent un nom de port, un texte ou un objet.
  if (fonts && autoHelp()) declutterConnectors(d, fonts);
});
export const objects = new ObjectCache();

export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
export const ws = $("#ws");
export const pagesEl = $("#pages");
export const HINT = "";

import { editTree } from "../features/treeEdit.ts";
import { replayGesture } from "../features/autoScroll.ts";

export const workspace = new Workspace(ws, pagesEl, {
  doc: () => sync.doc,
  fonts: () => fonts,
  zoom: () => zoom,
  editingId: () => editingId,
  objects,
  onCurrentPage: id => { panel.setCurrent(id); updatePageChrome(); },
  onRefreshed: () => sel.draw(),
  onScrolled: () => replayGesture(),
  onWarning: (id, x, y) => offPageMenu(id, x, y)
});

export const panel = new PagePanel($("#panel"), {
  doc: () => sync.doc,
  fonts: () => fonts,
  editable: () => sync.editable,
  currentPageId: () => workspace.currentPageId,
  objects,
  goTo: id => workspace.scrollToPage(id),
  toggleHidden: (objId, block) => {
    edit(d => {
      const o = d.objects[objId], c = o?.props.content as { content: { type: string; attrs?: Record<string, unknown> }[] } | undefined, b = c?.content[block];
      if (!o || !b || b.type !== "heading") return;
      o.props = { ...o.props, content: { ...c, content: c.content.map((x, i) => (i === block ? { ...x, attrs: { ...x.attrs, folded: x.attrs?.folded === true ? null : true } } : x)) } };
    });
  },
  reveal: objId => {
    const o = sync.doc?.objects[objId];
    if (!o) return;
    workspace.scrollToPage(o.page);
    sel.select([objId]);
    requestAnimationFrame(() => document.querySelector(`svg.page g.obj[data-id="${objId}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  },
  insert: index => insertPageAt(index),
  duplicate: id => duplicate(id),
  remove: id => removePage(id),
  move: (id, to) => edit(d => movePage(d, id, to)),
  setMaster: (ids, m) => { edit(d => setMasterOp(d, ids, m)); flash(m ? "Page modèle appliquée." : "Page modèle retirée."); },
  newMaster: (likeId, kind) => newMaster(likeId, kind),
  cover: () => openCoverPicker(),
  rename: (id, name) => edit(d => renamePage(d, id, name)),
  setup: id => { workspace.scrollToPage(id, false); requestAnimationFrame(() => openPageSetup($("#pagefmt"), id, setupCtx)); }
});

export const sel = new Interaction({
  doc: () => sync.doc,
  fonts: () => fonts,
  editable: () => sync.editable,
  workspace,
  objects,
  edit: fn => edit(fn),
  math: () => loadMath(m => vscode.postMessage(m)),
  editMath: id => editMath(id),
  editTree: id => editTree(id, undefined, true),
  timingEdit: (id, op) => timingEdit(id, op),
  editBitfield: (id, a, b, seed) => editBitfieldInline(id, a, b, seed),
  withDefaults: o => withDefaults(o),
  addPort: (id, side) => addPortInline(id, side),
  openEditor: (id, isNew) => openEditor(id, isNew),
  component: key => findDef(sync.doc, key)?.def ?? null,
  flash: msg => flash(msg),
  changed: () => { props.render(); updateToolButtons(); }
});

export const props = new PropsPanel($("#props"), {
  doc: () => sync.doc,
  editable: () => sync.editable,
  selection: () => sel.selectedObjects(),
  setGeometry: (field, v) => setGeometry(field, v),
  setLocked: locked => edit(d => setLocked(d, sel.ids, locked)),
  align: mode => edit(d => alignObjects(d, sel.ids, mode)),
  distribute: axis => edit(d => distributeObjects(d, sel.ids, axis)),
  group: () => groupSelection(),
  ungroup: () => { edit(d => ungroupObjects(d, sel.ids)); flash("Groupe dissous."); },
  zorder: move => edit(d => reorder(d, sel.ids, move)),
  editText: () => editSelection(),
  // Mots choisis dans le texte ouvert : la couleur et le corps du panneau sont pour eux.
  setStyle: patch => void (formatWords(patch) || edit(d => {
    setStyle(d, sel.ids, patch);
    // Zone de texte : le grossissement commun de la sélection devient son corps en points.
    if ("textScale" in patch) for (const id of sel.ids) {
      const o = d.objects[id];
      if (o?.type !== "text") continue;
      const { textScale: k, ...style } = o.style;
      o.style = { ...style, textSize: typeof k === "number" ? Math.round(TEXT_SIZE * k * 10) / 10 : null };
    }
    // Bloc au texte grossi : il ne s'agrandit que du côté où le texte ne tient plus ; ses ports restent où ils sont sinon.
    if (typeof patch.textScale === "number" && patch.textScale > 1) for (const id of sel.ids) {
      const o = d.objects[id];
      if (o?.type !== "block") continue;
      const n = blockTightSize(o, fonts!), n1 = blockTightSize({ props: o.props }, fonts!);
      if (n.w > n1.w) o.w = Math.max(o.w, n.w);
      if (n.h > n1.h) o.h = Math.max(o.h, n.h);
    }
    if ("textScale" in patch) for (const id of sel.ids) { const o = d.objects[id]; if (o?.type === "state") fitState(o, fonts!); } // la bulle contient son nom
    for (const id of sel.ids) { const o = d.objects[id]; if (o?.type === "text") o.h = layoutTextObject(o, fonts!).height; } // corps ou police changés
  })),
  fontNames: () => {
    if (!fontList) vscode.postMessage({ type: "listFonts" });
    return (fontList ?? []).map(f => f.name);
  },
  textFont: name => setTextFont(name),
  // Une clé à undefined est retirée (ex. « Redresser » : plus de coudes fixés).
  setProps: (patch, step) => edit(d => {
    setProps(d, sel.ids, patch);
    for (const id of sel.ids) { const o = d.objects[id]; if (o) for (const [k, v] of Object.entries(patch)) if (v === undefined) delete o.props[k]; }
  }, step),
  setRotation: deg => edit(d => setRotation(d, sel.ids, deg)),
  // Bloc : propriétés fusionnées, puis taille agrandie si les ports ou les noms ne tiennent plus.
  componentHtml: (o, dis) => componentSection(sync.doc, o, dis),
  componentParam: (k, v) => setComponentParam(k, v),
  componentUpdate: key => updateComponents(key),
  componentDissociate: () => dissociate(),
  setMeta: patch => edit(d => { Object.assign(d.meta, patch); }),
  flash: msg => flash(msg),
  tcell: () => (sel.tcell && sel.ids.length === 1 && sel.ids[0] === sel.tcell.id ? sel.tcell : null),
  timingEdit: (op: TimingEdit) => { if (sel.tcell) timingEdit(sel.tcell.id, op); else if (sel.ids[0]) timingEdit(sel.ids[0], op); },
  bus: (label?: string, color?: string) => busState(label, color),
  bsel: () => bitSel(),
  defaultAction: kind => defaultAction(kind),
  hasDefault: o => hasDefault(o),
  signalTable: () => signalTable(),
  bitfieldEdit: op => bitfieldEdit(op),
  verilogHtml: (o, dis) => verilogSection(o, o ? sourceStatus(o) : undefined, dis),
  verilogSync: () => syncVerilog(sel.ids),
  verilogUnlink: () => edit(d => { for (const id of sel.ids) { const o = d.objects[id]; if (o && sourceOf(o)) { const { source: _s, ...rest } = o.props; o.props = rest; } } }),
  richEdit: (kind, patch, step) => richEdit(kind, patch, step),
  codes: () => shownCodes(),
  copyRef: () => copyRef(),
  cell: () => (sel.cell && sel.ids.length === 1 && sel.ids[0] === sel.cell.id ? sel.cell : null),
  tableEdit: fn => tableEdit(fn),
  tableOp: name => runTableOp(name),
  fitBlockMin: () => edit(d => {
    for (const id of sel.ids) {
      const o = d.objects[id];
      if (!o || o.locked) continue;
      if (o.type === "block") Object.assign(o, blockNaturalSize(o, fonts!));
      else if (o.type === "state") { // plus petite bulle où le nom tient, même centre
        const n = stateMinD(o, fonts!), cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        Object.assign(o, { x: cx - n / 2, y: cy - n / 2, w: n, h: n });
      }
    }
  }),
  setVariant: variant => edit(d => setProps(d, sel.ids.filter(id => { const o = d.objects[id]; return !!o && hasVariant(o); }), { variant })),
  setBlock: patch => edit(d => {
    // Un bloc à sa taille confortable (ou plus) la garde : il grandit avec ses ports et ses noms. Un bloc réduit
    // volontairement reste réduit (seuls ses ports imposent un minimum ; le titre se resserre pour tenir).
    const roomy = new Set(sel.ids.filter(id => {
      const o = d.objects[id];
      if (o?.type !== "block") return false;
      const n = blockTightSize(o, fonts!);
      return o.w >= n.w - 1e-6 && o.h >= n.h - 1e-6;
    }));
    setProps(d, sel.ids, patch);
    if (patch.hideSupply) deleteObjects(d, supplyWires(d, sel.ids)); // une borne masquée ne reste pas câblée
    for (const id of sel.ids) {
      const o = d.objects[id];
      if (o?.type !== "block" && o?.type !== "state") continue;
      for (const [k, v] of Object.entries(patch)) if (v === undefined) delete o.props[k]; // objet neuf (setProps) : sûr
      if (o.type === "block") {
        fitBlock(o, fonts!);
        if ("gate" in patch) Object.assign(o, blockNaturalSize(o, fonts!)); // porte choisie ou retirée : proportions du symbole
        else if (roomy.has(id)) { const n = blockTightSize(o, fonts!); o.w = Math.max(o.w, n.w); o.h = Math.max(o.h, n.h); }
      } else fitState(o, fonts!);
    }
  }),
  fsmAction: kind => fsmAction(kind as FsmAction),
  selectIds: ids => sel.select(ids.filter(id => sync.doc?.objects[id])),
  linkSelection: () => linkSelection(),
  duplicate: () => duplicateSelection(),
  remove: () => deleteSelection()
});

/* ---------- Page courante, messages, modifications ---------- */

let flashTimer: ReturnType<typeof setTimeout> | undefined;


export function currentPage(): Page | undefined {
  const doc = sync.doc;
  return doc?.pages.find(p => p.id === workspace.currentPageId) ?? doc?.pages[0];
}

/** Message transitoire dans la barre d'état (confirmation d'une action, conseil d'annulation). */
export function flash(msg: string): void {
  const h = $("#st-hint");
  h.textContent = msg;
  h.classList.add("flash");
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { h.textContent = HINT; h.classList.remove("flash"); }, 5000);
}

/** Action distincte sur le document (une étape d'annulation) ; termine d'abord une édition de texte en cours. */
export function edit(fn: Parameters<DocSync["update"]>[0], step: boolean | string = true): boolean {
  if (editor) closeEditor(true);
  return sync.update(fn, step);
}
