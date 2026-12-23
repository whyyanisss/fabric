import { openExportDialog } from "../dialogs/exportDialog.ts";
import { contentPages } from "../../core/docs/docfields.ts";
import { parsePages } from "../../core/docs/objects.ts";
import type { MenuItem } from "../dialogs/menu.ts";
import { $, currentPage, flash, sel, sync, vscode } from "../app/context.ts";
import { copyMarkdown } from "./notes.ts";
import { closeEditor } from "./text.ts";

/** Fenêtre d'export (PDF, SVG, PNG, JSON) : l'hôte produit les fichiers. */

/** Fenêtre d'export : PDF (document ou cahier du dossier), SVG, PNG, JSON : l'hôte produit les fichiers ; Markdown : copié. */
export function exportPdf(): void {
  closeEditor(true);
  const count = sync.doc ? contentPages(sync.doc).length : 1;
  openExportDialog($('[data-a="exportPdf"]'), sel.ids.length > 0, count, c => {
    sync.flush(); // l'hôte exporte le texte enregistré : la dernière modification d'abord
    if (c.format === "md") void copyMarkdown();
    else if (c.format === "pdf" && c.book) vscode.postMessage({ type: "exportNotebook" });
    else if (c.format === "pdf") vscode.postMessage({ type: "export", format: "pdf", ...(c.pages.trim() ? { pages: parsePages(c.pages, count)! } : {}) });
    else if (c.format === "json") vscode.postMessage({ type: "exportJson" });
    else vscode.postMessage({
      type: "exportImage", format: c.format, scope: c.scope, pageId: currentPage()?.id, ids: c.scope === "selection" ? [...sel.ids] : undefined,
      textMode: c.textMode, dpi: c.dpi, transparent: c.transparent
    });
  });
}

/* ---------- Sélection (menu du clic droit) ---------- */

let awaited: ((data: string | null) => void) | null = null;

/** Réponse de l'hôte à une demande de copie. */
export function onClipboardImage(data: string | null): void {
  awaited?.(data);
  awaited = null;
}

function askSelection(format: "png" | "svg", more: { transparent?: boolean; copy?: boolean } = {}): void {
  sync.flush();
  vscode.postMessage({ type: "exportImage", format, scope: "selection", pageId: currentPage()?.id, ids: [...sel.ids], textMode: "paths", dpi: 200, ...more });
}

/** Met la sélection dans le presse-papiers, en image. */
export function copySelectionImage(): void {
  closeEditor(true);
  // L'écriture est lancée tout de suite (pendant le clic, sinon le navigateur la refuse) ; l'image arrive ensuite.
  const png = new Promise<Blob>((resolve, reject) => {
    awaited = data => (data ? resolve(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: "image/png" })) : reject(new Error("rendu impossible")));
  });
  Promise.resolve()
    .then(() => navigator.clipboard.write([new ClipboardItem({ "image/png": png })]))
    .then(() => flash("Image copiée."), e => flash(`Copie impossible — ${(e as Error).message}`));
  askSelection("png", { copy: true });
}

export const selectionImageItems = (): MenuItem[] => [
  { label: "Copier comme image", hint: "PNG", run: copySelectionImage },
  {
    label: "Exporter la sélection", run: () => {}, items: [
      { label: "PNG…", run: () => askSelection("png") },
      { label: "PNG à fond transparent…", run: () => askSelection("png", { transparent: true }) },
      { label: "SVG…", run: () => askSelection("svg") }
    ]
  }
];
