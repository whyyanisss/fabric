import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { buildHtml } from "./html.ts";
import { extOf, isImageMime } from "../../../tools/spec/src/core/images/image.ts";

/** URL data: d'une image du document (chemin relatif), ou null si le fichier est introuvable. */
function assetDataUrl(docDir: string, rel: string): string | null {
  try {
    const ext = path.extname(rel).toLowerCase();
    const mime = ext === ".svg" ? "image/svg+xml" : ext === ".png" ? "image/png" : "image/jpeg";
    return `data:${mime};base64,${fs.readFileSync(path.resolve(docDir, rel)).toString("base64")}`;
  } catch { return null; }
}
import type { HostMessage, WebviewMessage } from "../../../tools/spec/src/shared/protocol.ts";
import { parseDocument } from "../../../tools/spec/src/core/model/document.ts";
import { ALL_FAMILIES, DEFAULT_FAMILIES, FONT_KEYS, docFamilies, familiesKey, type FontKey, type FontPayload } from "../../../tools/spec/src/core/text/fonts.ts";
import { familyBytes, scanFonts, systemFontDirs, type FamilyInfo } from "../../../tools/spec/src/export/fontScan.ts";
import type { SpecDocument } from "../../../tools/spec/src/core/model/types.ts";
import type { Defaults } from "../../../tools/spec/src/core/model/defaults.ts";
import { packFonts, readFontBytes } from "../../../tools/spec/src/export/fontFiles.ts";
import type { SvgOptions } from "../../../tools/spec/src/export/svg.ts";
import type { FontSet } from "../../../tools/spec/src/core/text/fonts.ts";
import { loadExporter, type Exporter } from "./loadExporter.ts";
import { leftoverStart } from "../../../tools/spec/src/core/model/leftover.ts";
import type { LibraryService } from "./library.ts";

export const VIEW_TYPE = "spec.editor";

/** Numéro de ligne plus grand que tout document : « jusqu'à la fin ». */
const END = 1_000_000_000;

/** Suppression du reste qui suit le document JSON, ou null s'il n'y en a pas. */
function leftoverEdit(document: vscode.TextDocument): vscode.TextEdit | null {
  const start = leftoverStart(document.getText());
  return start === null ? null : vscode.TextEdit.delete(new vscode.Range(document.positionAt(start), new vscode.Position(END, 0)));
}
/** Styles par défaut (tous documents) dans l'état global de l'extension. */
const DEFAULTS_KEY = "spec.defaults";

/** Polices lues une seule fois par session : octets (export PDF) et base64 (webview). */
let fontCache: { bytes: Record<FontKey, Uint8Array>; payload: FontPayload } | null = null;
function fonts(extensionPath: string) {
  if (!fontCache) {
    const bytes = readFontBytes(path.join(extensionPath, "media", "fonts"));
    fontCache = { bytes, payload: packFonts(bytes) };
  }
  return fontCache;
}

/** Index des polices de la machine (+ dossier `fonts/` du document), relu au plus toutes les 30 s. */
let systemIndex: { at: number; fams: Map<string, FamilyInfo> } | null = null;
function fontIndex(docDir: string): Map<string, FamilyInfo> {
  if (!systemIndex || Date.now() - systemIndex.at > 30_000) systemIndex = { at: Date.now(), fams: scanFonts(systemFontDirs()) };
  const local = scanFonts([path.join(docDir, "fonts")]);
  if (!local.size) return systemIndex.fams;
  const all = new Map(systemIndex.fams);
  for (const [k, v] of local) all.set(k, v); // le dossier du document l'emporte
  return all;
}

/**
 * Octets des polices d'un document : polices embarquées, remplacées famille par famille par celles qu'il choisit.
 * `missing` : familles demandées mais introuvables sur cette machine (la police embarquée est utilisée à leur place).
 */
export function documentFonts(extensionPath: string, doc: SpecDocument, docDir: string): { bytes: Record<FontKey, Uint8Array>; missing: string[]; key: string } {
  const fam = docFamilies(doc), bytes = { ...fonts(extensionPath).bytes }, missing: string[] = [];
  for (const k of ALL_FAMILIES) {
    if (fam[k] === DEFAULT_FAMILIES[k]) continue;
    const b = familyBytes(fontIndex(docDir).get(fam[k].toLowerCase()), k);
    if (b) Object.assign(bytes, b); else missing.push(fam[k]);
  }
  return { bytes, missing, key: familiesKey(fam) };
}

