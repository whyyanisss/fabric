import { LAYER_STYLE } from "../core/svg.ts";
import { bbox } from "../core/report.ts";
import type { Layer, Shape } from "../core/types.ts";
import { ui } from "../../../../sdk/index.ts";
import type { Store } from "./store.ts";
import { View, type Box, type Pt } from "./view.ts";

/**
 * Éditeur du layout (grille de 1 λ).
 *   Sélection (V) : clic choisit le groupe (Alt : la forme seule), Maj ajoute, rectangle ; glisser déplace ;
 *                   poignées pour redimensionner une forme.
 *   Fil (W) : sur la couche active, un clic par coude (Maj : vertical d'abord) ; double-clic ou Entrée termine.
 *   Rectangle (R), Contact (C : métal 1 vers poly ou diffusion), Via (X : métal 1 vers métal 2), Étiquette (T).
 * Les fils guides (pointillés) montrent les liaisons du schéma qui manquent.
 */

export type LayoutTool = "select" | "wire" | "rect" | "contact" | "via" | "label";
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const CONDUCTORS: Layer[] = ["metal1", "metal2", "poly", "ndiff", "pdiff"];

/** Ordre de dessin (contacts et vias au-dessus de leurs métaux). */
const DRAW: Layer[] = ["nwell", "pdiff", "ndiff", "poly", "metal1", "contact", "metal2", "via1"];
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const round = (p: Pt): Pt => ({ x: Math.round(p.x) + 0, y: Math.round(p.y) + 0 });

type Drag =
  | { kind: "move"; from: Pt; delta: Pt }
  | { kind: "resize"; handle: Handle; from: Pt; original: Shape; preview: Shape }
  | { kind: "draw"; from: Pt; to: Pt }
  | { kind: "box"; from: Pt; to: Pt; add: boolean };

export class LayoutView extends View {
  tool: LayoutTool = "select";
  /** Largeur du fil choisie, par couche. */
  private readonly widths = new Map<Layer, number>();
  private drag: Drag | null = null;
  private draft: Pt[] = [];
  private pointer: Pt | null = null;
  private vertical = false;
  private readonly store: Store;
  onTool: (t: LayoutTool) => void = () => {};

  constructor(host: HTMLElement, store: Store) {
    super(host, 8, [0.6, 120]);
    this.store = store;
  }

  setTool(t: LayoutTool): void {
    this.tool = t;
    this.draft = [];
    this.onTool(t);
    this.render();
  }

  bounds(): Box {
    const b = bbox(this.store.cell.layout);
    return b.w ? b : { x: 0, y: 0, w: 60, h: 60 };
  }

  /** Taille d'un plot qui entoure un contact ou un via. */
  private get pad(): number {
    const r = this.store.cell.rules;
    return r.layers.contact.width + 2 * r.transistor.metalOverContact;
  }

  width(layer: Layer = this.store.activeLayer): number {
    const min = this.store.cell.rules.layers[layer].width;
    return this.widths.get(layer) ?? (layer === "poly" ? min : Math.max(min, this.pad));
  }
  setWidth(w: number): void {
    if (Number.isInteger(w) && w > 0) this.widths.set(this.store.activeLayer, w);
    this.render();
  }

  /* ---------- Rendu ---------- */

  private shown(): Shape[] {
    const shapes = this.store.cell.layout.shapes, d = this.drag;
    if (d?.kind === "move") return shapes.map(s => (this.store.selection.has(s.id) ? { ...s, x: s.x + d.delta.x, y: s.y + d.delta.y } : s));
    if (d?.kind === "resize") return shapes.map(s => (s.id === d.preview.id ? d.preview : s));
    return shapes;
  }

