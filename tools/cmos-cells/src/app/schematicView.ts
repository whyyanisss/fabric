import { moveItems, nextId, nextName, orthogonal, terminals, type Device, type Pin, type PinKind, type Point, type Rotation, type Schematic } from "../core/schematic.ts";
import { deviceSvg, pinSvg, schematicBody, schematicBounds } from "../core/schematicSvg.ts";
import { ui } from "../../../../sdk/index.ts";
import type { Store } from "./store.ts";
import { View, type Box, type Pt } from "./view.ts";

/**
 * Saisie du schéma.
 *   Sélection (V) : clic, Maj + clic, rectangle ; glisser déplace en gardant les fils ; glisser depuis une borne
 *                   libre trace un fil.
 *   N / P : transistor ; D : VDD ; G : GND ; I / O : entrée, sortie ; T : nom de nœud.
 *   W : fil — un clic par coude ; il se termine sur une borne ou un fil, ou par double-clic.
 *   R : tourner, X : miroir (la sélection, ou le composant à poser) ; Suppr ; Échap.
 */

export type SchTool = "select" | "nmos" | "pmos" | "vdd" | "gnd" | "input" | "output" | "label" | "wire";

type Drag =
  | { kind: "move"; from: Point; delta: Point }
  | { kind: "box"; from: Pt; to: Pt; add: boolean };

const round = (p: Pt): Point => ({ x: Math.round(p.x) + 0, y: Math.round(p.y) + 0 });
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const segmentDistance = (p: Pt, a: Point, b: Point) => {
  const x = Math.max(Math.min(a.x, b.x), Math.min(p.x, Math.max(a.x, b.x))), y = Math.max(Math.min(a.y, b.y), Math.min(p.y, Math.max(a.y, b.y)));
  return Math.hypot(p.x - x, p.y - y);
};

export class SchematicView extends View {
  tool: SchTool = "select";
  private rot: Rotation = 0;
  private flip = false;
  private drag: Drag | null = null;
  /** Fil en cours : sommets posés. */
  private draft: Point[] = [];
  private pointer: Point | null = null;
  private readonly store: Store;
  onTool: (t: SchTool) => void = () => {};

  constructor(host: HTMLElement, store: Store) {
    super(host, 14, [4, 60]);
    this.store = store;
  }

  setTool(t: SchTool): void {
    this.tool = t;
    this.draft = [];
    this.onTool(t);
    this.render();
  }

  bounds(): Box { return schematicBounds(this.store.cell.schematic); }