/**
 * Éditeur personnalisé sur `*.spec.json`. Le TextDocument de VS Code est la source de vérité :
 * - la webview envoie le texte complet après chaque modification (regroupée) → remplacement intégral ;
 * - toute modification externe (éditeur texte, git, Annuler de VS Code) est renvoyée à la webview.
 */
export class SpecEditorProvider implements vscode.CustomTextEditorProvider {
  private readonly context: vscode.ExtensionContext;
  private readonly library: LibraryService;
  /** Import et surveillance des sources Verilog, par document ouvert (J13). */
  /** Éditeurs ouverts : Annuler / Rétablir est envoyé à celui qui est actif. */
  private static readonly panels = new Set<vscode.WebviewPanel>();
  private readonly sourceHandlers = new Map<string, (msg: Extract<WebviewMessage, { type: "pickVerilog" | "readSources" }>) => Promise<void>>();

  constructor(context: vscode.ExtensionContext, library: LibraryService) {
    this.context = context;
    this.library = library;
  }

  /**
   * Ctrl+Z / Ctrl+Y dans un éditeur SPEC (raccourcis de l'extension, prioritaires sur ceux de VS Code) : l'historique
   * est celui de la webview. Sans cela, VS Code annulait EN PLUS sa dernière écriture du fichier JSON, ce qui
   * rechargeait le document, vidait l'historique de SPEC et faisait revenir à un état bien plus ancien.
   */
  static history(dir: "undo" | "redo"): void {
    for (const p of SpecEditorProvider.panels) if (p.active) void p.webview.postMessage({ type: dir } satisfies HostMessage);
  }

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    SpecEditorProvider.panels.add(panel);
    const dist = vscode.Uri.joinPath(this.context.extensionUri, "dist");
    const media = vscode.Uri.joinPath(this.context.extensionUri, "media");
    panel.webview.options = { enableScripts: true, localResourceRoots: [dist, media] };
    panel.webview.html = this.html(panel.webview, dist, media);

    let applying = false;
    let lastApplied: string | null = null;
    let queue: Promise<void> = Promise.resolve();
    const post = (m: HostMessage) => panel.webview.postMessage(m);
    const load = () => post({ type: "load", text: document.getText(), fileName: path.basename(document.uri.fsPath) });

    const applyText = async (text: string) => {
      if (text === document.getText()) return;
      applying = true;
      try {
        const edit = new vscode.WorkspaceEdit();
        // Fin volontairement au-delà du document : VS Code la ramène à la vraie fin au moment d'écrire, même si la
        // copie vue par l'extension est en retard (sinon la fin de l'ancien texte pouvait rester après le nouveau).
        edit.replace(document.uri, new vscode.Range(0, 0, END, 0), text);
        if (await vscode.workspace.applyEdit(edit)) lastApplied = text;
        // Vérification : s'il reste tout de même quelque chose après le document, on le retire.
        const trim = leftoverEdit(document);
        if (trim) {
          const fix = new vscode.WorkspaceEdit();
          fix.set(document.uri, [trim]);
          await vscode.workspace.applyEdit(fix);
          lastApplied = document.getText();
        }
      } finally {
        applying = false;
      }
    };

