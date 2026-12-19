import { contentPages } from "../../core/docs/docfields.ts";
import { openGrid, openPageSetup } from "../dialogs/pageSetup.ts";
import { showProps } from "./chrome.ts";
import { $, currentPage, sel, sync, vscode, workspace } from "./context.ts";
import { updateComponents } from "../features/componentOps.ts";
import { openFonts } from "../features/docFonts.ts";
import { exportPdf } from "../features/export.ts";
import { openBlockMenu, openDocumentMenu, openInsertMenu, openShapeMenu, openZoomMenu } from "../features/menus.ts";
import { redo, undo } from "../features/objects.ts";
import { goRelative, gridCtx, setupCtx } from "../features/pages.ts";
import { closeEditor } from "../features/text.ts";
import { staleBlocks, syncVerilog } from "../features/verilog.ts";
import { fit, setZoom, stepZoom } from "../features/zoom.ts";
import { toggleAutoHelp, toggleHelp } from "../features/help.ts";
import { insertToc } from "../features/toc.ts";
import { editFileTree } from "../features/filetree.ts";

/** Boutons de l'interface (`data-a`) et champ du numéro de page. */

export const actions: Record<string, (el: HTMLElement) => void> = {
  toggleProps: () => showProps(document.body.classList.contains("noprops")),
  help: () => toggleHelp(),
  toc: () => insertToc(null),
  autoHelp: el => toggleAutoHelp(el),
  togglePanel: el => {
    const hidden = document.body.classList.toggle("nopanel");
    el.setAttribute("aria-pressed", String(!hidden));
    requestAnimationFrame(() => workspace.refresh());
  },
  undo,
  redo,
  toolSelect: () => sel.setTool("select"),
  toolText: () => sel.setTool(sel.tool === "text" ? "select" : "text"),
  toolConnector: () => sel.setTool(sel.tool === "connector" ? "select" : "connector"),
  toolState: () => sel.setTool(sel.tool === "state" ? "select" : "state"),
  insertMenu: el => openInsertMenu(el),
  documentMenu: el => openDocumentMenu(el),
  zoomMenu: el => openZoomMenu(el),
  fonts: () => openFonts(),
  updateAll: () => updateComponents(),
  verilogSyncAll: () => { if (sync.doc) syncVerilog(staleBlocks(sync.doc).map(o => o.id)); },
  verilogShow: () => {
    const o = sync.doc ? staleBlocks(sync.doc)[0] : undefined;
    if (!o) return;
    sel.select([o.id]);
    workspace.scrollToPage(o.page);
  },
  shapes: el => openShapeMenu(el),
  blocks: el => openBlockMenu(el),
  pageSetup: el => { const p = currentPage(); if (p) openPageSetup(el, p.id, setupCtx); },
  grid: el => openGrid(el, gridCtx),
  zoomIn: () => stepZoom(1),
  zoomOut: () => stepZoom(-1),
  zoomReset: () => setZoom(1),
  fitPage: () => fit("page"),
  fitWidth: () => fit("width"),
  prevPage: () => goRelative(-1),
  nextPage: () => goRelative(1),
  exportPdf,
  repair: () => { sync.repair(); },
  treeWindow: () => { const o = sync.doc?.objects[sel.ids[0] ?? ""]; if (o) editFileTree(o); },
  viewJson: () => { closeEditor(true); sync.flush(); vscode.postMessage({ type: "command", command: "viewJson" }); }
};

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  document.addEventListener("click", e => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-a]");
    const a = el?.dataset.a;
    if (el && a && actions[a] && !(el as HTMLButtonElement).disabled) actions[a](el);
  });
  $<HTMLInputElement>("#pgnum").addEventListener("change", e => {
    const doc = sync.doc, n = (e.target as HTMLInputElement).valueAsNumber;
    const pages = doc ? contentPages(doc) : [];
    const p = pages[Math.max(0, Math.min(pages.length - 1, Math.round(n) - 1))];
    if (p) workspace.scrollToPage(p.id);
  });
  $<HTMLInputElement>("#pgnum").addEventListener("keydown", e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); });
}
