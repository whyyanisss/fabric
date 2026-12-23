import * as path from "./path.ts";
import { sha1Hex } from "./hash.ts";

/**
 * Versions précédentes des documents, dans `data/.versions/<chemin du document>/` : un index et au plus `MAX` textes.
 * Le disque passe en paramètre (testé sous Node). Rien n'est jamais supprimé : une version de trop laisse sa place
 * (`<numéro>.txt`) à la suivante.
 */

export interface VersionDisk {
  exists(p: string): Promise<boolean>;
  mkdir(p: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  readText(p: string): Promise<string>;
  writeText(p: string, text: string): Promise<void>;
}
export interface Version { slot: number; at: number; size: number }

export const VERSIONS = ".versions";
export const MAX = 40;
/** Pendant qu'on travaille : au plus une version toutes les dix minutes. */
export const EVERY = 10 * 60_000;

const slashed = (p: string) => path.normalize(p).replaceAll("\\", "/");

/** Dossier des versions d'un document (ou d'un dossier de documents) ; hors de `data/`, son empreinte sert de nom. */
export async function folderOf(root: string, file: string): Promise<string> {
  const base = `${slashed(root).replace(/\/$/, "")}/`, full = slashed(file);
  const rel = full.toLowerCase().startsWith(base.toLowerCase()) ? full.slice(base.length)
    : `.ailleurs/${path.basename(file)}-${(await sha1Hex(new TextEncoder().encode(full.toLowerCase()))).slice(0, 10)}`;
  return path.join(root, VERSIONS, ...rel.split("/"));
}

const indexOf = (dir: string) => path.join(dir, "index.json");
const slotOf = (dir: string, slot: number) => path.join(dir, `${slot}.txt`);

async function readIndex(disk: VersionDisk, dir: string): Promise<Version[]> {
  if (!(await disk.exists(indexOf(dir)))) return [];
  const list = JSON.parse(await disk.readText(indexOf(dir))) as Version[];
  if (!Array.isArray(list) || !list.every(v => [v?.slot, v?.at, v?.size].every(Number.isFinite))) throw new Error("index des versions illisible");
  return list.sort((a, b) => a.at - b.at);
}

/** Versions d'un document, la plus récente d'abord. */
export async function list(disk: VersionDisk, root: string, file: string): Promise<Version[]> {
  return (await readIndex(disk, await folderOf(root, file))).reverse();
}

export async function read(disk: VersionDisk, root: string, file: string, v: Version): Promise<string> {
  return disk.readText(slotOf(await folderOf(root, file), v.slot));
}

/**
 * Version à abandonner quand il n'y a plus de place : celle qui manquera le moins, c'est-à-dire dont les voisines sont
 * les plus proches par rapport à son âge. Les récentes restent serrées, les anciennes s'espacent ; la première et la
 * dernière sont gardées.
 */
export function leastUseful(versions: Version[], now: number): number {
  let best = 1, score = Infinity;
  for (let i = 1; i < versions.length - 1; i++) {
    const s = (versions[i + 1]!.at - versions[i - 1]!.at) / Math.max(1, now - versions[i]!.at);
    if (s < score) { score = s; best = i; }
  }
  return best;
}

/**
 * Garde `text` comme version, s'il diffère de la dernière et si celle-ci n'est pas trop récente (`force` : quand même).
 * Renvoie vrai si une version a été ajoutée.
 */
export async function record(disk: VersionDisk, root: string, file: string, text: string, o: { force?: boolean; now?: number } = {}): Promise<boolean> {
  if (!text.trim()) return false;
  const now = o.now ?? Date.now(), dir = await folderOf(root, file);
  let versions = await readIndex(disk, dir);
  const last = versions.at(-1);
  if (last && !o.force && now - last.at < EVERY) return false;
  if (last && (await disk.readText(slotOf(dir, last.slot)).catch(() => null)) === text) return false;
  await disk.mkdir(dir);
  let slot = versions.reduce((m, v) => Math.max(m, v.slot + 1), 0);
  if (versions.length >= MAX) {
    const at = leastUseful(versions, now);
    slot = versions[at]!.slot;
    versions = versions.filter((_, i) => i !== at);
    // L'index oublie l'ancienne version avant que son texte ne soit remplacé.
    await disk.writeText(indexOf(dir), JSON.stringify(versions));
  }
  await disk.writeText(slotOf(dir, slot), text);
  await disk.writeText(indexOf(dir), JSON.stringify([...versions, { slot, at: now, size: text.length }]));
  return true;
}

/** Les versions suivent un document ou un dossier renommé, déplacé ou mis à la corbeille. */
export async function follow(disk: VersionDisk, root: string, from: string, to: string, now = Date.now()): Promise<void> {
  const a = await folderOf(root, from), b = await folderOf(root, to);
  if (a === b || !(await disk.exists(a))) return;
  await disk.mkdir(path.dirname(b));
  // Un ancien document portait ce nom : ses versions sont mises de côté, pas mélangées.
  if (a.toLowerCase() !== b.toLowerCase() && (await disk.exists(b))) await disk.rename(b, `${b}~${now}`);
  await disk.rename(a, b);
}
