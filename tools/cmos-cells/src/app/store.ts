import { analyze, generate, serializeCell, type Analysis, type CellFile } from "../core/cell.ts";
import { simulate, truthTable, type Bit, type State, type TruthTable } from "../core/logic.ts";
import { place } from "../core/place.ts";
import { bbox } from "../core/report.ts";
import { templateSchematic, type Schematic } from "../core/schematic.ts";
import type { CellParams, Label, Layer, Layout, Rules, Shape } from "../core/types.ts";

/**
 * État de l'éditeur : la cellule (schéma, layout, règles), ce qui en découle (netlist, ERC, DRC, LVS, rapport), les
 * sélections et l'historique d'annulation, commun au schéma et au layout. Toute modification crée une étape, recalcule
 * et notifie (rendu + texte du document).
 */

export type Mode = "schematic" | "layout";

export class Store {
  cell: CellFile;
  analysis: Analysis;
  mode: Mode = "schematic";
  /** Formes du layout sélectionnées. */
  selection = new Set<string>();
  /** Éléments du schéma sélectionnés. */
  picked = new Set<string>();
  /** Couche des rectangles et fils dessinés. */
  activeLayer: Layer = "metal1";
  hidden = new Set<Layer>();
  guides = true;
  /** Simulation logique affichée sur le schéma (onglet « Logique »). */
  probing = false;
  /** Valeurs choisies pour les entrées ; une entrée absente vaut 0. */
  private bits: Record<string, Bit> = {};
  private logic: { of: Analysis; table: TruthTable | null; state: State | null } | null = null;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private listeners = new Set<(docChanged: boolean) => void>();

  constructor(cell: CellFile) {
    this.cell = cell;
    this.analysis = analyze(cell);
  }

  subscribe(fn: (docChanged: boolean) => void): void { this.listeners.add(fn); }
  private emit(docChanged: boolean): void { for (const fn of this.listeners) fn(docChanged); }
  /** Changement d'affichage seul (sélection, couches visibles, onglet…). */
  changed(): void { this.emit(false); }
  get text(): string { return serializeCell(this.cell); }

  /** Table de vérité et état courant ; recalculés seulement si le schéma change. L'état suivant part du précédent. */
  get simulation(): { table: TruthTable | null; state: State | null } {
    if (this.logic?.of !== this.analysis) {
      const c = this.analysis.circuit;
      this.logic = { of: this.analysis, table: truthTable(c), state: c.transistors.length ? simulate(c, this.inputs) : null };
    }
    return this.logic!;
  }
  get inputs(): Record<string, Bit> {
    return Object.fromEntries(this.analysis.circuit.inputs.map(n => [n, this.bits[n] ?? 0]));
  }
  setInputs(patch: Record<string, Bit>): void {
    const before = this.simulation.state;
    Object.assign(this.bits, patch);
    if (before) this.logic!.state = simulate(this.analysis.circuit, this.inputs, before);
    this.changed();
  }

  private commit(next: CellFile): void {
    this.undoStack.push(JSON.stringify(this.cell));
    if (this.undoStack.length > 150) this.undoStack.shift();
    this.redoStack = [];
    this.cell = next;
    this.refresh();
  }

  /** Modifie le schéma : il n'est alors plus celui d'un modèle. */
  editSchematic(fn: (s: Schematic) => Schematic): void {
    const schematic = fn(structuredClone(this.cell.schematic));
    if (JSON.stringify(schematic) === JSON.stringify(this.cell.schematic)) return;
    const { template: _, ...rest } = this.cell;
    this.commit({ ...rest, schematic });
  }

  setCell(patch: Partial<Pick<CellFile, "name" | "bulkN" | "bulkP">>): void {
    const { template: _, ...rest } = this.cell;
    const next = { ...rest, ...patch };
    this.commit({ ...next, layout: { ...next.layout, cell: next.name } });
  }

  editLayout(fn: (shapes: Shape[], labels: Label[]) => { shapes?: Shape[]; labels?: Label[] } | void): void {
    const shapes = this.cell.layout.shapes.map(s => ({ ...s })), labels = this.cell.layout.labels.map(l => ({ ...l }));
    const out = fn(shapes, labels) ?? {};
    const layout: Layout = { ...this.cell.layout, shapes: out.shapes ?? shapes, labels: out.labels ?? labels };
    const box = bbox(layout);
    this.commit({ ...this.cell, layout: { ...layout, width: Math.max(0, box.x + box.w), height: Math.max(0, box.y + box.h) }, edited: true });
  }

