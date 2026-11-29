import { addRecent, listTools, openTool } from "./tools.ts";
import { fs, watchFiles } from "./native.ts";
import * as path from "./path.ts";
import * as ui from "./ui.ts";
import { win } from "./window.ts";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";

/**
 * Document d'un outil : tout ce qu'un éditeur de fichier attend de la plateforme, en un seul objet.
 *
 *   - ouverture (`?file=`) ou création (`?action=…` → `create`, puis choix de l'emplacement) ;
 *   - contenu courant, état « modifié » (● dans le titre), Enregistrer (Ctrl+S, écriture atomique),
 *     Enregistrer sous (Ctrl+Maj+S), confirmation à la fermeture (Ctrl+W ou bouton de la fenêtre) ;
 *   - Nouveau (Ctrl+N) et Ouvrir (Ctrl+O) dans une autre fenêtre du même outil ;
 *   - modification du fichier hors de l'outil : rechargée si rien n'est en cours, sinon proposée.
 *
 * L'outil n'a qu'à fournir le contenu (`setText`) et réagir aux rechargements (`onReload`).
 */

export interface DocumentOptions {
  /** Id de l'outil (tool.json). */
  tool: string;
  /** Nom affiché dans le titre de la fenêtre. */
  toolName: string;
  /** Suffixe des fichiers, ex. `.cell.json`. */
  suffix: string;
  /** Libellé du type de fichier, ex. « Cellule CMOS ». */
  label: string;
  /** Contenu d'un nouveau document pour une action (`new`…), ou null pour annuler. */
  create: (action: string) => Promise<{ text: string; name: string } | null>;
  /** Avant enregistrement : l'outil vide ce qu'il a en attente (champ en cours de saisie…). */
  flush?: () => void;
}

export class DocumentSession {
  private _file: string;
  private _text: string;
  private saved: string;
  private reloadHandlers = new Set<(text: string) => void>();
  private readonly opts: DocumentOptions;

  constructor(opts: DocumentOptions, file: string, text: string) {
    this.opts = opts;
    this._file = file;
    this._text = this.saved = text;
    watchFiles(() => [this._file], () => void this.onDiskChange());
    void this.updateTitle();
  }

  get file(): string { return this._file; }
  get dir(): string { return path.dirname(this._file); }
  get name(): string { return path.basename(this._file); }
  get text(): string { return this._text; }
  get dirty(): boolean { return this._text !== this.saved; }

  /** Nouveau contenu (après chaque modification de l'outil). */
  setText(text: string): void {
    if (text === this._text) return;
    this._text = text;
    void this.updateTitle();
  }

  /** Le fichier a été rechargé depuis le disque : l'outil doit afficher `text`. */
  onReload(fn: (text: string) => void): () => void {
    this.reloadHandlers.add(fn);
    return () => this.reloadHandlers.delete(fn);
  }

  private reload(text: string): void {
    this._text = this.saved = text;
    void this.updateTitle();
    for (const fn of this.reloadHandlers) fn(text);
  }

  private async updateTitle(): Promise<void> {
    document.title = `${this.dirty ? "● " : ""}${this.name} — ${this.opts.toolName}`;
    await win.setTitle(document.title).catch(() => {});
  }

  async save(): Promise<boolean> {
    this.opts.flush?.();
    if (!this.dirty) return true;
    const text = this._text;
    try {
      await fs.writeText(this._file, text);
      this.saved = text;
      await this.updateTitle();
      return true;
    } catch (e) {
      ui.toast(`Enregistrement impossible — ${(e as Error).message ?? e}`, { kind: "error" });
      return false;
    }
  }

  async saveAs(): Promise<boolean> {
    this.opts.flush?.();
    const target = await askPath(this.opts, this._file);
    if (!target) return false;
    try { await fs.writeText(target, this._text); }
    catch (e) { ui.toast(`Enregistrement impossible — ${(e as Error).message ?? e}`, { kind: "error" }); return false; }
    this._file = target;
    this.saved = this._text;
    addRecent(target, this.opts.tool);
    history.replaceState(null, "", `?file=${encodeURIComponent(target)}`);
    await this.updateTitle();
    return true;
  }

