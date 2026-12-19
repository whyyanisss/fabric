import { platform } from "./platform/index.ts";
import { appRoot } from "./root.ts";
import { navigate } from "./window.ts";

/**
 * Registre des outils. Chaque outil est un dossier `tools/<id>/` avec un `tool.json` (son manifeste) ; la
 * construction (scripts/build.mjs) les rassemble dans `dist/tools.json`. Le hub ne connaît aucun outil à l'avance :
 * ajouter un outil = ajouter un dossier.
 */

export interface FileType {
  /** Suffixe reconnu, ex. `.spec.json`. */
  suffix: string;
  label: string;
}

export interface ToolAction {
  /** Transmis à la fenêtre de l'outil (`?action=<id>`). */
  id: string;
  label: string;
}

export interface ToolManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  /** Description en une ligne, pour le hub (à défaut : `description`). */
  summary?: string;
  /** Couleur repère de l'outil dans le hub. */
  color: string;
  /** Icône SVG (balisage), lue depuis le fichier indiqué dans tool.json. */
  icon?: string;
  fileTypes: FileType[];
  actions: ToolAction[];
  /** Modèles d'un nouveau document, choisis dans le lanceur ; le premier est le défaut. */
  templates?: { id: string; label: string }[];
  window: { width: number; height: number };
  /** Nom du fichier unique de l'outil (sans suffixe) : le lanceur l'ouvre directement, sans liste de fichiers. */
  single?: string;
  /** Outil en préparation : visible dans le hub, non lançable. */
  preview?: boolean;
}

let registry: Promise<ToolManifest[]> | null = null;

/** Outils installés (dist/tools.json). */
export function listTools(): Promise<ToolManifest[]> {
  registry ??= fetch(new URL("tools.json", appRoot())).then(r => r.json() as Promise<ToolManifest[]>);
  return registry;
}

/** Outil qui ouvre ce fichier (suffixe le plus long gagne : `.spec.json` avant `.json`). */
export function toolForFile(tools: ToolManifest[], path: string): ToolManifest | null {
  const name = path.toLowerCase();
  let best: { t: ToolManifest; n: number } | null = null;
  for (const t of tools) for (const f of t.fileTypes) {
    if (name.endsWith(f.suffix.toLowerCase()) && (!best || f.suffix.length > best.n)) best = { t, n: f.suffix.length };
  }
  return best?.t ?? null;
}

/**
 * Ouvre un outil dans la fenêtre courante : sur un fichier (`file`) ou pour une action (`action`, ex. « new »). Le
 * document en cours est d'abord proposé à l'enregistrement.
 */
export async function openTool(tool: ToolManifest, params: { file?: string; action?: string; template?: string; name?: string; dir?: string } = {}): Promise<void> {
  const q = new URLSearchParams();
  if (params.file) q.set("file", params.file);
  if (params.action) q.set("action", params.action);
  if (params.template) q.set("template", params.template);
  if (params.name) q.set("name", params.name);
  if (params.dir) q.set("dir", params.dir);
  localStorage.setItem(USED_KEY, JSON.stringify({ ...lastUses(), [tool.id]: Date.now() }));
  await navigate(new URL(`tools/${tool.id}/index.html?${q}`, appRoot()), tool.window);
}

/* ---------- Dernière utilisation des outils ---------- */

const USED_KEY = "fabric.used";

function lastUses(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(USED_KEY) ?? "{}") as Record<string, number>; } catch { return {}; }
}

/** Le dernier outil utilisé d'abord ; ceux jamais utilisés gardent leur ordre. */
export function byLastUse(tools: ToolManifest[]): ToolManifest[] {
  const at = lastUses();
  // Un fichier récent compte aussi : l'historique d'avant `fabric.used` n'est pas perdu.
  for (const r of recentFiles()) at[r.tool] = Math.max(at[r.tool] ?? 0, r.at);
  return [...tools].sort((a, b) => (at[b.id] ?? 0) - (at[a.id] ?? 0));
}

/* ---------- Fichiers récents (partagés entre fenêtres : même origine, même localStorage) ---------- */

export interface RecentFile {
  path: string;
  tool: string;
  at: number;
  /** Emplacement en clair, noté à l'ouverture (un chemin virtuel du navigateur ne dit rien). */
  where?: string;
}
const RECENT_KEY = "fabric.recent";

export function recentFiles(): RecentFile[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as RecentFile[]; } catch { return []; }
}

export function addRecent(path: string, tool: string): void {
  const list = recentFiles().filter(r => r.path.toLowerCase() !== path.toLowerCase());
  list.unshift({ path, tool, at: Date.now(), where: platform.files.location(path) });
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 24)));
}

export function removeRecent(path: string): void {
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentFiles().filter(r => r.path !== path)));
}

/** Les récents suivent un fichier ou un dossier déplacé ou renommé. */
export function moveRecent(from: string, to: string): void {
  const old = from.toLowerCase();
  const list = recentFiles().map(r => {
    const low = r.path.toLowerCase();
    if (low !== old && !low.startsWith(`${old}\\`) && !low.startsWith(`${old}/`)) return r;
    const next = to + r.path.slice(from.length);
    return { ...r, path: next, where: platform.files.location(next) };
  });
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}
