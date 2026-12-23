import { route } from "../core/route.ts";
import { moveItems, nextId, nextName, orthogonal, terminals, type Device, type Pin, type PinKind, type Point, type Rotation } from "../core/schematic.ts";
import { deviceSvg, pinSvg, schematicBody, schematicBounds } from "../core/schematicSvg.ts";
import { ui } from "../../../../sdk/index.ts";
import type { Level } from "../core/logic.ts";
import type { Store } from "./store.ts";
import { View, type Box, type Pt } from "./view.ts";

/**
 * Saisie du schéma.
 *   Relier : clic sur une borne puis sur une autre (ou glisser de l'une à l'autre) ; le chemin est calculé tout seul,
 *            à angle droit, en évitant les symboles et sans toucher les autres nœuds. Le curseur s'accroche aux
 *            bornes et aux fils. Un clic dans le vide pose un point de passage ; Retour arrière annule le dernier ;
 *            double-clic termine ; clic droit ou Échap abandonne.
 *   Sélection (V) : clic, Maj + clic, rectangle ; glisser déplace en gardant les fils.
 *   N / P : transistor ; D : VDD ; G : GND ; I / O : entrée, sortie ; T : nom de nœud ; W : fil depuis n'importe où.
 *   R : tourner, X : miroir (la sélection, ou le composant à poser) ; Suppr.
 */

export type SchTool = "select" | "nmos" | "pmos" | "vdd" | "gnd" | "input" | "output" | "label" | "wire";

type Drag =
  | { kind: "move"; from: Point; delta: Point }
  | { kind: "box"; from: Pt; to: Pt; add: boolean };

/** Rayons d'accroche (pas de grille) : en traçant un fil ; pour en commencer un avec l'outil de sélection. */
const REACH = 1.3, START = 0.8, WIRE_REACH = 0.8;
interface Snap { point: Point; kind: "terminal" | "wire" | "free" }

const round = (p: Pt): Point => ({ x: Math.round(p.x) + 0, y: Math.round(p.y) + 0 });
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const segmentDistance = (p: Pt, a: Point, b: Point) => {
  const x = Math.max(Math.min(a.x, b.x), Math.min(p.x, Math.max(a.x, b.x))), y = Math.max(Math.min(a.y, b.y), Math.min(p.y, Math.max(a.y, b.y)));
  return Math.hypot(p.x - x, p.y - y);
};

/** Teintes des niveaux, sur le papier blanc du schéma : 1 rouge, 0 bleu, Z gris, X orange. */
export const LEVEL_COLOR: Record<Level, string> = { 1: "#DC2626", 0: "#2563EB", Z: "#9CA3AF", X: "#D97706" };

export class SchematicView extends View {
  tool: SchTool = "select";
  private rot: Rotation = 0;
  private flip = false;
  private drag: Drag | null = null;
  /** Fil en cours : le départ, puis un tronçon par point de passage. */
  private legs: Point[][] = [];
  /** Point posé par l'appui en cours (pour le geste « glisser d'une borne à l'autre »). */
  private pressed: Point | null = null;
  private hover: Snap | null = null;
  private pointer: Point | null = null;
  private readonly store: Store;
  onTool: (t: SchTool) => void = () => {};

  constructor(host: HTMLElement, store: Store) {
    super(host, 14, [4, 60]);
    this.store = store;
  }

  setTool(t: SchTool): void {
    this.tool = t;
    this.legs = [];
    this.onTool(t);
    this.render();
  }

  bounds(): Box { return schematicBounds(this.store.cell.schematic); }

