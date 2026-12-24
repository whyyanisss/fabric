import * as path from "./path.ts";

/**
 * Pointer : un dossier de `data/` peut pointer vers un dossier du disque, un seul (une UE : cours, TD, TP). Il est noté dans
 * `.pointer.json`, à l'intérieur du dossier : il le suit quand il est déplacé, renommé ou dupliqué. Le dossier visé n'est
 * jamais modifié. Le disque passe en paramètre (testé sous Node).
 */

export interface PointerDisk {
  listDir(p: string): Promise<{ name: string; dir: boolean }[]>;
  readText(p: string): Promise<string>;
}
interface WritableDisk extends PointerDisk { writeText(p: string, text: string): Promise<void> }
export interface Pointer { name: string; path: string }

export const POINTER = ".pointer.json";

const fold = (s: string) => s.toLowerCase();
/** Nom libre parmi `taken` : `Cours`, `Cours 2`… */
function freeName(name: string, taken: string[]): string {
  const used = new Set(taken.map(fold));
  for (let n = 1; ; n++) { const s = n > 1 ? `${name} ${n}` : name; if (!used.has(fold(s))) return s; }
}

/** `null` : retiré. Une erreur : fichier illisible. */
function parse(text: string): Pointer | null {
  const p = JSON.parse(text) as Partial<Pointer> | null;
  if (p === null) return null;
  if (typeof p.name !== "string" || !p.name || /[\\/]/.test(p.name) || typeof p.path !== "string" || !p.path) throw new Error("pointer attendu");
  return { name: p.name, path: p.path };
}

/**
 * Pointer d'un dossier. Un vrai fichier ou dossier du même nom garde le sien : c'est le pointer qui est montré avec un
 * numéro. `listing` : contenu du dossier, s'il est déjà connu. Fichier illisible : pas de pointer.
 */
export async function readPointer(disk: PointerDisk, dir: string, listing?: { name: string }[]): Promise<Pointer | null> {
  const all = listing ?? await disk.listDir(dir);
  if (!all.some(e => e.name === POINTER)) return null;
  try {
    const p = parse(await disk.readText(path.join(dir, POINTER)));
    return p && { name: freeName(p.name, all.map(e => e.name)), path: p.path };
  } catch { return null; }
}

/** Un fichier illisible n'est pas écrasé : l'erreur remonte. */
async function write(disk: WritableDisk, dir: string, listing: { name: string }[], next: Pointer | null): Promise<void> {
  if (listing.some(e => e.name === POINTER)) try { parse(await disk.readText(path.join(dir, POINTER))); } catch { throw new Error(`« ${POINTER} » est illisible : pointer non modifié.`); }
  await disk.writeText(path.join(dir, POINTER), `${JSON.stringify(next, null, 2)}\n`);
}

/** Fait pointer `dir` vers `target` ; refusé s'il pointe déjà. */
export async function setPointer(disk: WritableDisk, dir: string, target: string, name = path.basename(target) || target): Promise<void> {
  const all = await disk.listDir(dir);
  if (await readPointer(disk, dir, all)) throw new Error("Ce dossier a déjà un pointer.");
  await write(disk, dir, all, { name: freeName(name.replace(/[\\/:]/g, ""), all.map(e => e.name)), path: path.normalize(target) });
}

export async function renamePointer(disk: WritableDisk, dir: string, name: string): Promise<void> {
  const all = await disk.listDir(dir), now = await readPointer(disk, dir, all);
  if (!now) return;
  if (all.some(e => fold(e.name) === fold(name))) throw new Error(`« ${name} » existe déjà.`);
  await write(disk, dir, all, { ...now, name });
}

/** Retire le pointer, et lui seul : le dossier visé n'est pas touché. */
export const removePointer = async (disk: WritableDisk, dir: string): Promise<void> => write(disk, dir, await disk.listDir(dir), null);

/** `target` est-il dans `root` (ou `root` lui-même) ? */
export const within = (root: string, target: string): boolean =>
  `${path.normalize(target)}\\`.replaceAll("/", "\\").toLowerCase().startsWith(`${path.normalize(root)}\\`.replaceAll("/", "\\").toLowerCase());

export interface Place { /** Relatif à `root`, avec des « / ». */ at: string; dir: string; /** Derrière un pointer, hors de `root`. */ outside: boolean }

/** Où mène `at` : le premier pointer rencontré fait sortir de `root` ; s'il vise un autre dossier de `root`, on y va vraiment. */
export async function locate(disk: PointerDisk, root: string, at: string): Promise<Place> {
  const parts = at.split("/").filter(Boolean);
  let dir = root;
  for (const [i, part] of parts.entries()) {
    const pointer = await readPointer(disk, dir);
    if (pointer?.name === part) {
      const target = path.join(pointer.path, ...parts.slice(i + 1));
      return within(root, target) ? { at: path.relative(root, target), dir: target, outside: false } : { at, dir: target, outside: true };
    }
    dir = path.join(dir, part);
  }
  return { at, dir, outside: false };
}