    const handle = async (msg: WebviewMessage) => {
      switch (msg.type) {
        case "ready":
          load();
          void post({ type: "defaults", defaults: this.context.globalState.get<Defaults>(DEFAULTS_KEY) ?? {} });
          void post({ type: "library", libraries: await this.library.all() });
          break;
        case "setDefault": {
          const cur = { ...(this.context.globalState.get<Defaults>(DEFAULTS_KEY) ?? {}) };
          if (msg.value) cur[msg.key] = msg.value; else delete cur[msg.key];
          await this.context.globalState.update(DEFAULTS_KEY, cur);
          for (const p of SpecEditorProvider.panels) if (p !== panel) void p.webview.postMessage({ type: "defaults", defaults: cur } satisfies HostMessage);
          break;
        }
        case "removeComponent": {
          const { scope } = msg, removed = await this.library.remove(scope, msg.id);
          if (removed.length) void vscode.window.showInformationMessage(`SPEC : composant « ${removed[0]!.name} » supprimé.`, "Annuler").then(async a => { if (a) for (const def of removed) await this.library.save(scope, def); });
          break;
        }
        case "saveComponent": {
          const uri = await this.library.save(msg.scope, msg.def);
          if (uri) void vscode.window.showInformationMessage(`SPEC : composant « ${msg.def.name} » (v${msg.def.version}) enregistré dans la bibliothèque ${msg.scope === "personal" ? "personnelle" : "de l'espace de travail"}.`);
          break;
        }
        case "edit":
          await applyText(msg.text);
          break;
        case "needMath":
          try { void post({ type: "mathCode", code: fs.readFileSync(path.join(this.context.extensionPath, "dist", "mathjax.js"), "utf8") }); }
          catch (e) { void vscode.window.showErrorMessage(`SPEC : MathJax introuvable — ${(e as Error).message}`); }
          break;
        case "saveAsset":
        case "loadAssets":
          await this.assets(document, msg, post);
          break;
        case "pickVerilog":
        case "readSources":
          await this.sourceHandlers.get(document.uri.toString())?.(msg);
          break;
        case "listFonts": {
          const fams = [...fontIndex(path.dirname(document.uri.fsPath)).values()]
            .map(f => ({ name: f.name, mono: f.mono, faces: f.faces.length }))
            .sort((a, b) => a.name.localeCompare(b.name));
          void post({ type: "fontList", families: fams });
          break;
        }
        case "needFonts": {
          const fake = { meta: { fonts: { sans: msg.sans, mono: msg.mono, extra: msg.extra ?? [] } } } as unknown as SpecDocument;
          const r = documentFonts(this.context.extensionPath, fake, path.dirname(document.uri.fsPath));
          void post({ type: "fonts", key: r.key, fonts: packFonts(r.bytes), missing: r.missing });
          if (r.missing.length) void vscode.window.showWarningMessage(`SPEC : police${r.missing.length > 1 ? "s" : ""} introuvable${r.missing.length > 1 ? "s" : ""} sur cette machine : ${r.missing.join(", ")}. IBM Plex est utilisée à la place (le document n'est pas modifié).`);
          break;
        }
        case "locked": {
          const what = {
            "invalid-json": "le fichier n'est pas un JSON valide",
            invalid: "le document ne respecte pas le format SPEC",
            newer: "le document a été créé par une version plus récente de SPEC"
          }[msg.reason];
          const choice = await vscode.window.showErrorMessage(
            `SPEC : ${what}. L'éditeur est verrouillé pour ne rien écraser.`,
            { detail: msg.detail },
            "Ouvrir en texte"
          );
          if (choice) await openAsText(document.uri);
          break;
        }
        case "command":
          if (msg.command === "viewJson") await openAsText(document.uri);
          break;
        case "exportImage":
          if (msg.copy) await this.copyImage(document, msg, post);
          else await this.exportImage(document, msg);
          break;
        case "exportJson":
          await this.exportJson(document);
          break;
        case "export":
          await this.exportPdf(document, msg.pages);
          break;
      }
    };

