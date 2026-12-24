import { findLines, readable } from "./doc-text.ts";
import { readPointer, within } from "./pointer.ts";
import * as path from "./path.ts";
import { fold, matches } from "./text.ts";

/** Trouver un document de `data/` par son nom ou par son contenu. Le disque passe en paramètre (testé sous Node). */

export interface FindDisk {
  listDir(p: string): Promise<{ name: string; dir: boolean }[]>;
  readText(p: string): Promise<string>;
  mtimes(paths: string[]): Promise<(number | null)[]>;
}
/** `rel` est relatif à `data/`, avec des « / ». */
export interface Found { rel: string; path: string; dir: boolean; /** Derrière un pointer, hors de `data/`. */ outside?: boolean; /** Le pointer lui-même. */ pointer?: boolean; /** Dossier visé par le pointer de ce dossier. */ to?: string; /** `rel` du pointer qui mène à ce fichier. */ behind?: string }
export interface TextHit { file: string; line: string }

/** Tous les fichiers et dossiers, sans les fichiers cachés ni les images rangées par SPEC ; puis ceux que visent les pointers. */
export async function scan(disk: FindDisk, root: string): Promise<Found[]> {
  const out: Found[] = [], linked: Found[] = [], seen = new Set<string>();
  let limit = 3000;
  const walk = async (dir: string, rel: string, depth: number, self?: Found, behind?: string): Promise<void> => {
    if (depth > 5 || out.length >= limit) return;
    let list: { name: string; dir: boolean }[] = [];
    try { list = await disk.listDir(dir); } catch { return; }
    const pointer = behind ? null : await readPointer(disk, dir, list);
    if (pointer) {
      linked.push({ rel: rel ? `${rel}/${pointer.name}` : pointer.name, path: pointer.path, dir: true, outside: true, pointer: true });
      if (self) self.to = pointer.path;
    }
    for (const e of list) {
      if (e.name.startsWith(".") || (e.dir && e.name.endsWith(".assets"))) continue;
      const entry: Found = { rel: rel ? `${rel}/${e.name}` : e.name, path: path.join(dir, e.name), dir: e.dir, ...(behind ? { outside: true, behind } : {}) };
      // Le dossier d'un outil a déjà sa propre ligne.
      if (rel || !e.dir) out.push(entry);
      if (e.dir) await walk(entry.path, entry.rel, depth + 1, entry, behind);
    }
  };
  await walk(root, "", 0);
  // Les documents de Fabric d'abord : un gros dossier visé ne prend pas leur place. Un même dossier n'est lu qu'une fois.
  limit += out.length;
  for (const l of linked) {
    out.push(l);
    const key = path.normalize(l.path).toLowerCase();
    if (seen.has(key) || within(root, l.path)) continue;
    seen.add(key);
    await walk(l.path, l.rel, 1, undefined, l.rel);
  }
  return out;
}

/**
 * Ce fichier est derrière un pointer, et le texte tapé ne nomme que ce pointer (ou le dossier qui le porte) : c'est le
 * pointer qu'on cherche, pas ce qu'il contient.
 */
export function onlyNamed(f: Found, line: string): boolean {
  return f.behind !== undefined && matches(f.behind.split("/").slice(-2).join("/"), line);
}

/** Pointers nommés par le texte tapé, par leur nom ou celui du dossier qui les porte. */
export const pointersNamed = (all: Found[], line: string): Found[] => all.filter(f => f.pointer && matches(f.rel.split("/").slice(-2).join("/"), line));

/** Dossier d'un fichier visé, à partir de son pointer : `→ ARCHI / TD`, `→ ARCHI / … / tp1`. */
export function trail(f: Found): string {
  const from = f.behind!.split("/"), under = f.rel.split("/").slice(from.length, -1);
  return `→ ${[from.at(-1), ...(under.length > 1 ? ["…"] : []), ...under.slice(-1)].join(" / ")}`;
}

/**
 * Fichiers et dossiers dont le chemin contient tous les mots, dont un au moins dans leur nom : un dossier trouvé ne fait
 * pas venir tout ce qu'il contient. Les noms qui commencent par ce qui est tapé passent devant.
 */
export function byName(all: Found[], line: string): Found[] {
  const words = fold(line).split(/\s+/).filter(Boolean), typed = words.join(" ");
  const name = (f: Found) => fold(f.rel.slice(f.rel.lastIndexOf("/") + 1));
  const hits = all.filter(f => !onlyNamed(f, line) && matches(f.rel, line) && words.some(w => name(f).includes(w)));
  return [...hits.filter(f => name(f).startsWith(typed)), ...hits.filter(f => !name(f).startsWith(typed))];
}

/** Sépare les fichiers du dossier de `here` (le document ouvert) des autres ; l'ordre de chaque groupe est gardé. */
export function splitNear(files: string[], here: string): { near: string[]; far: string[] } {
  const dir = path.dirname(here), near: string[] = [], far: string[] = [];
  for (const f of files) (here && path.samePath(path.dirname(f), dir) ? near : far).push(f);
  return { near, far };
}

/** Recherche dans le contenu ; le texte de chaque fichier est gardé jusqu'à ce que sa date change. */
export class Contents {
  private readonly cache = new Map<string, { at: number | null; lines: string[] }>();
  private readonly disk: FindDisk;
  constructor(disk: FindDisk) { this.disk = disk; }

  /** Une réponse par document : sa première ligne qui contient tous les mots. */
  async search(files: string[], query: string, max = 50): Promise<TextHit[]> {
    const wanted = files.filter(f => readable(f, "") !== null);
    const times = await this.disk.mtimes(wanted);
    const hits: TextHit[] = [];
    for (const [i, file] of wanted.entries()) {
      if (hits.length >= max) break;
      const at = times[i] ?? null;
      let known = this.cache.get(file);
      if (!known || known.at !== at) {
        try { known = { at, lines: readable(file, await this.disk.readText(file)) ?? [] }; }
        catch { continue; }
        this.cache.set(file, known);
      }
      const line = findLines(known.lines, query, 1)[0];
      if (line !== undefined) hits.push({ file, line });
    }
    return hits;
  }
}

/** Nom d'un document sans son suffixe d'outil : `fiche.spec.json` → `fiche`. */
export const stem = (file: string): string => path.basename(file).replace(/(\.(spec|cell|jobs|tracfin))?\.[A-Za-z0-9]+$/, "");
