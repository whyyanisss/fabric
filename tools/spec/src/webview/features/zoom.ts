import { PX_PER_MM } from "../canvas/workspace.ts";
import { render } from "../app/chrome.ts";
import { currentPage, sel, workspace, ws } from "../app/context.ts";
import { closeEditor } from "./text.ts";

/** Zoom de la zone de travail. */

export let zoom = 1;


export const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4];
export const ZOOM_MIN = 0.1, ZOOM_MAX = 4;

/* ---------- Zoom ---------- */

/** Change le zoom en gardant fixe le point (cx, cy) de la zone de travail (par défaut, son centre). */
export function setZoom(z: number, cx = ws.clientWidth / 2, cy = ws.clientHeight / 2): void {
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

/** Ajuste le zoom à la page courante : entière (`page`) ou en largeur. */
export function fit(mode: "page" | "width"): void {
  const p = currentPage();
  if (!p) return;
  const zw = (ws.clientWidth - 64) / (p.size.w * PX_PER_MM);
  const zh = (ws.clientHeight - 64) / (p.size.h * PX_PER_MM);
  setZoom(mode === "page" ? Math.min(zw, zh) : zw);
  requestAnimationFrame(() => { workspace.scrollToPage(p.id, false); workspace.centerHorizontally(p.id); });
}
