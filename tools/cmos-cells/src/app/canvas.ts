import { LAYER_STYLE } from "../core/svg.ts";
import type { Layer, Shape } from "../core/types.ts";
import type { Store } from "./store.ts";

/**
 * Zone de travail : layout en SVG, grille en λ, retouche à la souris (F7).
 *
 *   Sélection (V) : clic = choisir (Maj : ajouter), glisser = déplacer, poignées = redimensionner (grille 1 λ).
 *   Rectangle (R) : glisser pour dessiner sur la couche active.
 *   Molette : défiler (Maj : horizontalement) ; Ctrl + molette : zoom autour du pointeur ;
 *   bouton du milieu ou Espace + glisser : déplacer la vue.
 *
 * Le rendu est entièrement recalculé à chaque changement (quelques centaines de rectangles au plus) ; la
 * détection des clics est géométrique (pas d'écouteur par forme).
 */

export type Tool = "select" | "rect";
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/** Ordre de dessin (le contact au-dessus du métal pour rester visible). */
const DRAW: Layer[] = ["nwell", "pdiff", "ndiff", "poly", "metal1", "contact"];
const NS = "http://www.w3.org/2000/svg";
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

interface Drag {
  kind: "move" | "resize" | "draw" | "pan";
  startX: number; startY: number; // λ (pan : px)
  originals?: Shape[];
  handle?: Handle;
  view?: { tx: number; ty: number };
  preview?: Shape[];
  moved: boolean;
}

export class Canvas {
  readonly svg: SVGSVGElement;
  tool: Tool = "select";
  /** Pixels par λ, translation de l'origine en pixels. */
  private s = 8;
  private tx = 40;
  private ty = 40;
  private drag: Drag | null = null;
  private space = false;
  private readonly host: HTMLElement;
  private readonly store: Store;
  private readonly onCursor: (x: number | null, y: number | null) => void;
  /** Rappel après un changement de vue (zoom). */
  onView: (zoom: number) => void = () => {};

  constructor(host: HTMLElement, store: Store, onCursor: (x: number | null, y: number | null) => void) {
    this.host = host;
    this.store = store;
    this.onCursor = onCursor;
    this.svg = document.createElementNS(NS, "svg");
    this.svg.setAttribute("class", "canvas");
    host.append(this.svg);
    new ResizeObserver(() => this.render()).observe(host);
    this.svg.addEventListener("pointerdown", e => this.down(e));
    this.svg.addEventListener("pointermove", e => this.move(e));
    this.svg.addEventListener("pointerup", e => this.up(e));
    this.svg.addEventListener("pointerleave", () => this.onCursor(null, null));
    this.svg.addEventListener("wheel", e => this.wheel(e), { passive: false });
    addEventListener("keydown", e => { if (e.key === " " && !isTyping(e)) { this.space = true; this.svg.classList.add("pan"); } });
    addEventListener("keyup", e => { if (e.key === " ") { this.space = false; this.svg.classList.remove("pan"); } });
  }

  /* ---------- Vue ---------- */

  /** Cadre toute la cellule. */
  fit(): void {
    const l = this.store.cell.layout, r = this.host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.s = Math.max(1, Math.min((r.width - 60) / l.width, (r.height - 60) / l.height, 40));
    this.tx = (r.width - l.width * this.s) / 2;
    this.ty = (r.height - l.height * this.s) / 2;
    this.render();
  }

  zoomBy(f: number, cx?: number, cy?: number): void {
    const r = this.host.getBoundingClientRect();
    const px = cx ?? r.width / 2, py = cy ?? r.height / 2;
    const ns = Math.max(0.5, Math.min(120, this.s * f));
    this.tx = px - ((px - this.tx) / this.s) * ns;
    this.ty = py - ((py - this.ty) / this.s) * ns;
    this.s = ns;
    this.render();
  }

  get zoom(): number { return this.s; }