  /** false : l'utilisateur annule la fermeture. */
  async confirmClose(): Promise<boolean> {
    this.opts.flush?.();
    if (!this.dirty) return true;
    const r = await ui.choose({
      title: "Modifications non enregistrées",
      message: `Enregistrer les modifications de « ${this.name} » avant de fermer ?`,
      buttons: [{ id: "discard", label: "Ne pas enregistrer", danger: true }, { id: "cancel", label: "Annuler" }, { id: "save", label: "Enregistrer", primary: true }]
    });
    if (r === "save") return this.save();
    return r === "discard";
  }

  private async onDiskChange(): Promise<void> {
    let disk: string;
    try { disk = await fs.readText(this._file); }
    catch { ui.toast(`${this.name} a été supprimé ou déplacé sur le disque.`, { kind: "warn" }); return; }
    if (disk === this.saved) return; // notre propre enregistrement
    if (!this.dirty) { this.reload(disk); return; }
    ui.toast(`${this.name} a été modifié sur le disque, mais tu as des modifications non enregistrées.`, {
      kind: "warn", sticky: true,
      actions: [{ label: "Recharger (perdre mes modifications)", run: () => this.reload(disk) }]
    });
  }
}

async function askPath(o: DocumentOptions, defaultPath: string): Promise<string | null> {
  const ext = o.suffix.split(".").pop()!;
  let target = await saveDialog({ title: o.label, defaultPath, filters: [{ name: `${o.label} (*${o.suffix})`, extensions: [ext] }] });
  if (!target) return null;
  if (!target.toLowerCase().endsWith(o.suffix)) {
    const stem = o.suffix.replace(/\.[^.]+$/, ""); // `.cell.json` → `.cell`
    target = target.replace(new RegExp(`(${stem.replace(/\./g, "\\.")})?(\\.${ext})?$`, "i"), o.suffix);
  }
  return target;
}

/**
 * Ouvre (ou crée) le document de la fenêtre courante et branche fichiers, raccourcis et fermeture.
 * Renvoie null si l'utilisateur a annulé la création ou si le fichier est illisible (la fenêtre se ferme).
 */
export async function openDocument(o: DocumentOptions): Promise<DocumentSession | null> {
  const q = new URLSearchParams(location.search);
  let file = q.get("file");
  if (!file) {
    const created = await o.create(q.get("action") ?? "new");
    const target = created && await askPath(o, `${created.name}${o.suffix}`);
    if (!created || !target) { await win.close(); return null; }
    await fs.writeText(target, created.text);
    file = target;
    history.replaceState(null, "", `?file=${encodeURIComponent(file)}`);
  }
  let text: string;
  try { text = await fs.readText(file); }
  catch (e) {
    await ui.alertBox("Ouverture impossible", (e as Error).message ?? String(e));
    await win.close();
    return null;
  }
  addRecent(file, o.tool);
  const session = new DocumentSession(o, file, text);

  const openSame = async (p: { file?: string; action?: string }) => {
    const t = (await listTools()).find(x => x.id === o.tool);
    if (t) await openTool(t, p);
  };
  addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    const run = (fn: () => unknown) => { e.preventDefault(); e.stopPropagation(); void fn(); };
    if (k === "s" && e.shiftKey) run(() => session.saveAs());
    else if (k === "s") run(() => session.save());
    else if (k === "w") run(async () => { if (await session.confirmClose()) await win.close(); });
    else if (k === "n" && !e.shiftKey) run(() => openSame({ action: "new" }));
    else if (k === "o") run(async () => {
      const f = await openDialog({ defaultPath: session.dir, filters: [{ name: o.label, extensions: [o.suffix.split(".").pop()!] }] });
      if (typeof f === "string") await openSame({ file: f });
    });
  }, true);
  await win.guardClose(() => session.confirmClose());
  return session;
}
