import { addRecent, listTools, openTool } from "./tools.ts";
import { Autosave } from "./autosave.ts";
import { fs, openDialog, saveDialog, watchFiles } from "./native.ts";
import { platform } from "./platform/index.ts";
import * as path from "./path.ts";
import { HUB_FOLDER, newPath } from "./data.ts";
import * as ui from "./ui.ts";
import { keepVersion } from "./versions-store.ts";
import { win } from "./window.ts";

/**
 * Document d'un outil : tout ce qu'un éditeur de fichier attend de la plateforme, en un seul objet.
 *
 *   - ouverture (`?file=`) ou création (`?action=…` → `create`, puis choix de l'emplacement) ;
 *   - contenu courant, état « modifié » (● dans le titre), Enregistrer (Ctrl+S, écriture atomique),
 *     Enregistrer sous (Ctrl+Maj+S), confirmation à la fermeture (Ctrl+W ou bouton de la fenêtre) ;
 *   - enregistrement automatique (`autosave`) après une courte pause, comme SPEC, et versions précédentes gardées
 *     (sdk/versions.ts) ;
 *   - Nouveau (Ctrl+N) et Ouvrir (Ctrl+O) dans une autre fenêtre du même outil ;
 *   - modification du fichier hors de l'outil : rechargée si rien n'est en cours, sinon proposée.
 *
 * L'outil n'a qu'à fournir le contenu (`setText`) et réagir aux rechargements (`onReload`).
 */

export interface DocumentOptions {
  /** Id de l'outil (tool.json). */
  tool: string;
  /** Suffixe des fichiers, ex. `.cell.json`. */
  suffix: string;
  /** Libellé du type de fichier, ex. « Cellule CMOS ». */
  label: string;
  /** Autres suffixes que « Ouvrir » accepte, ex. `.txt`. */
  also?: string[];
  /** Contenu d'un nouveau document pour un modèle (`""` : vide), ou null pour annuler. */
  create: (template: string) => Promise<{ text: string; name: string } | null>;
  /** Enregistre tout seul après une pause (bureau seulement : le navigateur, lui, proposerait un téléchargement). */
  autosave?: boolean;
  /** Avant enregistrement : l'outil vide ce qu'il a en attente (champ en cours de saisie…). */
  flush?: () => void;
}

export class DocumentSession {
  private _file: string;
  private _text: string;
  private saved: string;
  private reloadHandlers = new Set<(text: string) => void>();
  private readonly opts: DocumentOptions;
  /** Écriture en cours, et nombre d'écritures commencées. */
  private writing: Promise<boolean> | null = null;
  private writes = 0;
  /** La page se ferme : plus le temps d'attendre son tour. */
  private leaving = false;
  /** Message « modifié sur le disque » affiché : un seul à la fois. */
  private conflict: ui.ToastHandle | null = null;
  private readonly auto: Autosave | null;
  /** Une écriture automatique a déjà échoué et l'a dit. */
  private broken = false;
  /** Appelé après chaque enregistrement réussi. */
  onSaved: (file: string, text: string) => void = () => {};

  constructor(opts: DocumentOptions, file: string, text: string) {
    this.opts = opts;
    this._file = file;
    this._text = this.saved = text;
    this.auto = opts.autosave ? new Autosave(() => this.saveQuietly()) : null;
    watchFiles(() => [this._file], () => void this.onDiskChange());
    if (typeof addEventListener === "function") {
      addEventListener("pagehide", () => { this.leaving = true; });
      addEventListener("pageshow", () => { this.leaving = false; });
      if (this.auto) addEventListener("blur", () => { if (this.dirty) void this.auto!.run(); });
    }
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
    if (this.dirty) this.auto?.touch();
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
    document.title = `${this.dirty ? "● " : ""}${this.name}`;
    await win.setTitle(document.title).catch(() => {});
  }

  /**
   * Un seul enregistrement à la fois : lancés ensemble, l'ancien texte pourrait être écrit après le nouveau. Ceux qui
   * attendent n'écrivent que le dernier texte.
   */
  async save(): Promise<boolean> {
    this.opts.flush?.();
    while (this.writing && !this.leaving) await this.writing;
    return this.dirty ? this.occupy(this._file) : true;
  }

  /**
   * Enregistrement automatique : il n'écrase jamais une version venue d'ailleurs et ne recrée pas un fichier supprimé
   * (seul Ctrl+S le fait). false : à retenter.
   */
  private async saveQuietly(): Promise<boolean> {
    while (this.writing) await this.writing;
    if (!this.dirty || this.conflict) return true;
    const writes = this.writes;
    try {
      const disk = await fs.readText(this._file);
      if (writes !== this.writes) return !this.dirty;
      if (disk !== this.saved) { await this.onDiskChange(); return true; }
    } catch (e) {
      if (!this.broken) ui.saveFailed(e);
      this.broken = true;
      return false;
    }
    return this.occupy(this._file, this.broken);
  }

  private async occupy(target: string, silent = false): Promise<boolean> {
    this.writing = this.write(target, silent);
    try { return await this.writing; }
    finally { this.writing = null; }
  }

