import { createDocument, serializeDocument } from "../core/model/document.ts";
import { DOCUMENT_TEMPLATES } from "../core/library/docTemplates.ts";
import type { WebviewMessage } from "../shared/protocol.ts";
import { addRecent, fs, listTools, openDialog, openTool, path, saveDialog, ui, win } from "../../../../sdk/index.ts";
import { packFonts, plexBytes } from "./fonts.ts";
import { SpecHost } from "./host.ts";

/**
 * Point d'entrée de la fenêtre SPEC dans Fabric.
 *   ?file=<chemin>    ouvre un document
 *   ?action=new       crée un document vide (choix de l'emplacement)
 *   ?action=template  crée un document depuis un modèle
 * Puis prépare ce que la page de l'extension VS Code contenait (polices inlinées, `acquireVsCodeApi`) et charge
 * l'interface d'édition existante (src/webview/main.ts), sans la modifier.
 */

declare const __SPEC_VERSION__: string;
const SUFFIX = ".spec.json";

/** Crée un document (vide ou depuis un modèle) ; renvoie son chemin, ou null si l'utilisateur annule. */
async function createNew(action: string): Promise<string | null> {
  let tpl: (typeof DOCUMENT_TEMPLATES)[number] | undefined;
  if (action === "template") {
    const id = await ui.pick({ title: "Nouveau document depuis un modèle", items: DOCUMENT_TEMPLATES.map(t => ({ id: t.id, label: t.label, description: t.description })) });
    tpl = DOCUMENT_TEMPLATES.find(t => t.id === id);
    if (!tpl) return null;
  }
  let target = await saveDialog({ title: "Nouveau document SPEC", defaultPath: `${tpl?.fileName ?? "document"}${SUFFIX}`, filters: [{ name: "Document SPEC", extensions: ["json"] }] });
  if (!target) return null;
  if (!target.toLowerCase().endsWith(SUFFIX)) target = target.replace(/(\.spec)?(\.json)?$/i, SUFFIX);
  const title = path.basename(target).slice(0, -SUFFIX.length);
  const doc = tpl ? tpl.build(title, await (await import("./exports.ts")).plexMetrics()) : createDocument(title);
  await fs.writeText(target, serializeDocument(doc));
  return target;
}

async function boot(): Promise<void> {
  const q = new URLSearchParams(location.search);
  let file = q.get("file");
  if (!file) {
    file = await createNew(q.get("action") ?? "new");
    if (!file) { await win.close(); return; }
    history.replaceState(null, "", `?file=${encodeURIComponent(file)}`);
  }

  let text: string;
  try { text = await fs.readText(file); }
  catch (e) {
    await ui.alertBox("Ouverture impossible", (e as Error).message ?? String(e));
    await win.close();
    return;
  }
  addRecent(file, "spec");

  const host = new SpecHost(file, text);
  (globalThis as unknown as { acquireVsCodeApi: () => { postMessage(m: WebviewMessage): void } }).acquireVsCodeApi =
    () => ({ postMessage: m => host.receive(m) });

  // Polices embarquées dans la page, comme le faisait l'extension (même format : fontLoader.ts).
  const fontData = document.createElement("script");
  fontData.type = "application/json";
  fontData.id = "spec-fonts";
  fontData.textContent = JSON.stringify(packFonts(await plexBytes()));
  document.body.append(fontData);
  document.body.dataset.version = __SPEC_VERSION__;

  await import("../webview/main.ts");
  const { sync } = await import("../webview/app/context.ts");
  host.flush = () => sync.flush();

  // Raccourcis de fenêtre (VS Code les fournissait). Capture : prioritaires sur l'éditeur.
  addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    const run = (fn: () => unknown) => { e.preventDefault(); e.stopPropagation(); void fn(); };
    if (k === "s" && e.shiftKey) run(() => host.saveAs());
    else if (k === "s") run(() => host.save());
    else if (k === "w") run(async () => { if (await host.confirmClose()) await win.close(); });
    else if (k === "n" && !e.shiftKey) run(() => openSpec({ action: "new" }));
    else if (k === "o") run(async () => {
      const f = await openDialog({ defaultPath: host.dir, filters: [{ name: "Document SPEC", extensions: ["json"] }] });
      if (typeof f === "string") await openSpec({ file: f });
    });
  }, true);

  await win.guardClose(() => host.confirmClose());
}

async function openSpec(p: { file?: string; action?: string }): Promise<void> {
  const tool = (await listTools()).find(t => t.id === "spec");
  if (tool) await openTool(tool, p);
}

boot().catch(e => {
  console.error("[spec]", e);
  void ui.alertBox("SPEC n'a pas pu démarrer", String((e as Error).stack ?? e));
});