  private toLambda(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.tx) / this.s, y: (e.clientY - r.top - this.ty) / this.s };
  }

  /* ---------- Rendu ---------- */

  private shapesForRender(): Shape[] {
    const shapes = this.store.cell.layout.shapes;
    const p = this.drag?.preview;
    if (!p || this.drag?.kind === "draw") return shapes;
    const byId = new Map(p.map(s => [s.id, s]));
    return shapes.map(s => byId.get(s.id) ?? s);
  }

  render(): void {
    const { cell, analysis, selection, hidden } = this.store;
    const l = cell.layout, s = this.s;
    const shapes = this.shapesForRender();
    const parts: string[] = [];
    parts.push(`<defs>
      <pattern id="g1" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#E5E7EB" stroke-width="1" vector-effect="non-scaling-stroke"/></pattern>
      <pattern id="g5" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="#D1D5DB" stroke-width="1" vector-effect="non-scaling-stroke"/></pattern>
    </defs>`);
    parts.push(`<g transform="translate(${this.tx} ${this.ty}) scale(${s})">`);
    const ext = 400;
    if (s >= 5) parts.push(`<rect x="${-ext}" y="${-ext}" width="${l.width + 2 * ext}" height="${l.height + 2 * ext}" fill="url(#g1)"/>`);
    if (s >= 1.5) parts.push(`<rect x="${-ext}" y="${-ext}" width="${l.width + 2 * ext}" height="${l.height + 2 * ext}" fill="url(#g5)"/>`);
    parts.push(`<rect x="0" y="0" width="${l.width}" height="${l.height}" fill="none" stroke="#6B7280" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`);
    for (const layer of DRAW) {
      if (hidden.has(layer)) continue;
      const st = LAYER_STYLE[layer];
      parts.push(`<g fill="${st.fill}" fill-opacity="${st.opacity}" stroke="${st.stroke}" stroke-width="1" vector-effect="non-scaling-stroke">`);
      for (const r of shapes) if (r.layer === layer)
        parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" vector-effect="non-scaling-stroke"/>`);
      parts.push("</g>");
    }
    // Étiquettes des ports.
    const fs = Math.max(1.2, 11 / s);
    parts.push(`<g font-family="Consolas,'Cascadia Code',monospace" font-size="${fs}" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#111827" stroke="#fff" stroke-width="${fs / 4}" paint-order="stroke">`);
    for (const lb of l.labels) parts.push(`<text x="${lb.x}" y="${lb.y}">${esc(lb.text)}</text>`);
    parts.push("</g>");
    // Erreurs DRC.
    const pad = 4 / s;
    for (const e of analysis.drc)
      parts.push(`<rect class="drc" x="${e.x - pad}" y="${e.y - pad}" width="${e.w + 2 * pad}" height="${e.h + 2 * pad}" fill="rgba(239,68,68,.12)" stroke="#DC2626" stroke-width="2" stroke-dasharray="4 2" vector-effect="non-scaling-stroke"><title>${esc(e.message)}</title></rect>`);
    // Sélection et poignées.
    for (const r of shapes) if (selection.has(r.id))
      parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="#E8590C" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
    const one = this.single(shapes);
    if (one) for (const [, hx, hy] of handles(one)) {
      const h = 7 / s;
      parts.push(`<rect x="${hx - h / 2}" y="${hy - h / 2}" width="${h}" height="${h}" fill="#fff" stroke="#E8590C" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`);
    }
    if (this.drag?.kind === "draw" && this.drag.preview?.[0]) {
      const r = this.drag.preview[0], st = LAYER_STYLE[r.layer];
      parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${st.fill}" fill-opacity=".5" stroke="${st.stroke}" stroke-width="1.5" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/>`);
    }
    parts.push("</g>");
    this.svg.innerHTML = parts.join("");
    this.onView(this.s);
  }

  private single(shapes: Shape[]): Shape | null {
    if (this.store.selection.size !== 1) return null;
    const id = [...this.store.selection][0]!;
    return shapes.find(s => s.id === id) ?? null;
  }

  /* ---------- Détection ---------- */

  /** Forme sous le point (la plus haute dans l'ordre de dessin ; à égalité, la plus petite). */
  private hit(x: number, y: number): Shape | null {
    let best: Shape | null = null, bestRank = -1;
    for (const r of this.store.cell.layout.shapes) {
      if (this.store.hidden.has(r.layer)) continue;
      if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue;
      const rank = DRAW.indexOf(r.layer) * 1e6 - r.w * r.h;
      if (rank > bestRank) { best = r; bestRank = rank; }
    }
    return best;
  }

  private hitHandle(x: number, y: number): Handle | null {
    const one = this.single(this.store.cell.layout.shapes);
    if (!one) return null;
    const tol = 6 / this.s;
    for (const [h, hx, hy] of handles(one)) if (Math.abs(x - hx) <= tol && Math.abs(y - hy) <= tol) return h;
    return null;
  }

  /* ---------- Pointeur ---------- */

  private down(e: PointerEvent): void {
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.svg.setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && this.space)) {
      this.drag = { kind: "pan", startX: e.clientX, startY: e.clientY, view: { tx: this.tx, ty: this.ty }, moved: false };
      return;
    }
    if (e.button !== 0) return;
    const p = this.toLambda(e), sx = Math.round(p.x), sy = Math.round(p.y);
    if (this.tool === "rect") {
      this.drag = { kind: "draw", startX: sx, startY: sy, moved: false, preview: [] };
      return;
    }
    const h = this.hitHandle(p.x, p.y);
    if (h) {
      this.drag = { kind: "resize", handle: h, startX: sx, startY: sy, originals: this.store.selected.map(s => ({ ...s })), moved: false };
      return;
    }
    const hit = this.hit(p.x, p.y);
    const sel = this.store.selection;
    if (!hit) { if (!e.shiftKey && sel.size) { sel.clear(); this.store.changed(); } return; }
    if (e.shiftKey) { if (sel.has(hit.id)) sel.delete(hit.id); else sel.add(hit.id); this.store.changed(); return; }
    if (!sel.has(hit.id)) { sel.clear(); sel.add(hit.id); this.store.changed(); }
    this.drag = { kind: "move", startX: sx, startY: sy, originals: this.store.selected.map(s => ({ ...s })), moved: false };
  }

  private move(e: PointerEvent): void {
    const p = this.toLambda(e);
    this.onCursor(p.x, p.y);
    const d = this.drag;
    if (!d) {
      const h = this.tool === "select" ? this.hitHandle(p.x, p.y) : null;
      this.svg.style.cursor = this.space ? "grab" : this.tool === "rect" ? "crosshair" : h ? CURSOR[h] : this.hit(p.x, p.y) ? "move" : "default";
      return;
    }
    if (d.kind === "pan") {
      this.tx = d.view!.tx + e.clientX - d.startX;
      this.ty = d.view!.ty + e.clientY - d.startY;
      this.render();
      return;
    }
    const x = Math.round(p.x), y = Math.round(p.y), dx = x - d.startX, dy = y - d.startY;
    if (dx || dy) d.moved = true;
    if (d.kind === "move") d.preview = d.originals!.map(s => ({ ...s, x: s.x + dx, y: s.y + dy }));
    else if (d.kind === "resize") d.preview = d.originals!.map(s => resize(s, d.handle!, dx, dy));
    else if (d.kind === "draw") {
      const r = { x: Math.min(d.startX, x), y: Math.min(d.startY, y), w: Math.abs(dx), h: Math.abs(dy) };
      d.preview = [{ id: "_new", layer: this.store.activeLayer, ...r }];
    }
    this.render();
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (this.svg.hasPointerCapture(e.pointerId)) this.svg.releasePointerCapture(e.pointerId);
    if (!d || d.kind === "pan" || !d.moved || !d.preview?.length) { this.render(); return; }
    if (d.kind === "draw") {
      const r = d.preview[0]!;
      if (r.w < 1 || r.h < 1) { this.render(); return; }
      const id = this.store.nextId();
      this.store.editLayout(shapes => { shapes.push({ ...r, id }); });
      this.store.selection.clear();
      this.store.selection.add(id);
      this.store.changed();
      return;
    }
    const byId = new Map(d.preview.map(s => [s.id, s]));
    this.store.editLayout(shapes => shapes.map(s => byId.get(s.id) ?? s));
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const r = this.svg.getBoundingClientRect();
      this.zoomBy(Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
      return;
    }
    if (e.shiftKey) this.tx -= e.deltaY || e.deltaX;
    else { this.tx -= e.deltaX; this.ty -= e.deltaY; }
    this.render();
  }
}

