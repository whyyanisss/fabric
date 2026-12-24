import type { HostMessage, WebviewMessage } from "../shared/protocol.ts";
import { parseDocument } from "../core/model/document.ts";
import { extOf, isImageMime } from "../core/images/image.ts";
import { PDF_MIME } from "../core/images/pdfPage.ts";
import type { SpecDocument } from "../core/model/types.ts";
import {
  addRecent, bus, files, fs, fromBase64, keepVersion, listTools, openDialog, openTool, path, recentFiles, toolUrl, saveDialog, sha1Hex, shell, toBase64, ui, watchFiles, win
} from "../../../../sdk/index.ts";
import { take } from "../../../../sdk/slides.ts";
import { firstPdf, fromWall, present, toWall, wallOf } from "../../../../sdk/shuttle.ts";
import { documentFonts, fontIndex, packFonts } from "./fonts.ts";
import { LibraryService } from "./library.ts";
import { receivePhotos } from "./phone.ts";
import { scan, stem } from "../../../../sdk/find.ts";
import { Places, readLink } from "../../../../sdk/places.ts";
import { Autosave } from "../../../../sdk/autosave.ts";
import { readDefaults, watchDefaults, writeDefault } from "./defaults.ts";
import { assetDataUrl, exportImage, exportJson, exportNotebook, exportPdf, type DocRef } from "./exports.ts";

/**
 * Hôte de SPEC dans Fabric : remplace l'extension VS Code (host/editorProvider.ts). L'interface d'édition
 * (src/webview) est inchangée : elle parle toujours par `postMessage` avec le protocole de shared/protocol.ts ;
 * ici, les messages restent dans la même page (pas de processus séparé).
 *
 * Ce que VS Code fournissait et qui est refait ici : le fichier ouvert (texte, état « modifié », enregistrement
 * atomique, Enregistrer sous), la détection des modifications externes, les notifications et boîtes de dialogue.
 * L'annulation est déjà gérée par la webview (core/model/history.ts).
 */
export class SpecHost {
  private file: string;
  private text: string;
  /** Contenu tel qu'il est sur le disque (dernier enregistrement ou chargement). */
  private saved: string;
  /** Contenu en cours d'écriture sur le disque : la surveillance du fichier peut le voir avant la fin de l'écriture. */
  private writing: string | null = null;
  /** Nombre d'écritures commencées : une lecture du disque entamée avant l'une d'elles est dépassée. */
  private started = 0;
  private queue: Promise<void> = Promise.resolve();
  private readonly library: LibraryService;
  /** Sources Verilog liées : chemin relatif (du document) → absolu. */
  private sources = new Map<string, string>();
  /** Images demandées par la webview (relues si l'accès au dossier est accordé plus tard). */
  private readonly assetPaths = new Set<string>();
  private folderOffered = false;
  /** Vide les modifications en attente de la webview (branché après son chargement). */
  flush: () => void = () => {};
  /** La même chose sans déranger la saisie (enregistrement automatique). */
  flushTyping: () => void = () => {};
  readonly autosave = new Autosave(() => this.saveQuietly());
  /** Le fichier a changé ailleurs pendant une modification : à l'utilisateur de choisir, plus d'écriture automatique. */
  private conflict: { close(): void } | null = null;
  /** Une seule écriture à la fois. */
  private writes: Promise<unknown> = Promise.resolve();

  constructor(file: string, text: string) {
    this.file = file;
    this.text = this.saved = text;
    this.library = new LibraryService(this.dir);
    this.library.subscribe(libraries => this.post({ type: "library", libraries }));
    watchDefaults(defaults => this.post({ type: "defaults", defaults }));
    watchFiles(() => [this.file, ...this.sources.values()], changed => void this.onDiskChange(changed));
    void this.updateTitle();
    void keepVersion(file, text, true);
  }

  get dir(): string { return path.dirname(this.file); }
  get name(): string { return path.basename(this.file); }
  get dirty(): boolean { return this.text !== this.saved; }
  private get ref(): DocRef { return { path: this.file, dir: this.dir, text: () => this.text }; }

