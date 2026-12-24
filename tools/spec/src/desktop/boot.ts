import { createDocument, serializeDocument } from "../core/model/document.ts";
import { DOCUMENT_TEMPLATES } from "../core/library/docTemplates.ts";
import type { WebviewMessage } from "../shared/protocol.ts";
import { addRecent, fs, listTools, newPath, openDialog, openTool, path, platform, ui, win } from "../../../../sdk/index.ts";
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

/** Crée un document (vide, ou depuis le modèle choisi dans le lanceur) dans le dossier de données, sans rien demander. */
async function createNew(templateId: string, name: string | null, dir: string | null): Promise<string> {
  const tpl = DOCUMENT_TEMPLATES.find(t => t.id === templateId);
  const target = await newPath("spec", name ?? tpl?.fileName ?? "document", SUFFIX, dir);
  const title = path.basename(target).replace(/(\.spec)?\.json$/i, "");
  const doc = tpl ? tpl.build(title, await (await import("./exports.ts")).plexMetrics()) : createDocument(title);
  await fs.writeText(target, serializeDocument(doc));
  return target;
}

async function boot(): Promise<void> {
  const q = new URLSearchParams(location.search);
  let file = q.get("file");
  if (!file) {
    file = await createNew(q.get("template") ?? "", q.get("name"), q.get("dir"));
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
  document.body.dataset.pdf = "";
  if (await platform.phone.available()) document.body.dataset.phone = "";

  host.receiveSlides();
  await import("../webview/main.ts");
  const { commitPending, commitTyping } = await import("../webview/features/pending.ts");
  const { setCourseFiles } = await import("../webview/features/text.ts");
  setCourseFiles((await import("./courseFiles.ts")).courseFiles(file));
  host.flush = commitPending;
  host.flushTyping = commitTyping;
  // Texte et code en cours de saisie : ils n'entrent dans le document qu'à l'enregistrement, la frappe le déclenche.
  addEventListener("input", () => host.autosave.touch(), true);
  addEventListener("blur", () => void host.autosave.run());

  // Raccourcis de fenêtre (VS Code les fournissait). Capture : prioritaires sur l'éditeur.
  addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    const run = (fn: () => unknown) => { e.preventDefault(); e.stopPropagation(); void fn(); };
    if (k === "s" && e.shiftKey) run(() => host.saveAs());
    else if (k === "s") run(() => host.save());
    else if (k === "j" && !e.shiftKey && !document.querySelector("dialog[open],.fx-modal")) run(() => host.wall());
    else if (k === "w") run(async () => { if (await host.confirmClose()) await win.close(); });
    else if (k === "n" && !e.shiftKey) run(() => openSpec({ action: "new", dir: host.dir }));
    else if (k === "o") run(async () => {
      const f = await openDialog({ defaultPath: host.dir, filters: [{ name: "Document SPEC", extensions: ["json"] }] });
      if (f) await openSpec({ file: f });
    });
  }, true);

  const wall = document.createElement("button");
  wall.className = "stb";
  wall.textContent = "mur du cours";
  wall.title = "Pages du cours, comme je les ai laissées (Ctrl+J)";
  wall.onclick = () => void host.wall();
  document.getElementById("st-back")?.after(wall);
  addEventListener("fabric:commands", e => { (e as CustomEvent<{ name: string; detail: string; run: () => void }[]>).detail.push({ name: "mur du cours", detail: "Ctrl+J", run: () => void host.wall() }); });

  await win.guardClose(() => host.confirmClose());
}

async function openSpec(p: { file?: string; action?: string; dir?: string }): Promise<void> {
  const tool = (await listTools()).find(t => t.id === "spec");
  if (tool) await openTool(tool, p);
}

boot().catch(e => {
  console.error("[spec]", e);
  void ui.alertBox("SPEC n'a pas pu démarrer", String((e as Error).stack ?? e));
});
