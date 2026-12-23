import * as path from "../sdk/path.ts";

/**
 * Opérations de l'explorateur sur `data/` : renommer, déplacer, dupliquer, mettre à la corbeille. Rien n'est jamais
 * écrasé ni effacé ici (seul « flush bin » supprime, voir folder.ts). Un document SPEC emmène ses images
 * (`<nom>.assets/`) et garde ses liens vers les sources Verilog. L'accès au disque est passé en paramètre : testé sous Node.
 */

export interface Disk {
  exists(p: string): Promise<boolean>;
  mkdir(p: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  readText(p: string): Promise<string>;
  writeText(p: string, text: string): Promise<void>;
  readBytes(p: string): Promise<Uint8Array>;
  writeBytes(p: string, bytes: Uint8Array): Promise<void>;
  listDir(p: string): Promise<{ name: string; dir: boolean }[]>;
}

export const TRASH = ".corbeille";
const SPEC = ".spec.json";

/** Suffixes composés gardés entiers : `x.spec.json` → [`x`, `.spec.json`]. */
export function splitName(name: string): [string, string] {
  const m = /^(.+?)((?:\.spec|\.cell)?\.[A-Za-z0-9]+)$/.exec(name);
  return m ? [m[1]!, m[2]!] : [name, ""];
}

/** Premier nom libre : `x`, `x 2`, `x 3`… */
export async function freePath(disk: Disk, dir: string, name: string, folder = false): Promise<string> {
  const [stem, ext] = folder ? [name, ""] : splitName(name);
  for (let n = 1; ; n++) {
    const target = path.join(dir, n > 1 ? `${stem} ${n}${ext}` : name);
    if (!(await disk.exists(target))) return target;
  }
}

const slashed = (p: string) => path.normalize(p).replaceAll("\\", "/").toLowerCase();
const assetsOf = (file: string) => `${file.slice(0, -SPEC.length)}.assets`;
const isSpec = (file: string) => file.toLowerCase().endsWith(SPEC);

/** Chemins relatifs d'un document recalculés pour son nouvel emplacement ; le reste du texte ne bouge pas. */
export function relocate(text: string, from: string, to: string, moved?: [string, string]): string {
  let doc: { assets?: Record<string, { path?: unknown }>; objects?: Record<string, { type?: string; props?: { source?: { file?: unknown } } }> };
  try { doc = JSON.parse(text); } catch { return text; }
  const changes = new Map<string, string>();
  const oldAssets = `${path.basename(assetsOf(from))}/`, newAssets = `${path.basename(assetsOf(to))}/`;
  for (const a of Object.values(doc.assets ?? {})) {
    if (typeof a.path === "string" && a.path.startsWith(oldAssets)) changes.set(a.path, newAssets + a.path.slice(oldAssets.length));
  }
  for (const o of Object.values(doc.objects ?? {})) {
    const file = o.type === "block" ? o.props?.source?.file : undefined;
    if (typeof file !== "string") continue;
    let source = path.resolve(path.dirname(from), file);
    // Une source qui fait partie du dossier déplacé suit le mouvement.
    if (moved && slashed(source).startsWith(`${slashed(moved[0])}/`)) source = moved[1] + source.slice(moved[0].length);
    changes.set(file, path.relative(path.dirname(to), source));
  }
  for (const [old, next] of changes) if (old !== next) text = text.replaceAll(JSON.stringify(old), JSON.stringify(next));
  return text;
}

/** Déplace ou renomme un fichier ou un dossier vers `to`, qui doit être libre. */
export async function move(disk: Disk, from: string, to: string, folder: boolean): Promise<void> {
  if (from === to) return;
  const norm = slashed;
  if (folder && `${norm(to)}/`.startsWith(`${norm(from)}/`) && norm(to) !== norm(from)) throw new Error("Un dossier ne peut pas être rangé dans lui-même.");
  if (norm(from) !== norm(to) && (await disk.exists(to))) throw new Error(`« ${path.basename(to)} » existe déjà.`);
  const spec = !folder && isSpec(from) && isSpec(to);
  const assets = spec && (await disk.exists(assetsOf(from)));
  if (assets && norm(assetsOf(from)) !== norm(assetsOf(to)) && (await disk.exists(assetsOf(to)))) throw new Error(`« ${path.basename(assetsOf(to))} » existe déjà.`);
  await disk.rename(from, to);
  if (assets) await disk.rename(assetsOf(from), assetsOf(to));
  if (spec) {
    const text = await disk.readText(to), next = relocate(text, from, to);
    if (next !== text) await disk.writeText(to, next);
  }
  if (folder) await relocateTree(disk, from, to, to);
}

/** Documents SPEC d'un dossier déplacé ou copié : leurs liens vers l'extérieur sont recalculés. */
async function relocateTree(disk: Disk, from: string, to: string, dir: string): Promise<void> {
  for (const e of await disk.listDir(dir)) {
    const now = path.join(dir, e.name);
    if (e.dir) await relocateTree(disk, from, to, now);
    else if (isSpec(e.name)) {
      const text = await disk.readText(now), next = relocate(text, from + now.slice(to.length), now, [from, to]);
      if (next !== text) await disk.writeText(now, next);
    }
  }
}

async function copyTree(disk: Disk, from: string, to: string): Promise<void> {
  await disk.mkdir(to);
  for (const e of await disk.listDir(from)) {
    if (e.dir) await copyTree(disk, path.join(from, e.name), path.join(to, e.name));
    else await disk.writeBytes(path.join(to, e.name), await disk.readBytes(path.join(from, e.name)));
  }
}

/** Copie à côté de l'original ; renvoie son chemin. */
export async function duplicate(disk: Disk, from: string, folder: boolean): Promise<string> {
  const to = await freePath(disk, path.dirname(from), path.basename(from), folder);
  if (folder) { await copyTree(disk, from, to); await relocateTree(disk, from, to, to); return to; }
  if (!isSpec(from)) { await disk.writeBytes(to, await disk.readBytes(from)); return to; }
  if (await disk.exists(assetsOf(from))) await copyTree(disk, assetsOf(from), assetsOf(to));
  await disk.writeText(to, relocate(await disk.readText(from), from, to));
  return to;
}

/** Met à la corbeille (`data/.corbeille/`) ; renvoie le nouvel emplacement. */
export async function trash(disk: Disk, data: string, target: string, folder: boolean): Promise<string> {
  const bin = path.join(data, TRASH);
  await disk.mkdir(bin);
  const to = await freePath(disk, bin, path.basename(target), folder);
  await move(disk, target, to, folder);
  return to;
}