  /** Hôte → webview : même forme qu'un message VS Code (événement `message` de la fenêtre), toujours asynchrone. */
  post(m: HostMessage): void {
    setTimeout(() => dispatchEvent(new MessageEvent("message", { data: m })), 0);
  }

  /**
   * Webview → hôte. Les messages sont traités un par un, dans l'ordre ; le texte du document, lui, est pris tout de
   * suite : `save()` et `confirmClose()` lisent `text` juste après avoir vidé les modifications en attente.
   */
  receive(msg: WebviewMessage): void {
    if (msg.type === "edit") {
      if (msg.text !== this.text) { this.text = msg.text; void this.updateTitle(); this.autosave.touch(); }
      return;
    }
    this.queue = this.queue.then(() => this.handle(msg)).catch(e => {
      console.error("[spec]", e);
      ui.toast(`Erreur : ${(e as Error).message ?? e}`, { kind: "error" });
    });
  }

  /** Suit un lien : le document cité (retrouvé par son nom s'il a changé de dossier), ou une page web. */
  private async follow(href: string): Promise<void> {
    const l = readLink(href);
    if (!l) { if (/^https?:/i.test(href)) window.open(href, "_blank", "noopener"); return; }
    const root = await files.dataDir(), all = (await scan(fs, root)).filter(f => !f.dir);
    const to = all.find(f => f.rel === l.rel) ?? all.find(f => path.basename(f.path) === l.rel.split("/").at(-1));
    const tool = to && (await listTools()).find(t => t.id === "spec");
    if (!tool) { ui.toast(`« ${stem(l.rel)} » est introuvable.`, { kind: "warn" }); return; }
    await openTool(tool, { file: to.path, at: l.at });
  }

  private readonly places = new Places(fs);