  private async write(target: string, silent: boolean): Promise<boolean> {
    const text = this._text; // ce qui est tapé pendant l'écriture reste à enregistrer
    this.writes++;
    try {
      await fs.writeText(target, text);
      this.saved = text;
      this.broken = false;
      this.endConflict();
      if (target !== this._file) {
        this._file = target;
        addRecent(target, this.opts.tool);
        history.replaceState(null, "", `?file=${encodeURIComponent(target)}`);
      }
      await this.updateTitle();
      this.onSaved(target, text);
      return true;
    } catch (e) {
      if (!silent) ui.saveFailed(e);
      this.broken = true;
      return false;
    }
  }

  /** Prend son tour comme `save` : un enregistrement demandé pendant ce temps ira dans le nouveau fichier. */
  async saveAs(): Promise<boolean> {
    this.opts.flush?.();
    const target = await askPath(this.opts, this._file);
    if (!target) return false;
    while (this.writing) await this.writing;
    return this.occupy(target);
  }

  /** Nouveau document, dans une autre fenêtre du même outil. */
  async openNew(): Promise<void> {
    await this.openSame({ action: "new", dir: this.dir });
  }

  /** Choisit un fichier et l'ouvre dans une autre fenêtre du même outil. */
  async openOther(): Promise<void> {
    const extensions = [this.opts.suffix, ...this.opts.also ?? []].map(s => s.split(".").pop()!);
    const file = await openDialog({ defaultPath: this.dir, filters: [{ name: this.opts.label, extensions }] });
    if (file) await this.openSame({ file });
  }

  private async openSame(p: { file?: string; action?: string; dir?: string }): Promise<void> {
    const t = (await listTools()).find(x => x.id === this.opts.tool);
    if (t) await openTool(t, p);
  }

  /** false : l'utilisateur annule la fermeture. */
  async confirmClose(): Promise<boolean> {
    this.opts.flush?.();
    // Avec l'enregistrement automatique, la question n'est posée que s'il est impossible.
    if (this.auto && this.dirty) await this.saveQuietly();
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

  /** Prend la version du disque telle qu'elle est maintenant, pas celle qu'il y avait au moment du message. */
  private async takeDisk(): Promise<void> {
    this.conflict = null;
    while (this.writing) await this.writing;
    try { this.reload(await fs.readText(this._file)); }
    catch (e) { ui.toast(`Lecture impossible : ${(e as Error).message ?? e}`, { kind: "error" }); }
  }

  private async onDiskChange(): Promise<void> {
    while (this.writing) await this.writing;
    const writes = this.writes;
    let disk: string;
    try { disk = await fs.readText(this._file); }
    catch { ui.toast(`${this.name} a été supprimé ou déplacé sur le disque.`, { kind: "warn" }); return; }
    // Enregistré pendant la lecture : ce qu'on vient de lire est dépassé. Le prochain passage relira.
    if (writes !== this.writes) return;
    if (disk === this.saved) return; // notre propre enregistrement
    if (!this.dirty) { this.endConflict(); this.reload(disk); return; }
    this.endConflict();
    this.conflict = ui.toast(`${this.name} a été modifié sur le disque, mais tu as des modifications non enregistrées.`, {
      kind: "warn", sticky: true,
      actions: [{ label: "Recharger (perdre mes modifications)", run: () => void this.takeDisk() }]
    });
  }
}

function askPath(o: DocumentOptions, defaultPath: string): Promise<string | null> {
  const ext = o.suffix.split(".").pop()!;
  return saveDialog({ title: o.label, defaultPath, filters: [{ name: `${o.label} (*${o.suffix})`, extensions: [ext] }], suffix: o.suffix, document: true });
}

/**
 * Ouvre (ou crée) le document de la fenêtre courante et branche fichiers, raccourcis et fermeture.
 * Renvoie null si l'utilisateur a annulé la création ou si le fichier est illisible (la fenêtre se ferme).
 */
export async function openDocument(o: DocumentOptions): Promise<DocumentSession | null> {
  const q = new URLSearchParams(location.search);
  let file = q.get("file");
  if (!file) {
    const created = await o.create(q.get("template") ?? "");
    if (!created) { await win.close(); return null; }
    const target = await newPath(o.tool, q.get("name") ?? created.name, o.suffix, q.get("dir"));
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
  // Un outil à fichier unique n'est dans aucun dossier : on en revient à l'accueil, pas au dernier dossier parcouru.
  if ((await listTools()).find(t => t.id === o.tool)?.single) sessionStorage.removeItem(HUB_FOLDER);
  const session = new DocumentSession(platform.kind === "desktop" ? o : { ...o, autosave: false }, file, text);
  // L'état trouvé à l'ouverture, puis une version de temps en temps pendant le travail.
  void keepVersion(file, text, true);
  session.onSaved = (target, saved) => void keepVersion(target, saved);

  addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    const run = (fn: () => unknown) => { e.preventDefault(); e.stopPropagation(); void fn(); };
    if (k === "s" && e.shiftKey) run(() => session.saveAs());
    else if (k === "s") run(() => session.save());
    else if (k === "w") run(async () => { if (await session.confirmClose()) await win.close(); });
    else if (k === "n" && !e.shiftKey) run(() => session.openNew());
    else if (k === "o") run(() => session.openOther());
  }, true);
  await win.guardClose(() => session.confirmClose());
  return session;
}
