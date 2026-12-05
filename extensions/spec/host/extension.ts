import * as vscode from "vscode";
import { SpecEditorProvider, VIEW_TYPE, openAsText } from "./editorProvider.ts";
import { createDocument, serializeDocument, type SpecDocument } from "../../../tools/spec/src/core/model/index.ts";
import { LibraryService } from "./library.ts";
import { DOCUMENT_TEMPLATES } from "../../../tools/spec/src/core/library/docTemplates.ts";
import { readFontBytes } from "../../../tools/spec/src/export/fontFiles.ts";
import { loadExporter } from "./loadExporter.ts";
import * as path from "node:path";

const SUFFIX = ".spec.json";

export function activate(context: vscode.ExtensionContext): void {
  const library = new LibraryService(context);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new SpecEditorProvider(context, library), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false
    }),
    vscode.commands.registerCommand("spec.undo", () => SpecEditorProvider.history("undo")),
    vscode.commands.registerCommand("spec.redo", () => SpecEditorProvider.history("redo")),
    vscode.commands.registerCommand("spec.new", (arg?: unknown) => newDocument(arg)),
    vscode.commands.registerCommand("spec.newFromTemplate", async (arg?: unknown) => {
      const pick = await vscode.window.showQuickPick(DOCUMENT_TEMPLATES.map(t => ({ label: t.label, description: t.description, id: t.id })), { title: "SPEC : nouveau document depuis un modèle" });
      if (!pick) return;
      const fonts = loadExporter(context.extensionPath).metricsFromBytes(readFontBytes(path.join(context.extensionPath, "media", "fonts")));
      const tpl = DOCUMENT_TEMPLATES.find(t => t.id === pick.id)!;
      await newDocument(arg, title => tpl.build(title, fonts), tpl.fileName);
    }),
    vscode.commands.registerCommand("spec.openLibrary", async () => {
      const uri = library.personalUri;
      try { await vscode.workspace.fs.stat(uri); } catch {
        void vscode.window.showInformationMessage("SPEC : la bibliothèque personnelle est vide. Sélectionne des objets, clic droit ▸ « Créer un composant ».");
        return;
      }
      await vscode.window.showTextDocument(uri);
    }),
    vscode.commands.registerCommand("spec.viewJson", async (arg?: unknown) => {
      const uri = arg instanceof vscode.Uri ? arg : activeSpecUri();
      if (uri) await openAsText(uri);
    })
  );
}

export function deactivate(): void {}

/** Uri du document SPEC de l'onglet actif, s'il y en a un. */
function activeSpecUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputCustom && input.viewType === VIEW_TYPE ? input.uri : undefined;
}

/** Crée `<nom>.spec.json` (dossier cliqué dans l'explorateur, sinon premier dossier ouvert) et l'ouvre. */
async function newDocument(arg?: unknown, build: (title: string) => SpecDocument = title => createDocument(title), suggested = "document"): Promise<void> {
  const folder = arg instanceof vscode.Uri ? arg : vscode.workspace.workspaceFolders?.[0]?.uri;
  let target: vscode.Uri | undefined;
  if (folder) {
    const name = await vscode.window.showInputBox({
      title: "SPEC : nouveau document",
      prompt: `Nom du fichier (dans ${vscode.workspace.asRelativePath(folder)})`,
      value: suggested,
      validateInput: v => (/^[^\\/:*?"<>|]+$/.test(v.trim()) ? null : "Nom de fichier invalide")
    });
    if (!name) return;
    const base = name.trim().replace(/\.spec\.json$/i, "").replace(/\.json$/i, "");
    target = vscode.Uri.joinPath(folder, base + SUFFIX);
    if (await exists(target)) {
      void vscode.window.showErrorMessage(`SPEC : ${base + SUFFIX} existe déjà.`);
      return;
    }
  } else {
    target = await vscode.window.showSaveDialog({ filters: { "Document SPEC": ["spec.json"] }, saveLabel: "Créer" });
    if (!target) return;
    if (!target.path.endsWith(SUFFIX)) target = target.with({ path: target.path.replace(/(\.spec)?(\.json)?$/i, SUFFIX) });
  }
  const title = target.path.split("/").pop()!.slice(0, -SUFFIX.length);
  await vscode.workspace.fs.writeFile(target, Buffer.from(serializeDocument(build(title)), "utf8"));
  await vscode.commands.executeCommand("vscode.openWith", target, VIEW_TYPE);
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}
