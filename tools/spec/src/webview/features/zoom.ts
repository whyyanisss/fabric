import { PX_PER_MM } from "../canvas/workspace.ts";
import { render } from "../app/chrome.ts";
import { currentPage, sel, workspace, ws } from "../app/context.ts";
import { closeEditor, editor } from "./text.ts";

/** Zoom de la zone de travail. */

export let zoom = 1;

/**
 * Ajustement suivi quand la zone de travail change de largeur : `auto` (100 %, ou moins si la page ne tient pas en
 * largeur), page entière, largeur de page ; null dès qu'un zoom est choisi à la main.
 */
export type FitMode = "auto" | "page" | "width";
export let fitMode: FitMode | null = "auto";


export const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4];
export const ZOOM_MIN = 0.1, ZOOM_MAX = 4;

/* ---------- Zoom ---------- */

/** Change le zoom en gardant fixe le point (cx, cy) de la zone de travail (par défaut, son centre). */
export function setZoom(z: number, cx = ws.clientWidth / 2, cy = ws.clientHeight / 2): void {
  fitMode = null;
  z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  if (Math.abs(z - zoom) < 1e-4) return;
  closeEditor(true);
  sel.cancel();
  const fx = (ws.scrollLeft + cx) / ws.scrollWidth, fy = (ws.scrollTop + cy) / ws.scrollHeight;
  zoom = z;
  workspace.invalidate();
  render();
  ws.scrollLeft = fx * ws.scrollWidth - cx;
  ws.scrollTop = fy * ws.scrollHeight - cy;
}

export const stepZoom = (dir: 1 | -1) => setZoom(dir > 0 ? ZOOMS.find(z => z > zoom + 1e-6) ?? ZOOM_MAX : [...ZOOMS].reverse().find(z => z < zoom - 1e-6) ?? ZOOM_MIN);

/** Zoom qui ajuste la page courante ; la barre de défilement est toujours comptée (sinon il hésiterait à la frontière). */
function fitted(mode: FitMode): number | null {
  const p = currentPage();
  if (!p) return null;
  const across = (margin: number) => (ws.offsetWidth - 17 - margin) / (p.size.w * PX_PER_MM);
  if (mode === "auto") return Math.min(1, across(24));
  return mode === "width" ? across(64) : Math.min(across(64), (ws.clientHeight - 64) / (p.size.h * PX_PER_MM));
}

/** Ajuste le zoom à la page courante ; l'ajustement suit ensuite la largeur de la fenêtre. */
export function fit(mode: FitMode): void {
  const p = currentPage(), z = fitted(mode);
  if (!p || z === null) return;
  setZoom(z);
  fitMode = mode;
  requestAnimationFrame(() => { workspace.scrollToPage(p.id, false); workspace.centerHorizontally(p.id); });
}

let retry: ReturnType<typeof setTimeout> | undefined;
/** La zone de travail a changé de taille : reprend l'ajustement choisi, sans quitter l'endroit regardé. */
export function refit(): void {
  clearTimeout(retry);
  const mode = fitMode;
  if (!mode) return;
  if (editor || sel.g) { retry = setTimeout(refit, 400); return; } // changer de zoom fermerait la saisie ou le geste
  const p = currentPage(), z = fitted(mode);
  if (!p || z === null || z <= 0) return;
  setZoom(z);
  fitMode = mode;
  workspace.centerHorizontally(p.id);
}

let opened = false;
/** Premier affichage du document. */
export function fitOnce(): void {
  if (opened) return;
  opened = true;
  refit();
}
