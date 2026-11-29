import * as ui from "../../ui.ts";
import { dbAll, dbGet, dbPut } from "./db.ts";
import { allow, granted, pickers, withGesture, type DirHandle, type FileHandle } from "./fsa.ts";

/**
 * Volumes de la version web. Le navigateur ne donne pas de chemins, seulement des poignées : chaque fichier ou
 * dossier choisi devient un volume, et les outils manipulent des chemins `web:/<volume>/<chemin relatif>`.
 *
 *   f-…  un fichier choisi sur le disque ; ses voisins demandent l'accès au dossier (`grantFolder`)
 *   d-…  un dossier choisi (exports à plusieurs fichiers)
 *   s-…  fichiers gardés dans le navigateur (navigateur sans accès au disque)
 *   app  données de l'application, gardées dans le navigateur
 */

export interface Mount {
  id: string;
  /** Nom du fichier choisi (vide pour un dossier). */
  name: string;
  file?: FileHandle;
  /** Dossier autorisé. */
  dir?: DirHandle;
  /** Chemin, depuis `dir`, du dossier qui sert de racine au volume. */
  base: string[];
}

export const PREFIX = "web:/";
export const isStored = (id: string): boolean => id === "app" || id.startsWith("s-");

export function parse(p: string): { id: string; segments: string[] } {
  if (!p.startsWith(PREFIX)) throw new Error(`chemin inconnu dans le navigateur : ${p}`);
  const [id = "", ...segments] = p.slice(PREFIX.length).split("/").filter(s => s && s !== ".");
  return { id, segments };
}

export const toPath = (id: string, segments: string[] = []): string => [PREFIX + id, ...segments].join("/");
export const newId = (kind: "f" | "d" | "s"): string => `${kind}-${crypto.randomUUID().slice(0, 12)}`;

/** Derniers volumes lus, pour les affichages synchrones (liste des récents). */
const cache = new Map<string, Mount>();
export const peek = (id: string): Mount | undefined => cache.get(id);

export async function find(id: string): Promise<Mount | undefined> {
  const m = await dbGet<Mount>("mounts", id);
  if (m) cache.set(id, m);
  return m;
}

async function put(m: Mount): Promise<Mount> {
  await dbPut("mounts", m);
  cache.set(m.id, m);
  return m;
}

/** Volume d'un fichier choisi : le même fichier reprend son volume ; un dossier déjà autorisé est réutilisé. */
export async function mountFile(handle: FileHandle): Promise<string> {
  const all = await dbAll<Mount>("mounts");
  let found: Mount | undefined;
  for (const m of all) if (m.file && (await m.file.isSameEntry(handle).catch(() => false))) { found = m; break; }
  const m: Mount = found ? { ...found, file: handle } : { id: newId("f"), name: handle.name, file: handle, base: [] };
  if (!m.dir) {
    for (const other of all) {
      const parts = await other.dir?.resolve(handle).catch(() => null);
      if (parts?.length) { m.dir = other.dir; m.base = parts.slice(0, -1); break; }
    }
  }
  await put(m);
  return toPath(m.id, [m.name]);
}

export const mountDir = async (dir: DirHandle): Promise<string> => toPath((await put({ id: newId("d"), name: "", dir, base: [] })).id);

export const putStored = (id: string): Promise<Mount> => put({ id, name: "", base: [] });

export class NeedFolderError extends Error {
  constructor(name: string) { super(`autorise l'accès au dossier de « ${name} » pour lire et écrire les fichiers voisins`); }
}

/** Segments depuis le dossier autorisé (`..` compris), sans pouvoir en sortir. */
function fromRoot(m: Mount, segments: string[]): string[] {
  const out = [...m.base];
  for (const s of segments) {
    if (s !== "..") out.push(s);
    else if (!out.length) throw new NeedFolderError(m.name || "ce document");
    else out.pop();
  }
  return out;
}

const isOwnFile = (m: Mount, segments: string[]): boolean => !!m.file && segments.length === 1 && segments[0] === m.name;

/**
 * Poignée d'un fichier. `write` : le crée au besoin. `silent` : ne demande jamais d'autorisation (surveillance en
 * arrière-plan) et lève une erreur à la place.
 */
export async function fileHandle(p: string, o: { write?: boolean; silent?: boolean } = {}): Promise<FileHandle> {
  const { id, segments } = parse(p);
  const m = await find(id);
  if (!m) throw new Error("ce fichier n'est plus connu du navigateur : ouvre-le à nouveau");
  const mode = o.write ? "readwrite" : "read";
  const check = async (h: FileSystemHandle) => {
    if (!o.silent) await allow(h, mode);
    else if (!(await granted(h, mode))) throw new Error("autorisation en attente");
  };
  if (isOwnFile(m, segments)) { await check(m.file!); return m.file!; }
  if (!m.dir) throw new NeedFolderError(m.name);
  await check(m.dir);
  const parts = fromRoot(m, segments), name = parts.pop();
  if (!name) throw new Error(`${p} n'est pas un fichier`);
  let dir = m.dir;
  for (const part of parts) dir = (await dir.getDirectoryHandle(part, { create: o.write })) as DirHandle;
  return dir.getFileHandle(name, { create: o.write });
}

/** Poignée d'un dossier (volume avec dossier autorisé). */
export async function dirHandle(p: string, create = false): Promise<DirHandle> {
  const { id, segments } = parse(p);
  const m = await find(id);
  if (!m?.dir) throw new NeedFolderError(m?.name ?? "ce document");
  await allow(m.dir, create ? "readwrite" : "read");
  let dir = m.dir;
  for (const part of fromRoot(m, segments)) dir = (await dir.getDirectoryHandle(part, { create })) as DirHandle;
  return dir;
}

/** Demande l'accès au dossier qui contient le fichier du volume ; false si refusé. */
export async function grantFolder(p: string): Promise<boolean> {
  if (!p.startsWith(PREFIX)) return true;
  const { id } = parse(p);
  if (isStored(id)) return true;
  const m = await find(id);
  if (!m) return false;
  if (m.dir) return allow(m.dir, "readwrite").then(() => true, () => false);
  const choose = pickers().showDirectoryPicker;
  if (!choose) return false;
  const dir = await withGesture(
    { title: "Accès au dossier", message: `Choisis le dossier qui contient « ${m.name} » (ou un dossier au-dessus) : Fabric pourra lire et écrire les images et les sources rangées à côté.`, button: "Choisir le dossier" },
    () => choose({ mode: "readwrite", startIn: m.file })
  );
  if (!dir) return false;
  const parts = m.file ? await dir.resolve(m.file) : [];
  if (!parts) {
    ui.toast(`Le dossier « ${dir.name} » ne contient pas « ${m.name} ».`, { kind: "warn" });
    return false;
  }
  await put({ ...m, dir, base: parts.slice(0, -1) });
  return true;
}