    // Sources Verilog liées (J13) : relues à la demande et surveillées ; un changement sur le disque est renvoyé.
    const docDir = path.dirname(document.uri.fsPath);
    const watchers = new Map<string, vscode.FileSystemWatcher>();
    const readSource = (file: string): string | null => {
      try { return fs.readFileSync(path.resolve(docDir, file), "utf8"); } catch { return null; }
    };
    const watch = (files: string[]) => {
      for (const [f, w] of watchers) if (!files.includes(f)) { w.dispose(); watchers.delete(f); }
      for (const f of files) {
        if (watchers.has(f)) continue;
        const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(docDir), f));
        const send = () => void post({ type: "sources", texts: { [f]: readSource(f) } });
        w.onDidChange(send); w.onDidCreate(send); w.onDidDelete(send);
        watchers.set(f, w);
      }
    };
    this.sourceHandlers.set(document.uri.toString(), async (msg) => {
      if (msg.type === "pickVerilog") {
        const pick = await vscode.window.showOpenDialog({
          canSelectMany: false, defaultUri: vscode.Uri.file(docDir), openLabel: "Importer",
          filters: { "Verilog / SystemVerilog": ["v", "sv", "vh", "svh"] }
        });
        if (!pick?.[0]) return;
        const rel = path.relative(docDir, pick[0].fsPath).split(path.sep).join("/");
        void post({ type: "verilogFile", file: rel, text: fs.readFileSync(pick[0].fsPath, "utf8") });
      } else if (msg.type === "readSources") {
        // Seulement des fichiers Verilog : un document ne fait pas lire n'importe quel fichier de la machine.
        const files = [...new Set(msg.files)].filter(f => /\.(s?v|s?vh)$/i.test(f)).slice(0, 200);
        watch(files);
        void post({ type: "sources", texts: Object.fromEntries(files.map(f => [f, readSource(f)])) });
      }
    });

    const subs = [
      // Dernier filet : un document suivi d'un reste n'atteint jamais le disque.
      vscode.workspace.onWillSaveTextDocument(e => {
        if (e.document.uri.toString() !== document.uri.toString()) return;
        const trim = leftoverEdit(e.document);
        if (trim) e.waitUntil(Promise.resolve([trim]));
      }),
      panel.webview.onDidReceiveMessage((msg: WebviewMessage) => {
        queue = queue.then(() => handle(msg)).catch(e => console.error("[spec]", e));
      }),
      vscode.workspace.onDidChangeTextDocument(e => {
        if (e.document.uri.toString() !== document.uri.toString() || !e.contentChanges.length) return;
        if (applying || document.getText() === lastApplied) return;
        load();
      }),
      this.library.subscribe(libraries => void post({ type: "library", libraries }))
    ];
    panel.onDidDispose(() => {
      SpecEditorProvider.panels.delete(panel);
      subs.forEach(s => s.dispose());
      for (const w of watchers.values()) w.dispose();
      this.sourceHandlers.delete(document.uri.toString());
    });
  }

  /**
   * Images (J15) : rangées dans `<nom>.assets/` à côté du document, nommées par leur empreinte (une image collée
   * deux fois n'est enregistrée qu'une fois). L'affichage reçoit des URL data:.
   */
  private async assets(document: vscode.TextDocument, msg: Extract<WebviewMessage, { type: "saveAsset" | "loadAssets" }>, post: (m: HostMessage) => Thenable<boolean>): Promise<void> {
    const docDir = path.dirname(document.uri.fsPath);
    if (msg.type === "loadAssets") {
      const data: Record<string, string | null> = {};
      for (const p of msg.paths) data[p] = assetDataUrl(docDir, p);
      void post({ type: "assetData", data });
      return;
    }
    const bytes = Buffer.from(msg.data, "base64"), mime = msg.mime;
    if (!isImageMime(mime)) { void vscode.window.showWarningMessage("SPEC : seules les images PNG, JPEG et SVG sont prises en charge."); return; }
    const hash = createHash("sha1").update(bytes).digest("hex").slice(0, 16);
    const folder = `${path.basename(document.uri.fsPath).replace(/\.spec\.json$/i, "")}.assets`;
    const rel = `${folder}/${hash}.${extOf(mime)}`;
    fs.mkdirSync(path.join(docDir, folder), { recursive: true });
    const abs = path.join(docDir, rel);
    if (!fs.existsSync(abs)) fs.writeFileSync(abs, bytes);
    void post({ type: "assetSaved", req: msg.req, asset: { id: `a_${hash}`, mime, path: rel }, dataUrl: `data:${mime};base64,${bytes.toString("base64")}` });
  }

  /** Métriques et contours des polices d'un document (mise en page, texte converti en tracés), par couple de familles. */
  private layoutFonts = new Map<string, { bytes: Record<FontKey, Uint8Array>; metrics: FontSet; outline: ReturnType<Exporter["outlinesFromBytes"]> }>();
  private get x(): Exporter { return loadExporter(this.context.extensionPath); }
  private layout(doc: SpecDocument, document: vscode.TextDocument) {
    const r = documentFonts(this.context.extensionPath, doc, path.dirname(document.uri.fsPath));
    let l = this.layoutFonts.get(r.key);
    if (!l) {
      l = { bytes: r.bytes, metrics: this.x.metricsFromBytes(r.bytes), outline: this.x.outlinesFromBytes(r.bytes) };
      if (this.layoutFonts.size > 4) this.layoutFonts.clear();
      this.layoutFonts.set(r.key, l);
    }
    return l;
  }

  /** « Copier comme image » : rend la sélection en PNG et le renvoie à la webview, qui écrit le presse-papiers. */
  private async copyImage(document: vscode.TextDocument, msg: Extract<WebviewMessage, { type: "exportImage" }>, post: (m: HostMessage) => Thenable<boolean>): Promise<void> {
    let data: string | null = null;
    try {
      const r = parseDocument(document.getText());
      if (r.status === "ok") {
        const { metrics, outline } = this.layout(r.doc, document);
        const docDir = path.dirname(document.uri.fsPath);
        const assetHref = (id: string) => { const a = r.doc.assets[id]; return a ? assetDataUrl(docDir, a.path) : null; };
        const svg = this.x.selectionSvg(r.doc, msg.ids ?? [], metrics, { textMode: "paths", outline, background: "#FFFFFF", assetHref });
        if (svg) {
          await this.x.initPng(fs.readFileSync(path.join(this.context.extensionPath, "dist", "resvg.wasm")));
          data = Buffer.from((await this.x.svgToPng(svg, msg.dpi ?? 200, "#FFFFFF")).png).toString("base64");
        }
      }
    } catch (e) {
      console.error("[spec]", e);
    }
    void post({ type: "clipboardImage", data });
  }

  /**
   * Export SVG / PNG : page, sélection, ou toutes les pages (un fichier par page, suffixe -p1, -p2…).
   * PNG : rendu du SVG « tracés » par resvg — aucune police système, rendu identique partout.
   */
  private async exportImage(document: vscode.TextDocument, msg: Extract<WebviewMessage, { type: "exportImage" }>): Promise<void> {
    const r = parseDocument(document.getText());
    if (r.status !== "ok") { void vscode.window.showErrorMessage("SPEC : export impossible, le document n'est pas lisible."); return; }
    const doc = r.doc, { metrics, outline, bytes: fb } = this.layout(r.doc, document);
    const png = msg.format === "png";
    const docDir = path.dirname(document.uri.fsPath);
    const assetHref = (id: string) => { const a = doc.assets[id]; return a ? assetDataUrl(docDir, a.path) : null; };
    const opts: SvgOptions = png || msg.textMode === "paths"
      ? { textMode: "paths", outline, background: png && msg.transparent ? null : "#FFFFFF", assetHref }
      : { textMode: "text", fontData: Object.fromEntries(FONT_KEYS.map(k => [k, Buffer.from(fb[k]).toString("base64")])) as SvgOptions["fontData"], background: "#FFFFFF", assetHref };
    const jobs: { svg: string; suffix: string }[] = [];
    if (msg.scope === "selection" && msg.ids?.length) {
      const svg = this.x.selectionSvg(doc, msg.ids, metrics, opts);
      if (svg) jobs.push({ svg, suffix: "-selection" });
    } else {
      const pages = msg.scope === "page" ? doc.pages.filter(p => p.id === msg.pageId) : doc.pages.filter(p => p.kind !== "master");
      pages.forEach(p => jobs.push({ svg: this.x.pageSvg(doc, p, metrics, opts), suffix: doc.pages.length > 1 || msg.scope === "page" ? `-p${doc.pages.indexOf(p) + 1}` : "" }));
    }
    if (!jobs.length) { void vscode.window.showWarningMessage("SPEC : rien à exporter."); return; }
    const base = path.basename(document.uri.fsPath).replace(/\.spec\.json$/i, "");
    const ext = png ? "png" : "svg";
    const first = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(path.dirname(document.uri.fsPath), `${base}${jobs[0]!.suffix}.${ext}`)),
      filters: png ? { PNG: ["png"] } : { SVG: ["svg"] }, saveLabel: "Exporter"
    });
    if (!first) return;
    try {
      if (png) await this.x.initPng(fs.readFileSync(path.join(this.context.extensionPath, "dist", "resvg.wasm")));
      // Plusieurs pages : même dossier, même nom de base que le fichier choisi, suffixe de page.
      const stem = first.fsPath.replace(new RegExp(`(${jobs[0]!.suffix.replace(/[-]/g, "\\-")})?\\.${ext}$`, "i"), "");
      const written: vscode.Uri[] = [];
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `SPEC : export ${ext.toUpperCase()}…` }, async () => {
        for (const j of jobs) {
          const target = jobs.length === 1 ? first : vscode.Uri.file(`${stem}${j.suffix}.${ext}`);
          const bytes = png ? (await this.x.svgToPng(j.svg, msg.dpi ?? 150, msg.transparent ? null : "#FFFFFF")).png : Buffer.from(j.svg, "utf8");
          await vscode.workspace.fs.writeFile(target, bytes);
          written.push(target);
        }
      });
      const open = await vscode.window.showInformationMessage(`SPEC : ${written.length} fichier${written.length > 1 ? "s" : ""} ${ext.toUpperCase()} exporté${written.length > 1 ? "s" : ""}.`, "Ouvrir");
      if (open) await vscode.env.openExternal(written[0]!);
    } catch (e) {
      void vscode.window.showErrorMessage(`SPEC : échec de l'export ${ext.toUpperCase()} — ${(e as Error).message}`);
    }
  }

  /** Copie du document source (définitions de composants déjà embarquées : le fichier est autonome). */
  private async exportJson(document: vscode.TextDocument): Promise<void> {
    const base = path.basename(document.uri.fsPath).replace(/\.spec\.json$/i, "");
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(path.dirname(document.uri.fsPath), `${base}-export.spec.json`)), filters: { "Document SPEC": ["json"] }, saveLabel: "Exporter"
    });
    if (!target) return;
    await vscode.workspace.fs.writeFile(target, Buffer.from(document.getText(), "utf8"));
    void vscode.window.showInformationMessage(`SPEC : ${path.basename(target.fsPath)} exporté.`);
  }

  /** Export PDF du document tel qu'il est dans VS Code (y compris les modifications non enregistrées). */
  private async exportPdf(document: vscode.TextDocument, pages?: number[]): Promise<void> {
    const r = parseDocument(document.getText());
    if (r.status !== "ok") {
      void vscode.window.showErrorMessage("SPEC : export impossible, le document n'est pas lisible.");
      return;
    }
    const base = path.basename(document.uri.fsPath).replace(/\.spec\.json$/i, "");
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(path.dirname(document.uri.fsPath), `${base}.pdf`)),
      filters: { PDF: ["pdf"] },
      saveLabel: "Exporter"
    });
    if (!target) return;
    try {
      const bytes = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "SPEC : export PDF…" },
        async () => {
          const docDir = path.dirname(document.uri.fsPath);
          await this.x.initPng(fs.readFileSync(path.join(this.context.extensionPath, "dist", "resvg.wasm")));
          return this.x.exportPdf(r.doc, this.layout(r.doc, document).bytes, {
            ...(pages ? { pages } : {}),
            asset: id => { const a = r.doc.assets[id]; try { return a ? { bytes: new Uint8Array(fs.readFileSync(path.resolve(docDir, a.path))), mime: a.mime } : null; } catch { return null; } },
            rasterizeSvg: (svg, w) => this.x.rasterizeSvgImage(svg, w)
          });
        }
      );
      await vscode.workspace.fs.writeFile(target, bytes);
      const open = await vscode.window.showInformationMessage(`SPEC : ${path.basename(target.fsPath)} exporté.`, "Ouvrir");
      if (open) await vscode.env.openExternal(target);
    } catch (e) {
      void vscode.window.showErrorMessage(`SPEC : échec de l'export PDF — ${(e as Error).message}`);
    }
  }

  private html(webview: vscode.Webview, dist: vscode.Uri, media: vscode.Uri): string {
    const read = (dir: vscode.Uri, f: string) => fs.readFileSync(path.join(dir.fsPath, f), "utf8");
    let inline: { css: string; js: string } | undefined;
    try {
      inline = { css: read(media, "spec.css"), js: read(dist, "webview.js") };
    } catch {
      inline = undefined;
    }
    return buildHtml({
      nonce: randomBytes(16).toString("hex"),
      cspSource: webview.cspSource,
      version: String(this.context.extension.packageJSON.version ?? ""),
      inline,
      fonts: fonts(this.context.extensionPath).payload,
      uris: {
        css: webview.asWebviewUri(vscode.Uri.joinPath(media, "spec.css")).toString(),
        js: webview.asWebviewUri(vscode.Uri.joinPath(dist, "webview.js")).toString()
      }
    });
  }
}

export function openAsText(uri: vscode.Uri): Thenable<unknown> {
  return vscode.commands.executeCommand("vscode.openWith", uri, "default");
}