  render(): void {
    if (!this.visible) return;
    let s = this.store.cell.schematic;
    if (this.drag?.kind === "move") s = moveItems(s, this.store.picked, this.drag.delta.x, this.drag.delta.y);
    const sim = this.store.probing ? this.store.simulation.state : null, circuit = this.store.analysis.circuit;
    const netAt = (p: Point) => { const n = circuit.netAt(p); return n === undefined ? undefined : sim?.nets.get(n); };
    // Pendant un déplacement, les points ne sont plus ceux du circuit analysé : sans teinte.
    const tint = sim && this.drag?.kind !== "move" ? (p: Point) => { const n = netAt(p); return n ? { color: LEVEL_COLOR[n.level], dash: n.level === "Z" } : null; } : undefined;
    let body = schematicBody(s, this.store.picked, undefined, tint);
    if (tint) for (const q of s.pins) {
      const n = netAt(q);
      if (!n || q.kind === "vdd" || q.kind === "gnd") continue;
      const x = q.kind === "input" ? q.x - 1.05 : q.kind === "output" ? q.x + 1.05 : q.x + 0.7, y = q.kind === "label" ? q.y + 0.7 : q.y;
      body += `<circle cx="${x}" cy="${y}" r="0.62" fill="${LEVEL_COLOR[n.level]}"/><text x="${x}" y="${y + 0.04}" text-anchor="middle" dominant-baseline="central" font-size="0.9" font-weight="700" fill="#fff">${n.level}</text>`;
    }
    const p = this.pointer;
    // Aperçu : composant à poser, fil en cours, rectangle de sélection.
    if (p && this.tool !== "select" && this.tool !== "wire") {
      const ghost = this.make(this.tool, p, "");
      body += `<g opacity="0.45">${"rot" in ghost ? deviceSvg(ghost) : pinSvg(ghost)}</g>`;
    }
    const target = this.hover;
    if (this.drawing) {
      const tail = target ? route(this.store.cell.schematic, this.tip, target.point) : [];
      const points = this.path([...this.legs, tail]);
      body += `<polyline points="${points.map(q => `${q.x},${q.y}`).join(" ")}" fill="none" stroke="#F44844" stroke-width="0.18" stroke-dasharray="0.45 0.25"/>`;
      body += `<circle cx="${this.legs[0]![0]!.x}" cy="${this.legs[0]![0]!.y}" r="0.28" fill="#F44844"/>`;
    }
    // Accroche : disque plein sur une borne, anneau sur un fil, point discret ailleurs.
    if (target && (this.drawing || this.tool === "wire" || (this.tool === "select" && target.kind === "terminal" && !this.drag))) {
      const { x, y } = target.point;
      body += target.kind === "terminal" ? `<circle cx="${x}" cy="${y}" r="0.55" fill="rgba(244,72,68,.25)" stroke="#F44844" stroke-width="0.14"/>`
        : target.kind === "wire" ? `<circle cx="${x}" cy="${y}" r="0.45" fill="none" stroke="#F44844" stroke-width="0.14"/>`
        : `<circle cx="${x}" cy="${y}" r="0.18" fill="#F44844"/>`;
    }
    if (this.drag?.kind === "box") {
      const { from, to } = this.drag;
      body += `<rect x="${Math.min(from.x, to.x)}" y="${Math.min(from.y, to.y)}" width="${Math.abs(to.x - from.x)}" height="${Math.abs(to.y - from.y)}" fill="rgba(244,72,68,.08)" stroke="#F44844" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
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

  /** Point visé : la borne ou le port le plus proche, sinon un fil, sinon la grille. */
  private snap(p: Pt, reach = REACH): Snap {
    const s = this.store.cell.schematic;
    let best: Point | null = null, distance = reach;
    for (const q of [...s.devices.flatMap(d => Object.values(terminals(d))), ...s.pins]) {
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d <= distance) { best = { x: q.x, y: q.y }; distance = d; }
    }
    if (best) return { point: best, kind: "terminal" };
    for (const w of s.wires) for (let i = 1; i < w.points.length; i++) {
      const a = w.points[i - 1]!, b = w.points[i]!;
      if (segmentDistance(p, a, b) > WIRE_REACH) continue;
      const within = (v: number, m: number, n: number) => Math.max(Math.min(m, n), Math.min(Math.round(v), Math.max(m, n))) + 0;
      return { point: { x: within(p.x, a.x, b.x), y: within(p.y, a.y, b.y) }, kind: "wire" };
    }
    return { point: round(p), kind: "free" };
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

  get drawing(): boolean { return this.legs.length > 0; }
  private get tip(): Point { const leg = this.legs[this.legs.length - 1]!; return leg[leg.length - 1]!; }

  /** Les tronçons mis bout à bout. */
  private path(legs: Point[][]): Point[] {
    return orthogonal(legs.flat().filter((p, i, all) => !i || !same(p, all[i - 1]!)));
  }

  /** Ajoute un point au fil en cours (ou le commence) ; arrivé sur une borne ou un fil, il est posé. */
  private aim(t: Snap): void {
    if (!this.drawing) { this.legs = [[t.point]]; return; }
    if (same(this.tip, t.point)) { this.finishWire(); return; }
    this.legs.push(route(this.store.cell.schematic, this.tip, t.point).slice(1));
    if (t.kind !== "free") this.finishWire();
  }

  finishWire(): void {
    const points = this.drawing ? this.path(this.legs) : [];
    this.legs = [];
    if (points.length > 1) this.store.editSchematic(s => ({ ...s, wires: [...s.wires, { id: nextId(s, "w"), points }] }));
    else this.render();
  }

  /** Retire le dernier point de passage ; false si aucun fil n'est en cours. */
  backspace(): boolean {
    if (!this.drawing) return false;
    this.legs.pop();
    this.onTool(this.tool);
    this.render();
    return true;
  }

  /** Annule ce qui est en cours ; renvoie false s'il n'y avait rien. */
  cancel(): boolean {
    if (this.drawing) { this.legs = []; this.onTool(this.tool); this.render(); return true; }
    if (this.tool !== "select") { this.setTool("select"); return true; }
    return false;
  }

  /* ---------- Pointeur ---------- */

  protected down(e: PointerEvent, p: Pt): void {
    const at = round(p);
    this.pressed = null;
    const near = this.tool === "select" && !e.shiftKey && !this.drawing ? this.snap(p, START) : null;
    // Fil : outil Fil, fil déjà commencé, ou appui sur une borne avec l'outil de sélection.
    if (this.tool === "wire" || this.drawing || near?.kind === "terminal") {
      const target = near?.kind === "terminal" ? near : this.snap(p);
      this.aim(target);
      if (this.drawing) this.pressed = target.point;
      this.onTool(this.tool);
      this.render();
      return;
    }
    if (this.tool !== "select") { void this.put(this.tool, at); return; }
    const sel = this.store.picked;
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
    const wiring = this.drawing || this.tool === "wire";
    const near = wiring ? this.snap(p) : this.tool === "select" && !d ? this.snap(p, START) : null;
    const hover = near && (wiring || near.kind === "terminal") ? near : null;
    const retargeted = JSON.stringify(hover) !== JSON.stringify(this.hover);
    this.hover = hover;
    if (d?.kind === "move") { d.delta = { x: at.x - d.from.x, y: at.y - d.from.y }; if (moved) this.render(); }
    else if (d?.kind === "box") { d.to = p; this.render(); }
    else if (retargeted || (moved && this.tool !== "select")) this.render();
    if (!d) this.svg.style.cursor = this.space ? "grab" : this.tool !== "select" || wiring || hover ? "crosshair" : this.hit(p) ? "move" : "default";
  }

  protected up(_e: PointerEvent, p: Pt): void {
    const d = this.drag, pressed = this.pressed;
    this.drag = null;
    this.pressed = null;
    // Glisser d'un point à un autre : le relâchement vaut un second clic.
    if (!d && pressed && this.drawing && Math.hypot(p.x - pressed.x, p.y - pressed.y) > REACH) {
      this.aim(this.snap(p));
      this.onTool(this.tool);
      this.render();
      return;
    }
    if (!d) return;
    if (d.kind === "move") {
      if (d.delta.x || d.delta.y) this.store.editSchematic(s => moveItems(s, this.store.picked, d.delta.x, d.delta.y));
      else if (!this.toggle(p)) this.render();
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

  /** Simulation : un clic sur une entrée du schéma change sa valeur. */
  private toggle(p: Pt): boolean {
    if (!this.store.probing) return false;
    const id = this.hit(p), pin = this.store.cell.schematic.pins.find(q => q.id === id && q.kind === "input");
    const now = pin && this.store.inputs[pin.name.trim()];
    if (!pin || now === undefined) return false;
    this.store.setInputs({ [pin.name.trim()]: now ? 0 : 1 });
    return true;
  }

  protected override double(p: Pt): void {
    if (this.drawing) { this.finishWire(); return; }
    // Deux clics rapides sur une entrée simulée la changent deux fois : pas de question en plus.
    if (this.store.probing) return;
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
