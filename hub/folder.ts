import { followVersions, moveRecent, removeRecent, safeName, files, fs, path } from "../sdk/index.ts";
import { duplicate, freePath, move, splitName, trash, TRASH } from "./library.ts";

/**
 * Les fichiers d'un outil (`data/<outil>/…`), montrés dans la liste du lanceur : le dossier affiché, et ce qu'on peut
 * faire d'une ligne (renommer, ranger, dupliquer, supprimer). Supprimer met à la corbeille ; Ctrl+Z la reprend. La
 * corbeille se parcourt comme un dossier : elle note d'où vient chaque élément (`.origines.json`).
 */

export interface Entry { name: string; path: string; dir: boolean; at: number | null }

/** Dossier affiché (relatif à `data/`), retrouvé au retour d'un outil. */
const KEY = "fabric.at";
const UNDO = "fabric.trash";

let root = "";
/** `null` : l'accueil du lanceur. */
export let at: string | null = null;
export let entries: Entry[] = [];

export const inTrash = () => at === TRASH;
export const dir = () => path.join(root, at ?? "");
export const app = () => at?.split("/")[0] ?? "";

export async function init(): Promise<void> {
  root = await files.dataDir();
  at = sessionStorage.getItem(KEY);
  // Un dossier devenu illisible ne doit pas empêcher le lanceur de démarrer.
  if (at !== null) await reload().catch(() => enter(null));
}

/** Contenu visible : ni fichiers cachés, ni dossiers d'images gérés par un document SPEC. */
async function list(folder: string): Promise<{ name: string; dir: boolean }[]> {
  const all = await fs.listDir(folder);
  const names = new Set(all.map(e => e.name.toLowerCase()));
  return all
    .filter(e => !e.name.startsWith(".") && !(e.dir && e.name.toLowerCase().endsWith(".assets") && names.has(`${e.name.slice(0, -7).toLowerCase()}.spec.json`)))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, "fr", { numeric: true }));
}

export async function reload(): Promise<void> {
  if (at === null) { entries = []; return; }
  if (at !== app() && !(await fs.exists(dir()))) at = app();
  await fs.mkdir(dir());
  const found = (await list(dir())).map(e => ({ ...e, path: path.join(dir(), e.name) }));
  const times = await fs.mtimes(found.map(e => e.path));
  entries = found.map((e, i) => ({ ...e, at: times[i] ?? null }));
}

export async function enter(folder: string | null): Promise<void> {
  at = folder;
  if (folder === null) sessionStorage.removeItem(KEY);
  else sessionStorage.setItem(KEY, folder);
  await reload();
}

/** Dossier parent ; depuis le dossier de l'outil, l'accueil. */
export const parent = (): string | null => (at?.includes("/") ? at.slice(0, at.lastIndexOf("/")) : null);
export const child = (e: Entry) => `${at}/${e.name}`;

export async function newFolder(): Promise<string> {
  const target = await freePath(fs, dir(), "dossier", true);
  await fs.mkdir(target);
  await reload();
  return target;
}

/** Renvoie le nouveau chemin (l'extension est conservée). */
export async function rename(e: Entry, typed: string): Promise<string> {
  const [stem, ext] = e.dir ? [e.name, ""] : splitName(e.name);
  const name = safeName(typed);
  if (!name || name === stem) return e.path;
  const target = path.join(path.dirname(e.path), name + ext);
  await move(fs, e.path, target, e.dir);
  await followVersions(e.path, target);
  moveRecent(e.path, target);
  await reload();
  return target;
}

/** Dossiers où ranger `e` : tous ceux de l'outil, sauf lui-même, ses sous-dossiers et celui où il est déjà. */
export async function destinations(e: Entry): Promise<{ path: string; label: string }[]> {
  const out = [{ path: path.join(root, app()), label: app() }];
  const visit = async (folder: string, label: string, depth: number) => {
    for (const f of await list(folder)) {
      if (!f.dir) continue;
      const found = { path: path.join(folder, f.name), label: `${label}/${f.name}` };
      out.push(found);
      if (depth < 5) await visit(found.path, found.label, depth + 1);
    }
  };
  await visit(out[0]!.path, app(), 0);
  const own = `${path.relative(root, e.path).toLowerCase()}/`;
  return out.filter(f => f.label.toLowerCase() !== path.relative(root, path.dirname(e.path)).toLowerCase() && !`${f.label.toLowerCase()}/`.startsWith(own));
}

export async function moveInto(e: Entry, folder: string): Promise<void> {
  const target = await freePath(fs, folder, e.name, e.dir);
  await move(fs, e.path, target, e.dir);
  await followVersions(e.path, target);
  moveRecent(e.path, target);
  await reload();
}

export async function copy(e: Entry): Promise<string> {
  const target = await duplicate(fs, e.path, e.dir);
  await reload();
  return target;
}

interface Removed { from: string; to: string; dir: boolean }
const removed = (): Removed[] => { try { return JSON.parse(sessionStorage.getItem(UNDO) ?? "[]"); } catch { return []; } };

const originsFile = () => path.join(root, TRASH, ".origines.json");
/** Nom dans la corbeille → emplacement d'origine. Illisible ou absent : rien n'est su, rien n'est bloqué. */
async function origins(): Promise<Record<string, string>> {
  try { return (await fs.exists(originsFile())) ? JSON.parse(await fs.readText(originsFile())) as Record<string, string> : {}; } catch { return {}; }
}

/** Nombre d'éléments dans la corbeille. */
export const trashCount = async (): Promise<number> => (await list(path.join(root, TRASH)).catch(() => [])).length;

/** Vide la corbeille pour de bon : plus rien à reprendre. */
export async function flush(): Promise<void> {
  try { await files.emptyBin(); }
  finally { sessionStorage.removeItem(UNDO); await reload(); }
}

/** Remet un élément de la corbeille à sa place (à défaut, dans `fallback`) ; renvoie son chemin. */
export async function putBack(e: Entry, fallback: string): Promise<string> {
  const from = (await origins())[e.name] ?? path.join(root, fallback, e.name);
  await fs.mkdir(path.dirname(from));
  const target = await freePath(fs, path.dirname(from), path.basename(from), e.dir);
  await move(fs, e.path, target, e.dir);
  await followVersions(e.path, target);
  await reload();
  return target;
}

export async function remove(e: Entry): Promise<void> {
  const to = await trash(fs, root, e.path, e.dir);
  await followVersions(e.path, to);
  // Le retrait est fait : ne pas pouvoir noter l'origine n'est pas une raison d'échouer.
  await fs.writeText(originsFile(), JSON.stringify({ ...(await origins()), [path.basename(to)]: e.path }, null, 2)).catch(() => {});
  removeRecent(e.path);
  sessionStorage.setItem(UNDO, JSON.stringify([...removed(), { from: e.path, to, dir: e.dir }]));
  await reload();
}

/** Reprend le dernier élément supprimé ; renvoie son chemin, ou null s'il n'y a rien à annuler. */
export async function restore(): Promise<string | null> {
  const stack = removed();
  let last = stack.pop();
  // Déjà repris depuis la corbeille : on passe au précédent.
  while (last && (!last.to.includes(TRASH) || !(await fs.exists(last.to)))) last = stack.pop();
  if (!last) { sessionStorage.removeItem(UNDO); return null; }
  await fs.mkdir(path.dirname(last.from));
  const target = await freePath(fs, path.dirname(last.from), path.basename(last.from), last.dir);
  await move(fs, last.to, target, last.dir);
  await followVersions(last.to, target);
  sessionStorage.setItem(UNDO, JSON.stringify(stack));
  await reload();
  return target;
}
