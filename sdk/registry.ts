import { platform } from "./platform/index.ts";
import { appRoot } from "./root.ts";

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
  /** L'outil dessine l'aperçu de ses documents pour Ctrl+K (`thumbnail.js`, voir sdk/thumbnail.ts). */
  thumbnail?: boolean;
  /** L'outil montre des fichiers qu'il ne crée pas (PDF) : ni « nouveau », ni dossier à lui. */
  viewer?: boolean;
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

export interface OpenParams { file?: string; action?: string; template?: string; name?: string; dir?: string; /** Endroit du document (places.ts). */ at?: string; /** Ce qu'on y cherche. */ q?: string }

/** Adresse de la page d'un outil, sur un fichier ou pour une action ; note aussi qu'il vient de servir. */
export function toolUrl(tool: ToolManifest, params: OpenParams = {}): URL {
  const q = new URLSearchParams();
  for (const k of ["file", "action", "template", "name", "dir", "at", "q"] as const) if (params[k]) q.set(k, params[k]);
  localStorage.setItem(USED_KEY, JSON.stringify({ ...lastUses(), [tool.id]: Date.now() }));
  return new URL(`tools/${tool.id}/index.html?${q}`, appRoot());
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
  /** Épinglé : reste à l'accueil du lanceur et ne sort jamais de la liste. */
  pin?: boolean;
}
const RECENT_KEY = "fabric.recent";

export function recentFiles(): RecentFile[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as RecentFile[]; } catch { return []; }
}

export function addRecent(path: string, tool: string): void {
  const all = recentFiles(), same = (r: RecentFile) => r.path.toLowerCase() === path.toLowerCase();
  save([{ path, tool, at: Date.now(), where: platform.files.location(path), ...(all.find(same)?.pin && { pin: true }) }, ...all.filter(r => !same(r))]);
}

/** Les 24 derniers, plus les épinglés. */
function save(list: RecentFile[]): void {
  let n = 0;
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.filter(r => r.pin || ++n <= 24)));
}

/** Épingle ou détache un fichier (qu'il soit déjà dans les récents ou non). */
export function setPin(path: string, tool: string, pin: boolean): void {
  const all = recentFiles(), low = path.toLowerCase();
  if (!all.some(r => r.path.toLowerCase() === low)) all.push({ path, tool, at: Date.now(), where: platform.files.location(path) });
  save(all.map(r => {
    if (r.path.toLowerCase() !== low) return r;
    const { pin: _, ...rest } = r;
    return pin ? { ...rest, pin } : rest;
  }));
}
export const isPinned = (path: string): boolean => recentFiles().some(r => r.pin && r.path.toLowerCase() === path.toLowerCase());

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