  private async handle(msg: WebviewMessage): Promise<void> {
    switch (msg.type) {
      case "ready":
        this.post({ type: "load", text: this.text, fileName: this.name });
        this.postFileState();
        this.post({ type: "defaults", defaults: await readDefaults() });
        this.post({ type: "library", libraries: await this.library.all() });
        break;
      case "setDefault":
        await writeDefault(msg.key, msg.value);
        break;
      case "saveComponent": {
        const file = await this.library.save(msg.scope, msg.def);
        if (file) ui.toast(`Composant « ${msg.def.name} » (v${msg.def.version}) enregistré dans la bibliothèque ${msg.scope === "personal" ? "personnelle" : "du dossier"}.`, { kind: "ok" });
        break;
      }
      case "removeComponent": {
        const { scope } = msg, removed = await this.library.remove(scope, msg.id);
        if (removed.length) ui.toast(`Composant « ${removed[0]!.name} » supprimé.`, { ms: 12000, actions: [{ label: "Annuler", run: () => void (async () => { for (const def of removed) await this.library.save(scope, def); })().catch(e => ui.toast(`Composant non remis : ${(e as Error).message ?? e}`, { kind: "error" })) }] });
        break;
      }
      case "needMath": {
        const r = await fetch("mathjax.js");
        if (!r.ok) { ui.toast("MathJax introuvable.", { kind: "error" }); break; }
        this.post({ type: "mathCode", code: await r.text() });
        break;
      }
      case "saveAsset":
      case "loadAssets":
        await this.assets(msg);
        break;
      case "importPdf":
        await this.importPdf(msg.name, msg.data);
        break;
      case "pdfText":
        await this.pdfText(msg.path, msg.page);
        break;
      case "phonePhotos":
        // Sans attendre : les messages suivants (enregistrer la photo reçue) passent par la même file.
        void receivePhotos(p => this.post({ type: "photo", ...p }));
        break;
      case "pickVerilog": {
        // Le bloc garde le chemin de la source par rapport au document : il faut voir son dossier.
        if (!(await files.ensureFolder(this.file))) break;
        const pick = await openDialog({ defaultPath: this.dir, filters: [{ name: "Verilog / SystemVerilog", extensions: ["v", "sv", "vh", "svh"] }] });
        if (!pick) break;
        const rel = path.relative(this.dir, pick);
        if (rel.includes("web:")) { ui.toast("Choisis un fichier situé dans le dossier autorisé du document.", { kind: "warn" }); break; }
        this.post({ type: "verilogFile", file: rel, text: await fs.readText(pick) });
        break;
      }
      case "readSources": {
        // Seulement des fichiers Verilog : un document ne fait pas lire n'importe quel fichier de la machine.
        const wanted = [...new Set(msg.files)].filter(f => /\.(s?v|s?vh)$/i.test(f)).slice(0, 200);
        this.sources = new Map(wanted.map(f => [f, path.resolve(this.dir, f)]));
        await this.sendSources();
        if (wanted.length) await this.offerFolder();
        break;
      }
      case "listPlaces": {
        const root = await files.dataDir(), all = (await scan(fs, root)).filter(f => !f.dir && f.path.toLowerCase().endsWith(".spec.json") && path.normalize(f.path) !== path.normalize(this.file));
        const found = await this.places.of(all.map(f => f.path));
        this.post({ type: "places", docs: all.map(f => ({ rel: f.rel, name: stem(f.path), places: found.get(f.path) ?? [] })) });
        break;
      }
      case "follow":
        await this.follow(msg.href);
        break;
      case "listFonts": {
        const fams = [...(await fontIndex(this.dir)).values()]
          .map(f => ({ name: f.name, mono: f.mono, faces: f.faces.length }))
          .sort((a, b) => a.name.localeCompare(b.name));
        this.post({ type: "fontList", families: fams });
        break;
      }
      case "needFonts": {
        const meta = { fonts: { sans: msg.sans, mono: msg.mono, extra: msg.extra ?? [] } } as SpecDocument["meta"];
        const r = await documentFonts({ meta }, this.dir);
        this.post({ type: "fonts", key: r.key, fonts: packFonts(r.bytes), missing: r.missing });
        if (r.missing.length) ui.toast(`Police${r.missing.length > 1 ? "s" : ""} introuvable${r.missing.length > 1 ? "s" : ""} sur cette machine : ${r.missing.join(", ")}. IBM Plex est utilisée à la place (le document n'est pas modifié).`, { kind: "warn" });
        break;
      }
      case "locked": {
        const what = {
          "invalid-json": "Le fichier n'est pas un JSON valide",
          invalid: "Le document ne respecte pas le format SPEC",
          newer: "Le document a été créé par une version plus récente de SPEC"
        }[msg.reason];
        const r = await ui.choose({
          title: "Document verrouillé",
          message: `${what}. L'éditeur est verrouillé pour ne rien écraser.`,
          detail: msg.detail,
          buttons: [{ id: "open", label: "Ouvrir dans l'éditeur du système" }, { id: "ok", label: "OK", primary: true }]
        });
        if (r === "open") await shell.open(this.file);
        break;
      }
      case "command":
        if (msg.command === "viewJson") await ui.showText(`JSON — ${this.name}`, this.text);
        break;
      case "exportImage":
        await exportImage(this.ref, msg, data => this.post({ type: "clipboardImage", data }));
        break;
      case "exportJson":
        await exportJson(this.ref);
        break;
      case "exportNotebook":
        await exportNotebook(this.ref);
        break;
      case "export":
        await exportPdf(this.ref, msg.pages);
        break;
    }
  }

  /* ---------- Fichier ---------- */

  /** Dernier enregistrement raté, jusqu'au prochain qui réussit. */
  private saveBroken = false;

  private postFileState(): void {
    this.post({ type: "fileState", state: this.saveBroken ? "failed" : this.dirty ? "modified" : "saved" });
  }

  private saveFailed(e: unknown): void {
    this.saveBroken = true;
    this.postFileState();
    ui.saveFailed(e);
  }

  private async updateTitle(): Promise<void> {
    this.postFileState();
    document.title = `${this.dirty ? "● " : ""}${this.name}`;
    await win.setTitle(document.title).catch(() => {});
  }

