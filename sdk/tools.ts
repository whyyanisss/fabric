import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Window } from "@tauri-apps/api/window";
import { basename } from "./path.ts";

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
  window: { width: number; height: number };
  /** Outil en préparation : visible dans le hub, non lançable. */
  preview?: boolean;
}

let registry: Promise<ToolManifest[]> | null = null;

/** Outils installés (dist/tools.json). */
export function listTools(): Promise<ToolManifest[]> {
  registry ??= fetch(new URL("/tools.json", location.origin).href).then(r => r.json() as Promise<ToolManifest[]>);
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

/** Libellé de fenêtre stable pour un fichier : rouvrir le même fichier ramène sa fenêtre au premier plan. */
function windowLabel(tool: string, file?: string): string {
  if (!file) return `${tool}-${Date.now().toString(36)}`;
  let h = 2166136261;
  for (const c of file.toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return `${tool}-f${(h >>> 0).toString(36)}`;
}

/**
 * Ouvre un outil dans sa propre fenêtre : sur un fichier (`file`) ou pour une action (`action`, ex. « new »).
 * Une fenêtre par document : un outil qui plante n'emporte ni le hub ni les autres documents.
 */
export async function openTool(tool: ToolManifest, params: { file?: string; action?: string } = {}): Promise<void> {
  const label = windowLabel(tool.id, params.file);
  const existing = await Window.getByLabel(label);
  if (existing) {
    await existing.unminimize();
    await existing.setFocus();
    return;
  }
  const q = new URLSearchParams();
  if (params.file) q.set("file", params.file);
  if (params.action) q.set("action", params.action);
  const w = new WebviewWindow(label, {
    url: `/tools/${tool.id}/index.html?${q}`,
    title: params.file ? `${basename(params.file)} — ${tool.name}` : tool.name,
    width: tool.window.width,
    height: tool.window.height,
    minWidth: 720,
    minHeight: 480,
    center: true
  });
  await new Promise<void>((res, rej) => {
    void w.once("tauri://created", () => res());
    void w.once("tauri://error", (e: { payload: unknown }) => rej(new Error(String(e.payload))));
  });
}

/* ---------- Fichiers récents (partagés entre fenêtres : même origine, même localStorage) ---------- */

export interface RecentFile { path: string; tool: string; at: number }
const RECENT_KEY = "fabric.recent";

export function recentFiles(): RecentFile[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as RecentFile[]; } catch { return []; }
}

export function addRecent(path: string, tool: string): void {
  const list = recentFiles().filter(r => r.path.toLowerCase() !== path.toLowerCase());
  list.unshift({ path, tool, at: Date.now() });
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 24)));
}

export function removeRecent(path: string): void {
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentFiles().filter(r => r.path !== path)));
}