  /** Rectangles d'un fil passant par `points`. */
  private segments(points: Pt[], layer: Layer): Omit<Shape, "id">[] {
    const w = this.width(layer), half = Math.floor(w / 2), out: Omit<Shape, "id">[] = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      out.push({ layer, x: Math.min(a.x, b.x) - half, y: Math.min(a.y, b.y) - half, w: Math.abs(b.x - a.x) + w, h: Math.abs(b.y - a.y) + w });
    }
    return out;
  }

  private path(to: Pt): Pt[] {
    const last = this.draft[this.draft.length - 1];
    if (!last) return [to];
    const bend = this.vertical ? { x: last.x, y: to.y } : { x: to.x, y: last.y };
    return [...this.draft, bend, to].filter((p, i, all) => !i || p.x !== all[i - 1]!.x || p.y !== all[i - 1]!.y);
  }

  render(): void {
    if (!this.visible) return;
    const { cell, analysis, selection, hidden, guides } = this.store;
    const s = this.s, shapes = this.shown();
    const rect = (r: Box, attrs: string, title = "") => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" ${attrs} vector-effect="non-scaling-stroke">${title}</rect>`;
    const parts: string[] = [];
    for (const layer of DRAW) {
      if (hidden.has(layer)) continue;
      const st = LAYER_STYLE[layer];
      parts.push(`<g fill="${st.fill}" fill-opacity="${st.opacity}" stroke="${st.stroke}" stroke-width="1">`);
      for (const r of shapes) if (r.layer === layer) parts.push(rect(r, ""));
      parts.push("</g>");
    }
    // Étiquettes des ports.
    const fs = Math.max(1.2, 11 / s);
    const drag = this.drag;
    parts.push(`<g font-family="Consolas,'Cascadia Code',monospace" font-size="${fs}" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#111827" stroke="#fff" stroke-width="${fs / 4}" paint-order="stroke">`);
    for (const l of cell.layout.labels) {
      const moving = drag?.kind === "move" && !!l.group && cell.layout.shapes.some(r => r.group === l.group && selection.has(r.id));
      parts.push(`<text x="${l.x + (moving ? drag.delta.x : 0)}" y="${l.y + (moving ? drag.delta.y : 0)}">${esc(l.text)}</text>`);
    }
    parts.push("</g>");
    // Erreurs DRC.
    const m = 4 / s;
    for (const e of analysis.drc) parts.push(rect({ x: e.x - m, y: e.y - m, w: e.w + 2 * m, h: e.h + 2 * m }, 'class="drc" fill="rgba(239,68,68,.12)" stroke="#DC2626" stroke-width="2" stroke-dasharray="4 2"', `<title>${esc(e.message)}</title>`));
    // Fils guides.
    if (guides && !drag) for (const g of analysis.lvs.flylines) {
      parts.push(`<g stroke="#F44844" fill="#F44844"><line x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" stroke-width="1.5" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>`
        + `<circle cx="${g.x1}" cy="${g.y1}" r="${3 / s}" stroke="none"/><circle cx="${g.x2}" cy="${g.y2}" r="${3 / s}" stroke="none"/>`
        + `<text x="${(g.x1 + g.x2) / 2}" y="${(g.y1 + g.y2) / 2}" font-family="Consolas,monospace" font-size="${Math.max(1, 10 / s)}" text-anchor="middle" stroke="#fff" stroke-width="${2.5 / s}" paint-order="stroke">${esc(g.net)}</text></g>`);
    }
    // Sélection et poignées.
    for (const r of shapes) if (selection.has(r.id)) parts.push(rect(r, 'fill="none" stroke="#F44844" stroke-width="2"'));
    const one = this.single(shapes);
    if (one) for (const [, hx, hy] of handles(one)) {
      const h = 7 / s;
      parts.push(rect({ x: hx - h / 2, y: hy - h / 2, w: h, h }, 'fill="#fff" stroke="#F44844" stroke-width="1.5"'));
    }
    // Aperçus.
    const ghost = (r: Omit<Shape, "id">) => { const st = LAYER_STYLE[r.layer]; return rect(r, `fill="${st.fill}" fill-opacity=".5" stroke="${st.stroke}" stroke-width="1.5" stroke-dasharray="3 2"`); };
    const p = this.pointer;
    if (this.tool === "wire" && p) parts.push(...(this.draft.length ? this.segments(this.path(p), this.store.activeLayer) : this.segments([p, p], this.store.activeLayer)).map(ghost));
    if ((this.tool === "contact" || this.tool === "via") && p) parts.push(...this.stamp(this.tool, p).map(ghost));
    if (drag?.kind === "draw") parts.push(ghost({ layer: this.store.activeLayer, ...span(drag.from, drag.to) }));
    if (drag?.kind === "box") parts.push(rect(span(drag.from, drag.to), 'fill="rgba(244,72,68,.08)" stroke="#F44844" stroke-width="1"'));
    this.paint(parts.join(""), { id: "lay", fine: 1, coarse: 5 });
  }

  private single(shapes: Shape[]): Shape | null {
    if (this.store.selection.size !== 1) return null;
    const id = [...this.store.selection][0]!;
    return shapes.find(s => s.id === id) ?? null;
  }

  /* ---------- Détection ---------- */

  /** Forme sous le point : la plus haute dans l'ordre de dessin, à égalité la plus petite. */
  private hit(p: Pt): Shape | null {
    let best: Shape | null = null, rank = -Infinity;
    for (const r of this.store.cell.layout.shapes) {
      if (this.store.hidden.has(r.layer) || p.x < r.x || p.x > r.x + r.w || p.y < r.y || p.y > r.y + r.h) continue;
      const k = DRAW.indexOf(r.layer) * 1e6 - r.w * r.h;
      if (k > rank) { best = r; rank = k; }
    }
    return best;
  }

  private hitHandle(p: Pt): Handle | null {
    const one = this.single(this.store.cell.layout.shapes);
    if (!one) return null;
    const tol = 6 / this.s;
    for (const [h, hx, hy] of handles(one)) if (Math.abs(p.x - hx) <= tol && Math.abs(p.y - hy) <= tol) return h;
    return null;
  }

  /* ---------- Dessin ---------- */

  /** Contact (avec plot de poly si on le pose sur du poly) ou via, centré sur `p`. */
  private stamp(kind: "contact" | "via", p: Pt): Omit<Shape, "id">[] {
    const r = this.store.cell.rules, pad = this.pad, half = pad / 2;
    const square = (layer: Layer, size: number): Omit<Shape, "id"> => ({ layer, x: p.x - Math.floor(size / 2), y: p.y - Math.floor(size / 2), w: size, h: size });
    if (kind === "via") return [square("metal1", pad), square("metal2", pad), square("via1", r.layers.via1.width)];
    const onPoly = this.store.cell.layout.shapes.some(s => s.layer === "poly" && p.x >= s.x - half && p.x <= s.x + s.w + half && p.y >= s.y - half && p.y <= s.y + s.h + half);
    return [...(onPoly ? [square("poly", pad)] : []), square("metal1", pad), square("contact", r.layers.contact.width)];
  }

  private append(list: Omit<Shape, "id">[], grouped: boolean): void {
    if (!list.length) return;
    const ids: string[] = [];
    this.store.editLayout(shapes => {
      const used = new Set(shapes.map(s => s.id));
      let n = shapes.length;
      let group = 1;
      while (shapes.some(s => s.group === `g${group}`)) group++;
      for (const r of list) {
        do n++; while (used.has(`s${n}`));
        used.add(`s${n}`);
        ids.push(`s${n}`);
        shapes.push({ id: `s${n}`, ...r, ...(grouped ? { group: `g${group}` } : {}) });
      }
    });
    this.store.selection = new Set(ids);
    this.store.changed();
  }

  finishWire(): void {
    const points = this.draft;
    this.draft = [];
    if (points.length > 1) this.append(this.segments(points, this.store.activeLayer), false);
    else this.render();
  }

  cancel(): boolean {
    if (this.draft.length) { this.draft = []; this.render(); return true; }
    if (this.tool !== "select") { this.setTool("select"); return true; }
    return false;
  }

  private async toggleLabel(p: Pt): Promise<void> {
    const labels = this.store.cell.layout.labels;
    const near = labels.findIndex(l => Math.abs(l.x - p.x) <= 1.5 && Math.abs(l.y - p.y) <= 1.5);
    if (near >= 0) {
      const text = labels[near]!.text;
      this.store.editLayout((_s, l) => { l.splice(near, 1); });
      ui.toast(`Étiquette « ${text} » retirée.`, { ms: 2000 });
      return;
    }
    const under = this.hit(p);
    if (!under || !CONDUCTORS.includes(under.layer)) { ui.toast("Pose l'étiquette sur un conducteur (métal, poly ou diffusion).", { kind: "warn" }); return; }
    const ports = this.store.analysis.circuit.ports;
    const name = await ui.pick({ title: "Port à nommer ici", items: ports.map(n => ({ id: n, label: n, description: labels.some(l => l.text === n) ? "déjà posé ailleurs" : "" })) });
    if (name) this.store.editLayout((_s, l) => { l.push({ text: name, x: p.x, y: p.y, port: true, ...(under.group ? { group: under.group } : {}) }); });
  }

  /* ---------- Pointeur ---------- */

  protected down(e: PointerEvent, p: Pt): void {
    const at = round(p);
    switch (this.tool) {
      case "rect": this.drag = { kind: "draw", from: at, to: at }; return;
      case "wire": {
        this.vertical = e.shiftKey;
        const last = this.draft[this.draft.length - 1];
        if (last && last.x === at.x && last.y === at.y) { this.finishWire(); return; }
        this.draft = this.path(at);
        this.render();
        return;
      }
      case "contact": case "via": this.append(this.stamp(this.tool, at), true); return;
      case "label": void this.toggleLabel(p); return;
    }
    const h = this.hitHandle(p), sel = this.store.selection;
    if (h) {
      const o = this.store.selected[0]!;
      this.drag = { kind: "resize", handle: h, from: at, original: { ...o }, preview: { ...o } };
      return;
    }
    const hit = this.hit(p);
    if (!hit) {
      if (!e.shiftKey && sel.size) { sel.clear(); this.store.changed(); }
      this.drag = { kind: "box", from: p, to: p, add: e.shiftKey };
      return;
    }
    const group = !e.altKey && hit.group ? this.store.cell.layout.shapes.filter(s => s.group === hit.group).map(s => s.id) : [hit.id];
    if (e.shiftKey) {
      const remove = sel.has(hit.id);
      for (const id of group) if (remove) sel.delete(id); else sel.add(id);
      this.store.changed();
      return;
    }
    if (!sel.has(hit.id) || e.altKey) { this.store.selection = new Set(group); this.store.changed(); }
    this.drag = { kind: "move", from: at, delta: { x: 0, y: 0 } };
  }

  protected move(e: PointerEvent, p: Pt): void {
    const at = round(p), moved = !this.pointer || at.x !== this.pointer.x || at.y !== this.pointer.y;
    this.pointer = at;
    this.vertical = e.shiftKey;
    const d = this.drag;
    if (!d) {
      const h = this.tool === "select" ? this.hitHandle(p) : null;
      this.svg.style.cursor = this.space ? "grab" : this.tool !== "select" ? "crosshair" : h ? CURSOR[h] : this.hit(p) ? "move" : "default";
      if (moved && (this.tool === "wire" || this.tool === "contact" || this.tool === "via")) this.render();
      return;
    }
    if (d.kind === "box") d.to = p;
    else if (!moved) return;
    else if (d.kind === "draw") d.to = at;
    else if (d.kind === "move") d.delta = { x: at.x - d.from.x, y: at.y - d.from.y };
    else d.preview = resize(d.original, d.handle, at.x - d.from.x, at.y - d.from.y);
    this.render();
  }

  protected up(_e: PointerEvent, _p: Pt): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === "move") { if (d.delta.x || d.delta.y) this.store.moveShapes(this.store.selection, d.delta.x, d.delta.y); else this.render(); }
    else if (d.kind === "resize") {
      const r = d.preview;
      if (JSON.stringify(r) !== JSON.stringify(d.original)) this.store.editLayout(shapes => ({ shapes: shapes.map(s => (s.id === r.id ? r : s)) }));
      else this.render();
    } else if (d.kind === "draw") {
      const r = span(d.from, d.to);
      if (r.w >= 1 && r.h >= 1) this.append([{ layer: this.store.activeLayer, ...r }], false);
      else this.render();
    } else {
      const box = span(d.from, d.to);
      if (box.w > 0.3 || box.h > 0.3) {
        if (!d.add) this.store.selection.clear();
        for (const s of this.store.cell.layout.shapes)
          if (!this.store.hidden.has(s.layer) && s.x >= box.x && s.y >= box.y && s.x + s.w <= box.x + box.w && s.y + s.h <= box.y + box.h) this.store.selection.add(s.id);
      }
      this.store.changed();
    }
  }

  protected override double(_p: Pt): void { if (this.tool === "wire") this.finishWire(); }
}

const span = (a: Pt, b: Pt): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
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