  /** Enregistre (après avoir récupéré les modifications en attente de l'éditeur). */
  async save(): Promise<boolean> {
    this.flush();
    return this.write();
  }

  /**
   * Enregistrement automatique. Il n'écrase jamais une version venue d'ailleurs et ne recrée pas un fichier supprimé :
   * dans ces cas, seul Ctrl+S écrit. false : à retenter.
   */
  private async saveQuietly(): Promise<boolean> {
    this.flushTyping();
    if (!this.dirty || this.conflict) return true;
    return this.write(true);
  }

  private write(quiet = false): Promise<boolean> {
    const r = this.writes.then(() => this.writeNow(quiet));
    this.writes = r;
    return r;
  }

  private async writeNow(quiet: boolean): Promise<boolean> {
    if (!this.dirty) return true;
    if (quiet) {
      try {
        if ((await fs.readText(this.file)) !== this.saved) { await this.onDiskChange([this.file]); return true; }
      } catch (e) {
        if (!this.saveBroken) this.saveFailed(e); // prévenu une fois, puis nouvel essai en silence
        return false;
      }
    }
    const text = this.text;
    this.writing = text;
    this.started++;
    try {
      await fs.writeText(this.file, text);
      this.saved = text;
      void keepVersion(this.file, text);
      this.saveBroken = false;
      this.endConflict();
      await this.updateTitle();
      return true;
    } catch (e) {
      if (!quiet || !this.saveBroken) this.saveFailed(e);
      return false;
    } finally {
      this.writing = null;
    }
  }

  /** Enregistrer sous : les images du document sont recopiées à côté du nouveau fichier. */
  async saveAs(): Promise<void> {
    this.flush();
    const target = await saveDialog({ defaultPath: this.file, filters: [{ name: "Document SPEC", extensions: ["json"] }], suffix: ".spec.json", document: true });
    if (!target) return;
    const r = parseDocument(this.text);
    const newDir = path.dirname(target);
    if (r.status === "ok" && !path.samePath(newDir, this.dir)) {
      const assets = Object.values(r.doc.assets);
      if (assets.length && !(await files.ensureFolder(target))) ui.toast("Images non recopiées : sans accès au nouveau dossier, elles manqueront.", { kind: "warn" });
      for (const a of assets) {
        try { await fs.writeBytes(path.resolve(newDir, a.path), await fs.readBytes(path.resolve(this.dir, a.path))); }
        catch { /* image déjà manquante */ }
      }
    }
    // À son tour dans la file : un enregistrement demandé pendant ce temps ira dans le nouveau fichier.
    const moved = this.writes.then(async () => {
      const text = this.text; // ce qui est tapé pendant l'écriture reste à enregistrer
      this.started++;
      try { await fs.writeText(target, text); }
      catch (e) { this.saveFailed(e); return false; }
      this.file = target;
      this.saved = text;
      return true;
    });
    this.writes = moved;
    if (!(await moved)) return;
    this.flush();
    this.saveBroken = false;
    this.endConflict();
    addRecent(target, "spec");
    history.replaceState(null, "", `?file=${encodeURIComponent(target)}`);
    this.post({ type: "load", text: this.text, fileName: this.name });
    this.library.invalidate();
    await this.updateTitle();
    if (this.dirty) this.autosave.touch();
  }

  /** Fermeture : enregistre, et ne pose la question que si c'est impossible. false = annuler la fermeture. */
  async confirmClose(): Promise<boolean> {
    this.flush();
    if (!this.conflict) await this.write(true);
    if (!this.dirty) return true;
    const r = await ui.choose({
      title: "Modifications non enregistrées",
      message: `Enregistrer les modifications de « ${this.name} » avant de fermer ?`,
      buttons: [{ id: "discard", label: "Ne pas enregistrer", danger: true }, { id: "cancel", label: "Annuler" }, { id: "save", label: "Enregistrer", primary: true }]
    });
    if (r === "save") return this.save();
    return r === "discard";
  }

  private endConflict(): void {
    this.conflict?.close();
    this.conflict = null;
  }