  render(): void {
    if (!this.visible) return;
    let s = this.store.cell.schematic;
    if (this.drag?.kind === "move") s = moveItems(s, this.store.picked, this.drag.delta.x, this.drag.delta.y);
    let body = schematicBody(s, this.store.picked);
    const p = this.pointer;
    // Aperçu : composant à poser, fil en cours, rectangle de sélection.
    if (p && this.tool !== "select" && this.tool !== "wire") {
      const ghost = this.make(this.tool, p, "");
      body += `<g opacity="0.45">${"rot" in ghost ? deviceSvg(ghost) : pinSvg(ghost)}</g>`;
    }
    if (this.draft.length) {
      const points = p ? orthogonal([...this.draft, p]) : this.draft;
      body += `<polyline points="${points.map(q => `${q.x},${q.y}`).join(" ")}" fill="none" stroke="#E8590C" stroke-width="0.14" stroke-dasharray="0.4 0.25"/>`;
    }
    if (p && (this.tool === "wire" || this.draft.length)) body += `<circle cx="${p.x}" cy="${p.y}" r="0.3" fill="none" stroke="#E8590C" stroke-width="0.1"/>`;
    if (this.drag?.kind === "box") {
      const { from, to } = this.drag;
      body += `<rect x="${Math.min(from.x, to.x)}" y="${Math.min(from.y, to.y)}" width="${Math.abs(to.x - from.x)}" height="${Math.abs(to.y - from.y)}" fill="rgba(232,89,12,.08)" stroke="#E8590C" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    }
    this.paint(`<g font-family="Consolas,'Cascadia Code',monospace">${body}</g>`, { id: "sch", fine: 1, coarse: 5, dots: true });
  }

  private make(tool: Exclude<SchTool, "select" | "wire">, at: Point, id: string, name = ""): Device | Pin {
    if (tool === "nmos" || tool === "pmos") {
      const s = this.store.cell.schematic, minW = Math.max(this.store.cell.rules.transistor.minW, 4);
      const last = [...s.devices].reverse().find(d => d.kind === tool);
      return { id, kind: tool, name: name || nextName(s, tool), x: at.x, y: at.y, rot: this.rot, flip: this.flip, w: last?.w ?? (tool === "pmos" ? 2 * minW : minW), l: last?.l ?? this.store.cell.rules.transistor.minL };
    }
    return { id, kind: tool, name: name || (tool === "vdd" ? "VDD" : tool === "gnd" ? "GND" : this.suggest(tool)), x: at.x, y: at.y };
  }

  private suggest(kind: PinKind): string {
    const used = new Set(this.store.cell.schematic.pins.map(p => p.name));
    const list = kind === "input" ? ["A", "B", "C", "D", "E", "F"] : kind === "output" ? ["Y", "Z", "Q"] : ["n1", "n2", "n3", "n4", "n5"];
    return list.find(n => !used.has(n)) ?? `${list[0]}${used.size}`;
  }

  /* ---------- Détection ---------- */

  /** Une borne, un port ou un point de fil à cet endroit ? */
  private connectable(p: Point): boolean {
    const s = this.store.cell.schematic;
    return s.devices.some(d => Object.values(terminals(d)).some(t => same(t, p))) || s.pins.some(q => same(q, p))
      || s.wires.some(w => w.points.some((b, i) => i > 0 && segmentDistance(p, w.points[i - 1]!, b) === 0));
  }

  private hit(p: Pt): string | null {
    const s = this.store.cell.schematic;
    for (const q of s.pins) {
      const x1 = q.x - (q.kind === "input" ? 3 : 1), x2 = q.x + (q.kind === "output" ? 3 : 1);
      if (p.x >= x1 && p.x <= x2 && Math.abs(p.y - q.y) <= 1.1) return q.id;
    }
    for (const d of s.devices) {
      const h = d.rot === 90 || d.rot === 270;
      if (Math.abs(p.x - d.x) <= (h ? 2 : 1.5) && Math.abs(p.y - d.y) <= (h ? 1.5 : 2)) return d.id;
    }
    for (const w of s.wires) for (let i = 1; i < w.points.length; i++) if (segmentDistance(p, w.points[i - 1]!, w.points[i]!) < 0.4) return w.id;
    return null;
  }

  /* ---------- Fils ---------- */

  private addWirePoint(p: Point): void {
    if (!this.draft.length) { this.draft = [p]; return; }
    if (same(this.draft[this.draft.length - 1]!, p)) { this.finishWire(); return; }
    this.draft = orthogonal([...this.draft, p]);
    if (this.connectable(p)) this.finishWire();
  }

  finishWire(): void {
    const points = this.draft;
    this.draft = [];
    if (points.length > 1) this.store.editSchematic(s => ({ ...s, wires: [...s.wires, { id: nextId(s, "w"), points }] }));
    else this.render();
  }

  /** Annule ce qui est en cours ; renvoie false s'il n'y avait rien. */
  cancel(): boolean {
    if (this.draft.length) { this.draft = []; this.render(); return true; }
    if (this.tool !== "select") { this.setTool("select"); return true; }
    return false;
  }

  /* ---------- Pointeur ---------- */

  protected down(e: PointerEvent, p: Pt): void {
    const at = round(p);
    if (this.tool === "wire" || this.draft.length) { this.addWirePoint(at); this.render(); return; }
    if (this.tool !== "select") { void this.put(this.tool, at); return; }
    const s = this.store.cell.schematic, sel = this.store.picked;
    // Depuis une borne libre : tracer un fil.
    if (!e.shiftKey && Math.hypot(p.x - at.x, p.y - at.y) < 0.35 && this.freeTerminal(s, at)) { this.draft = [at]; this.render(); return; }
    const id = this.hit(p);
    if (!id) {
      if (!e.shiftKey && sel.size) { sel.clear(); this.store.changed(); }
      this.drag = { kind: "box", from: p, to: p, add: e.shiftKey };
      return;
    }
    if (e.shiftKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); this.store.changed(); return; }
    if (!sel.has(id)) { sel.clear(); sel.add(id); this.store.changed(); }
    this.drag = { kind: "move", from: at, delta: { x: 0, y: 0 } };
  }

  private freeTerminal(s: Schematic, p: Point): boolean {
    const onTerminal = s.devices.some(d => Object.values(terminals(d)).some(t => same(t, p)));
    return onTerminal && !s.wires.some(w => w.points.some(q => same(q, p)));
  }

  private async put(tool: Exclude<SchTool, "select" | "wire">, at: Point): Promise<void> {
    let name = "";
    if (tool === "input" || tool === "output" || tool === "label") {
      const title = tool === "input" ? "Entrée" : tool === "output" ? "Sortie" : "Nom de nœud";
      const typed = (await ui.ask({ title, message: "Nom (identifiant SPICE)", value: this.suggest(tool) }))?.trim();
      if (!typed) return;
      name = typed;
    }
    this.store.editSchematic(s => {
      if (tool === "nmos" || tool === "pmos") s.devices.push({ ...(this.make(tool, at, nextId(s, "d"), name) as Device) });
      else s.pins.push({ ...(this.make(tool, at, nextId(s, "p"), name) as Pin) });
      return s;
    });
  }

  protected move(_e: PointerEvent, p: Pt): void {
    const at = round(p), moved = !this.pointer || !same(this.pointer, at);
    this.pointer = at;
    const d = this.drag;
    if (d?.kind === "move") { d.delta = { x: at.x - d.from.x, y: at.y - d.from.y }; if (moved) this.render(); }
    else if (d?.kind === "box") { d.to = p; this.render(); }
    else if (moved && (this.tool !== "select" || this.draft.length)) this.render();
    if (!d) this.svg.style.cursor = this.space ? "grab" : this.tool !== "select" || this.draft.length ? "crosshair" : this.freeTerminal(this.store.cell.schematic, at) ? "crosshair" : this.hit(p) ? "move" : "default";
  }

  protected up(_e: PointerEvent, p: Pt): void {
    const d = this.drag;
    this.drag = null;
    // Fil tiré depuis une borne par glisser-déposer.
    if (!d && this.tool === "select" && this.draft.length === 1 && !same(this.draft[0]!, round(p))) { this.addWirePoint(round(p)); this.render(); return; }
    if (!d) return;
    if (d.kind === "move") {
      if (d.delta.x || d.delta.y) this.store.editSchematic(s => moveItems(s, this.store.picked, d.delta.x, d.delta.y));
      else this.render();
      return;
    }
    const x1 = Math.min(d.from.x, d.to.x), x2 = Math.max(d.from.x, d.to.x), y1 = Math.min(d.from.y, d.to.y), y2 = Math.max(d.from.y, d.to.y);
    const inside = (q: Point) => q.x >= x1 && q.x <= x2 && q.y >= y1 && q.y <= y2;
    const s = this.store.cell.schematic;
    if (x2 - x1 > 0.3 || y2 - y1 > 0.3) {
      if (!d.add) this.store.picked.clear();
      for (const i of [...s.devices, ...s.pins]) if (inside(i)) this.store.picked.add(i.id);
      for (const w of s.wires) if (w.points.every(inside)) this.store.picked.add(w.id);
    }
    this.store.changed();
  }

  protected override double(p: Pt): void {
    if (this.draft.length) { this.finishWire(); return; }
    const id = this.tool === "select" ? this.hit(p) : null;
    const pin = this.store.cell.schematic.pins.find(q => q.id === id);
    if (pin && pin.kind !== "vdd" && pin.kind !== "gnd") void this.rename(pin);
  }

  private async rename(pin: Pin): Promise<void> {
    const name = (await ui.ask({ title: "Renommer", value: pin.name }))?.trim();
    if (name) this.store.editSchematic(s => { s.pins.find(q => q.id === pin.id)!.name = name; return s; });
  }

  /* ---------- Commandes ---------- */

  /** Tourne ou retourne le composant à poser, sinon les transistors sélectionnés. */
  orient(what: "rotate" | "mirror"): void {
    if (this.tool === "nmos" || this.tool === "pmos") {
      if (what === "rotate") this.rot = ((this.rot + 90) % 360) as Rotation;
      else this.flip = !this.flip;
      this.render();
      return;
    }
    const ids = this.store.picked;
    this.store.editSchematic(s => {
      for (const d of s.devices) {
        if (!ids.has(d.id)) continue;
        const before = Object.values(terminals(d));
        if (what === "rotate") d.rot = ((d.rot + 90) % 360) as Rotation;
        else d.flip = !d.flip;
        const after = Object.values(terminals(d));
        // Les fils accrochés suivent les bornes.
        for (const w of s.wires) {
          const ends = [0, w.points.length - 1];
          for (const i of ends) {
            const k = before.findIndex(t => same(t, w.points[i]!));
            if (k >= 0) w.points[i] = after[k]!;
          }
          w.points = orthogonal(w.points);
        }
      }
      return s;
    });
  }

  remove(): void {
    const ids = this.store.picked;
    if (!ids.size) return;
    this.store.editSchematic(s => ({
      devices: s.devices.filter(i => !ids.has(i.id)),
      pins: s.pins.filter(i => !ids.has(i.id)),
      wires: s.wires.filter(i => !ids.has(i.id))
    }));
  }

  duplicate(): void {
    const ids = this.store.picked;
    if (!ids.size) return;
    const added: string[] = [];
    this.store.editSchematic(s => {
      for (const d of s.devices.filter(i => ids.has(i.id))) { const c = { ...d, id: nextId(s, "d"), name: nextName(s, d.kind), x: d.x + 3, y: d.y + 3 }; s.devices.push(c); added.push(c.id); }
      for (const p of s.pins.filter(i => ids.has(i.id))) { const c = { ...p, id: nextId(s, "p"), x: p.x + 3, y: p.y + 3 }; s.pins.push(c); added.push(c.id); }
      for (const w of s.wires.filter(i => ids.has(i.id))) { const c = { id: nextId(s, "w"), points: w.points.map(q => ({ x: q.x + 3, y: q.y + 3 })) }; s.wires.push(c); added.push(c.id); }
      return s;
    });
    this.store.picked = new Set(added);
    this.store.changed();
  }
}
