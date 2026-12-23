import { validateComponent, withComponent, withoutComponent, type ComponentDef, type Library, type LibraryEntry } from "../core/library/library.ts";
import { bus, files, fs, path, ui } from "../../../../sdk/index.ts";

/**
 * Bibliothèques de composants (fichiers `*.speclib.json`) :
 * - intégrée : `library/` livrée avec l'outil (lecture seule) ;
 * - personnelle : `<données de l'application>/spec/library/personnelle.speclib.json` ;
 * - dossier : `.spec/library/*.speclib.json` dans le dossier du document (partagée par git, comme l'espace de
 *   travail de VS Code).
 * Un enregistrement est annoncé aux autres fenêtres : tous les documents ouverts suivent.
 */

const CHANGED = "spec://library-changed";

export class LibraryService {
  private cache: Promise<LibraryEntry[]> | null = null;
  private readonly listeners = new Set<(libs: LibraryEntry[]) => void>();

  private readonly docDir: string;

  constructor(docDir: string) {
    this.docDir = docDir;
    void bus.listen(CHANGED, () => this.invalidate());
  }

  async personalPath(): Promise<string> {
    return path.join(await files.appDir(), "spec", "library", "personnelle.speclib.json");
  }

  private get folderLibDir(): string {
    return path.join(this.docDir, ".spec", "library");
  }

  subscribe(fn: (libs: LibraryEntry[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  all(): Promise<LibraryEntry[]> {
    this.cache ??= this.load();
    return this.cache;
  }

  private async load(): Promise<LibraryEntry[]> {
    const out: LibraryEntry[] = [];
    try {
      const builtin = await fetch("library/builtin.speclib.json").then(r => r.text());
      const l = this.parse(builtin, "bibliothèque intégrée");
      if (l) out.push({ scope: "builtin", name: l.name, components: l.components });
    } catch { /* outil livré sans bibliothèque intégrée */ }
    const personal = await this.read(await this.personalPath());
    if (personal) out.push({ scope: "personal", name: personal.name, components: personal.components });
    for (const e of await fs.listDir(this.folderLibDir)) {
      if (e.dir || !e.name.endsWith(".speclib.json")) continue;
      const l = await this.read(path.join(this.folderLibDir, e.name));
      if (l) out.push({ scope: "workspace", name: `${path.basename(this.docDir)} · ${l.name}`, components: l.components });
    }
    return out;
  }

  /** Ajoute (ou remplace par une version plus haute) un composant ; renvoie le fichier écrit, ou null. */
  async save(scope: "personal" | "workspace", def: ComponentDef): Promise<string | null> {
    const errs = validateComponent(def, def.id);
    if (errs.length) { ui.toast(`Composant invalide — ${errs[0]}`, { kind: "error" }); return null; }
    const file = scope === "personal" ? await this.personalPath() : path.join(this.folderLibDir, "espace.speclib.json");
    if (!(await files.ensureFolder(file))) { ui.toast("Composant non enregistré : l'accès au dossier du document est nécessaire.", { kind: "warn" }); return null; }
    const lib = withComponent(await this.read(file), scope === "personal" ? "Personnelle" : "Dossier du document", def);
    await fs.writeText(file, JSON.stringify(lib, null, 2) + "\n");
    await bus.emit(CHANGED); // les autres fenêtres (et celle-ci) relisent
    return file;
  }

  /** Retire un composant des fichiers de sa bibliothèque ; renvoie ce qui a été retiré, pour pouvoir annuler. */
  async remove(scope: "personal" | "workspace", id: string): Promise<ComponentDef[]> {
    const list = scope === "personal" ? [await this.personalPath()]
      : (await fs.listDir(this.folderLibDir)).filter(e => !e.dir && e.name.endsWith(".speclib.json")).map(e => path.join(this.folderLibDir, e.name));
    const out: ComponentDef[] = [];
    for (const file of list) {
      if (!(await this.read(file))) continue; // illisible : laissé intact
      const { lib, removed } = withoutComponent(JSON.parse(await fs.readText(file)) as Library, id);
      if (!removed.length) continue;
      await fs.writeText(file, JSON.stringify(lib, null, 2) + "\n");
      out.push(...removed);
    }
    if (out.length) await bus.emit(CHANGED);
    return out;
  }

  invalidate(): void {
    this.cache = null;
    void this.all().then(libs => { for (const fn of this.listeners) fn(libs); });
  }

  private async read(file: string): Promise<Library | null> {
    let text: string;
    try { text = await fs.readText(file); } catch { return null; }
    return this.parse(text, path.basename(file));
  }

  private parse(text: string, where: string): Library | null {
    try {
      const l = JSON.parse(text) as Library;
      if (l.format !== "spec-library" || !Array.isArray(l.components)) throw new Error("format « spec-library » attendu");
      const ok = l.components.filter(c => validateComponent(c, c?.id ?? "?").length === 0);
      if (ok.length < l.components.length) ui.toast(`${l.components.length - ok.length} composant(s) invalide(s) ignoré(s) dans ${where}.`, { kind: "warn" });
      return { ...l, components: ok };
    } catch (e) {
      ui.toast(`Bibliothèque illisible ${where} — ${(e as Error).message}`, { kind: "warn" });
      return null;
    }
  }
}