  /** Prend la version du disque, telle qu'elle est maintenant. */
  private async reload(): Promise<void> {
    try { this.text = this.saved = await fs.readText(this.file); }
    catch (e) { this.endConflict(); this.saveFailed(e); return; }
    this.endConflict();
    this.post({ type: "load", text: this.text, fileName: this.name });
    await this.updateTitle();
  }

  /** Fichier modifié hors de SPEC (éditeur texte, git…) ou source Verilog modifiée. */
  private async onDiskChange(changed: string[]): Promise<void> {
    for (const c of changed) {
      if (path.samePath(c, this.file)) {
        const started = this.started;
        let disk: string;
        try { disk = await fs.readText(this.file); } catch { ui.toast(`${this.name} a été supprimé ou déplacé sur le disque.`, { kind: "warn" }); continue; }
        if (disk === this.saved || disk === this.writing) continue; // notre propre enregistrement
        if (started !== this.started) continue; // enregistré pendant la lecture : ce texte est dépassé, le prochain passage relira
        if (!this.dirty) {
          this.text = this.saved = disk;
          this.post({ type: "load", text: disk, fileName: this.name });
        } else {
          if (this.conflict) continue; // déjà signalé
          this.conflict = ui.toast(`${this.name} a aussi été modifié ailleurs. Ctrl+S garde ta version.`, {
            kind: "warn",
            sticky: true,
            actions: [{ label: "Recharger (perdre mes modifications)", run: () => void this.reload() }]
          });
        }
      } else {
        for (const [rel, abs] of this.sources) {
          if (path.samePath(abs, c)) this.post({ type: "sources", texts: { [rel]: await fs.readText(abs).catch(() => null) } });
        }
      }
    }
  }

  private async sendSources(): Promise<void> {
    const texts: Record<string, string | null> = {};
    for (const [rel, abs] of this.sources) texts[rel] = await fs.readText(abs).catch(() => null);
    this.post({ type: "sources", texts });
  }

  /**
   * Navigateur : seul le document est autorisé. S'il a des fichiers à côté de lui, proposer une fois d'ouvrir son
   * dossier, puis les relire. Sans effet sur le bureau.
   */
  private async offerFolder(): Promise<void> {
    if (this.folderOffered || !(await files.needsFolder(this.file))) return;
    this.folderOffered = true;
    ui.toast("Ce document utilise des images ou des sources rangées à côté de lui.", {
      kind: "warn",
      sticky: true,
      actions: [{ label: "Autoriser le dossier", run: () => void this.openFolder() }]
    });
  }

  private async openFolder(): Promise<void> {
    if (!(await files.ensureFolder(this.file))) { this.folderOffered = false; await this.offerFolder(); return; }
    const data: Record<string, string | null> = {};
    for (const p of this.assetPaths) data[p] = await assetDataUrl(this.dir, p);
    this.post({ type: "assetData", data });
    await this.sendSources();
    this.library.invalidate();
  }

  /* ---------- Images ---------- */

  /**
   * Images : rangées dans `<nom>.assets/` à côté du document, nommées par leur empreinte (une image collée deux fois
   * n'est enregistrée qu'une fois). L'affichage reçoit des URL data:.
   */
  private async assets(msg: Extract<WebviewMessage, { type: "saveAsset" | "loadAssets" }>): Promise<void> {
    if (msg.type === "loadAssets") {
      const data: Record<string, string | null> = {};
      for (const p of msg.paths) { this.assetPaths.add(p); data[p] = await assetDataUrl(this.dir, p); }
      this.post({ type: "assetData", data });
      if (Object.values(data).includes(null)) await this.offerFolder();
      return;
    }
    const bytes = fromBase64(msg.data), mime = msg.mime;
    if (!isImageMime(mime)) { ui.toast("Seules les images PNG, JPEG et SVG sont prises en charge.", { kind: "warn" }); return; }
    if (!(await files.ensureFolder(this.file))) { ui.toast("Image non insérée : elle se range à côté du document, dont le dossier doit être autorisé.", { kind: "warn" }); return; }
    this.post({ type: "assetSaved", req: msg.req, asset: await this.store(bytes, mime), dataUrl: `data:${mime};base64,${toBase64(bytes)}` });
  }

