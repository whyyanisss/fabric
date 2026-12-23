import * as vscode from "vscode";
import { validateComponent, withComponent, withoutComponent, type ComponentDef, type Library, type LibraryEntry } from "../../../tools/spec/src/core/library/library.ts";

/**
 * Bibliothèques de composants, côté hôte (fichiers `*.speclib.json`) :
 * - intégrée : `library/` de l'extension (lecture seule) ;
 * - personnelle : `<globalStorage>/library/personnelle.speclib.json` (toutes les machines de l'utilisateur) ;
 * - espace de travail : `.spec/library/*.speclib.json` de chaque dossier ouvert (partagée par git).
 * Les fichiers sont surveillés ; toute modification est renvoyée à tous les éditeurs SPEC ouverts.
 * Une définition invalide est ignorée (avec un avertissement), jamais transmise.
 */
export class LibraryService {
  private readonly context: vscode.ExtensionContext;
  private readonly listeners = new Set<(libs: LibraryEntry[]) => void>();
  private cache: LibraryEntry[] | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(context: vscode.ExtensionContext) {
    this.context = context;
    const watcher = vscode.workspace.createFileSystemWatcher("**/.spec/library/*.speclib.json");
    const changed = () => this.invalidate();
    context.subscriptions.push(watcher, watcher.onDidChange(changed), watcher.onDidCreate(changed), watcher.onDidDelete(changed),
      vscode.workspace.onDidChangeWorkspaceFolders(changed));
  }

  get personalUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.context.globalStorageUri, "library", "personnelle.speclib.json");
  }

  workspaceUri(): vscode.Uri | null {
    const f = vscode.workspace.workspaceFolders?.[0];
    return f ? vscode.Uri.joinPath(f.uri, ".spec", "library", "espace.speclib.json") : null;
  }

  /** Abonnement d'un éditeur ; renvoie de quoi se désabonner. */
  subscribe(fn: (libs: LibraryEntry[]) => void): vscode.Disposable {
    this.listeners.add(fn);
    return new vscode.Disposable(() => this.listeners.delete(fn));
  }

  async all(): Promise<LibraryEntry[]> {
    if (this.cache) return this.cache;
    const out: LibraryEntry[] = [];
    const builtin = vscode.Uri.joinPath(this.context.extensionUri, "library");
    for (const uri of await this.list(builtin)) { const l = await this.read(uri); if (l) out.push({ scope: "builtin", name: l.name, components: l.components }); }
    const personal = await this.read(this.personalUri);
    if (personal) out.push({ scope: "personal", name: personal.name, components: personal.components });
    for (const f of vscode.workspace.workspaceFolders ?? []) {
      for (const uri of await this.list(vscode.Uri.joinPath(f.uri, ".spec", "library"))) {
        const l = await this.read(uri);
        if (l) out.push({ scope: "workspace", name: `${f.name} · ${l.name}`, components: l.components });
      }
    }
    this.cache = out;
    return out;
  }

  /** Ajoute (ou remplace par une version plus haute) un composant dans la bibliothèque personnelle ou d'espace de travail. */
  async save(scope: "personal" | "workspace", def: ComponentDef): Promise<vscode.Uri | null> {
    const errs = validateComponent(def, def.id);
    if (errs.length) { void vscode.window.showErrorMessage(`SPEC : composant invalide — ${errs[0]}`); return null; }
    const uri = scope === "personal" ? this.personalUri : this.workspaceUri();
    if (!uri) { void vscode.window.showErrorMessage("SPEC : aucun dossier ouvert pour la bibliothèque d'espace de travail."); return null; }
    const lib = withComponent(await this.read(uri), scope === "personal" ? "Personnelle" : "Espace de travail", def);
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, ".."));
    await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(lib, null, 2) + "\n", "utf8"));
    this.invalidate(true);
    return uri;
  }

  /** Retire un composant des fichiers de sa bibliothèque ; renvoie ce qui a été retiré, pour pouvoir annuler. */
  async remove(scope: "personal" | "workspace", id: string): Promise<ComponentDef[]> {
    const list = scope === "personal" ? [this.personalUri]
      : (await Promise.all((vscode.workspace.workspaceFolders ?? []).map(f => this.list(vscode.Uri.joinPath(f.uri, ".spec", "library"))))).flat();
    const out: ComponentDef[] = [];
    for (const uri of list) {
      if (!(await this.read(uri))) continue; // illisible : laissé intact
      const { lib, removed } = withoutComponent(JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8")) as Library, id);
      if (!removed.length) continue;
      await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(lib, null, 2) + "\n", "utf8"));
      out.push(...removed);
    }
    if (out.length) this.invalidate(true);
    return out;
  }

  /** Relit les bibliothèques (regroupé) et prévient les éditeurs. */
  invalidate(now = false): void {
    this.cache = null;
    clearTimeout(this.timer);
    const run = async () => { const libs = await this.all(); for (const fn of this.listeners) fn(libs); };
    if (now) void run(); else this.timer = setTimeout(() => void run(), 150);
  }

  private async list(dir: vscode.Uri): Promise<vscode.Uri[]> {
    try {
      const entries = await vscode.workspace.fs.readDirectory(dir);
      return entries.filter(([n, t]) => t === vscode.FileType.File && n.endsWith(".speclib.json")).map(([n]) => vscode.Uri.joinPath(dir, n)).sort();
    } catch {
      return [];
    }
  }

  private async read(uri: vscode.Uri): Promise<Library | null> {
    let text: string;
    try { text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8"); } catch { return null; }
    try {
      const l = JSON.parse(text) as Library;
      if (l.format !== "spec-library" || !Array.isArray(l.components)) throw new Error("format « spec-library » attendu");
      const ok = l.components.filter(c => validateComponent(c, c?.id ?? "?").length === 0);
      if (ok.length < l.components.length) void vscode.window.showWarningMessage(`SPEC : ${l.components.length - ok.length} composant(s) invalide(s) ignoré(s) dans ${vscode.workspace.asRelativePath(uri)}.`);
      return { ...l, components: ok };
    } catch (e) {
      void vscode.window.showWarningMessage(`SPEC : bibliothèque illisible ${vscode.workspace.asRelativePath(uri)} — ${(e as Error).message}`);
      return null;
    }
  }
}