  /** Étiquettes portées par les formes `ids` : posées sur du métal 1 dont toutes les formes sous le point en sont. */
  private carried(ids: Set<string>): (l: Label) => boolean {
    const shapes = this.cell.layout.shapes;
    return l => {
      const under = shapes.filter(s => (s.layer === "metal1" || s.layer === "metal2" || s.layer === "poly") && l.x >= s.x && l.x <= s.x + s.w && l.y >= s.y && l.y <= s.y + s.h);
      return under.length > 0 && under.every(s => ids.has(s.id));
    };
  }

  moveShapes(ids: Set<string>, dx: number, dy: number): void {
    if (!dx && !dy) return;
    const follows = this.carried(ids);
    this.editLayout((shapes, labels) => ({
      shapes: shapes.map(s => (ids.has(s.id) ? { ...s, x: s.x + dx, y: s.y + dy } : s)),
      labels: labels.map(l => (follows(l) ? { ...l, x: l.x + dx, y: l.y + dy } : l))
    }));
  }

  deleteShapes(): void {
    if (!this.selection.size) return;
    const ids = new Set(this.selection), follows = this.carried(ids);
    this.editLayout((shapes, labels) => ({ shapes: shapes.filter(s => !ids.has(s.id)), labels: labels.filter(l => !follows(l)) }));
  }

  /** Layout routé d'un modèle (paramètres → schéma et layout). Lève ParamError. */
  regenerate(params: CellParams, rules: Rules = this.cell.rules): void {
    const g = generate(params, rules);
    this.commit({
      ...this.cell, name: g.topology.name, bulkN: params.bulkN, bulkP: params.bulkP, rules,
      schematic: templateSchematic(g.topology), layout: g.layout, edited: false, template: params
    });
    this.picked.clear();
    this.selection.clear();
  }

  /** Pose les transistors du schéma, à relier à la main. */
  placeFromSchematic(rules: Rules = this.cell.rules): void {
    this.commit({ ...this.cell, rules, layout: place(this.analysis.circuit, rules, this.cell.name), edited: false });
    this.selection.clear();
  }

  /** Layout complet calculé ailleurs (layout automatique). */
  applyLayout(layout: Layout): void {
    this.commit({ ...this.cell, layout, edited: false });
    this.selection.clear();
  }

  setRules(rules: Rules): void { this.commit({ ...this.cell, rules }); }

  /** Remplace tout (rechargement depuis le disque). */
  replace(cell: CellFile): void {
    this.cell = cell;
    this.undoStack = [];
    this.redoStack = [];
    this.selection.clear();
    this.picked.clear();
    this.analysis = analyze(cell);
    this.emit(false);
  }

  nextShapeId(offset = 0): string {
    const ids = new Set(this.cell.layout.shapes.map(s => s.id));
    let n = this.cell.layout.shapes.length + 1 + offset;
    while (ids.has(`s${n}`)) n++;
    return `s${n}`;
  }

  undo(): boolean { return this.travel(this.undoStack, this.redoStack); }
  redo(): boolean { return this.travel(this.redoStack, this.undoStack); }
  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }

  private travel(from: string[], to: string[]): boolean {
    const prev = from.pop();
    if (prev === undefined) return false;
    to.push(JSON.stringify(this.cell));
    this.cell = JSON.parse(prev) as CellFile;
    this.refresh();
    return true;
  }

  private refresh(): void {
    this.analysis = analyze(this.cell);
    const shapes = new Set(this.cell.layout.shapes.map(s => s.id));
    for (const id of [...this.selection]) if (!shapes.has(id)) this.selection.delete(id);
    const s = this.cell.schematic, items = new Set([...s.devices, ...s.pins, ...s.wires].map(i => i.id));
    for (const id of [...this.picked]) if (!items.has(id)) this.picked.delete(id);
    this.emit(true);
  }

  get selected(): Shape[] { return this.cell.layout.shapes.filter(s => this.selection.has(s.id)); }
}