  /** Range un fichier à côté du document (dossier déjà autorisé). */
  private async store(bytes: Uint8Array, mime: string): Promise<{ id: string; mime: string; path: string }> {
    const hash = (await sha1Hex(bytes)).slice(0, 16);
    const rel = `${this.name.replace(/\.spec\.json$/i, "")}.assets/${hash}.${extOf(mime)}`;
    const abs = path.resolve(this.dir, rel);
    if (!(await fs.exists(abs))) await fs.writeBytes(abs, bytes);
    return { id: `a_${hash}`, mime, path: rel };
  }

  /* ---------- Pages de cours ---------- */

  /** Les pages envoyées par le lecteur de cours : celles qui attendaient, puis les suivantes tant que le document est ouvert. */
  receiveSlides(): void {
    const get = () => void take(this.file, s => this.store(fromBase64(s.data), s.mime)).then(l => { for (const s of l) this.post({ type: "photo", mime: s.mime, data: s.data, docked: true, slide: true }); }).catch(e => ui.toast(`Page de cours non reçue : ${(e as Error).message ?? e}`, { kind: "error" }));
    present(this.file);
    addEventListener("fabric:ready", () => { if (fromWall(this.file)) this.post({ type: "resume" }); get(); void bus.listen("diapos", get); }, { once: true });
  }

  /** Ctrl+J : le mur du cours, comme on l'a laissé ; la première fois, un PDF de la matière. */
  async wall(): Promise<void> {
    let url = wallOf(this.file);
    if (!url) {
      const pdf = firstPdf(await scan(fs, await files.dataDir()), this.file, recentFiles().map(r => r.path)), tool = pdf && (await listTools()).find(t => t.id === "cours");
      if (!pdf || !tool) { ui.toast("Aucun PDF de cours pour ces notes : ouvrez-en un depuis le lanceur.", { kind: "warn" }); return; }
      url = toolUrl(tool, { file: pdf }).href;
    }
    toWall(this.file);
    await win.go(url);
  }

  /* ---------- PDF repris ---------- */

  private async importPdf(name: string, bytes: Uint8Array): Promise<void> {
    if (!(await files.ensureFolder(this.file))) { ui.toast("PDF non repris : ses pages se rangent à côté du document, dont le dossier doit être autorisé.", { kind: "warn" }); return; }
    const t = ui.toast(`${name}…`, { sticky: true });
    try {
      const { pdfImages } = await import("./pdfImport.ts");
      const pages: Extract<HostMessage, { type: "pdfPages" }>["pages"] = [];
      const installed = [...(await fontIndex(this.dir)).values()].map(f => f.name);
      for await (const { page, pages: count, ...p } of pdfImages(bytes, installed)) {
        t.update(`${name} : page ${page} / ${count}`);
        pages.push({ ...p, asset: p.figures.length ? await this.store(fromBase64(p.dataUrl.slice(p.dataUrl.indexOf(",") + 1)), "image/png") : null });
      }
      this.post({ type: "pdfPages", name, source: pages.some(p => p.asset) ? await this.store(bytes, PDF_MIME) : null, pages });
    } catch (e) {
      ui.toast(`${name} non repris : ${(e as Error).message ?? e}`, { kind: "error" });
    } finally { t.close(); }
  }

  private async pdfText(rel: string, page: number): Promise<void> {
    try {
      const { pdfText } = await import("./pdfImport.ts");
      const abs = path.resolve(this.dir, rel);
      const text = await pdfText(abs, () => fs.readBytes(abs), page, async () => [...(await fontIndex(this.dir)).values()].map(f => f.name));
      this.post({ type: "pdfText", path: rel, page, text });
    } catch (e) {
      this.post({ type: "pdfText", path: rel, page, text: null });
      ui.toast(`Texte du PDF illisible : ${(e as Error).message ?? e}`, { kind: "error" });
    }
  }
}