const CURSOR: Record<Handle, string> = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };

function handles(r: Shape): [Handle, number, number][] {
  const x2 = r.x + r.w, y2 = r.y + r.h, mx = r.x + r.w / 2, my = r.y + r.h / 2;
  return [["nw", r.x, r.y], ["n", mx, r.y], ["ne", x2, r.y], ["e", x2, my], ["se", x2, y2], ["s", mx, y2], ["sw", r.x, y2], ["w", r.x, my]];
}

/** Redimensionne par une poignée ; la forme garde au moins 1 λ dans chaque direction. */
function resize(s: Shape, h: Handle, dx: number, dy: number): Shape {
  let { x, y, w, h: hh } = s;
  if (h.includes("w")) { const nx = Math.min(x + dx, x + w - 1); w += x - nx; x = nx; }
  if (h.includes("e")) w = Math.max(1, w + dx);
  if (h.includes("n")) { const ny = Math.min(y + dy, y + hh - 1); hh += y - ny; y = ny; }
  if (h.includes("s")) hh = Math.max(1, hh + dy);
  return { ...s, x, y, w, h: hh };
}

export const isTyping = (e: Event): boolean => {
  const t = e.target instanceof Element ? e.target : null;
  return !!t?.closest("input,select,textarea,[contenteditable]");
};
