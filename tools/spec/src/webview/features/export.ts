import { openExportDialog } from "../dialogs/exportDialog.ts";
import { $, currentPage, sel, sync, vscode } from "../app/context.ts";
import { closeEditor } from "./text.ts";

/** Fenêtre d'export (PDF, SVG, PNG, JSON) : l'hôte produit les fichiers. */

/** Fenêtre d'export : PDF, SVG, PNG (page, document, sélection), JSON. L'hôte produit les fichiers. */
export function exportPdf(): void {
  closeEditor(true);
  openExportDialog($('[data-a="exportPdf"]'), sel.ids.length > 0, c => {
    sync.flush(); // l'hôte exporte le texte enregistré : la dernière modification d'abord
    if (c.format === "pdf") vscode.postMessage({ type: "export", format: "pdf" });
    else if (c.format === "json") vscode.postMessage({ type: "exportJson" });
    else vscode.postMessage({
      type: "exportImage", format: c.format, scope: c.scope, pageId: currentPage()?.id, ids: c.scope === "selection" ? [...sel.ids] : undefined,
      textMode: c.textMode, dpi: c.dpi, transparent: c.transparent
    });
  });
}
