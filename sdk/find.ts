import { findLines, readable } from "./doc-text.ts";
import * as path from "./path.ts";

/** Trouver un document de `data/` par son nom ou par son contenu. Le disque passe en paramètre (testé sous Node). */

export interface FindDisk {
  listDir(p: string): Promise<{ name: string; dir: boolean }[]>;
  readText(p: string): Promise<string>;
  mtimes(paths: string[]): Promise<(number | null)[]>;
}
/** `rel` est relatif à `data/`, avec des « / ». */
export interface Found { rel: string; path: string; dir: boolean }
export interface TextHit { file: string; line: string }

/** Tous les fichiers et dossiers, sans les fichiers cachés ni les images rangées par SPEC. */
export async function scan(disk: FindDisk, root: string): Promise<Found[]> {
  const out: Found[] = [];
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (depth > 5 || out.length >= 3000) return;
    let list: { name: string; dir: boolean }[] = [];
    try { list = await disk.listDir(dir); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith(".") || (e.dir && e.name.endsWith(".assets"))) continue;
      const entry = { rel: rel ? `${rel}/${e.name}` : e.name, path: path.join(dir, e.name), dir: e.dir };
      // Le dossier d'un outil a déjà sa propre ligne.
      if (rel || !e.dir) out.push(entry);
      if (e.dir) await walk(entry.path, entry.rel, depth + 1);
    }
  };
  await walk(root, "", 0);
  return out;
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
