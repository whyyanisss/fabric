import { analyze, generate, serializeCell, type CellFile, type Generated } from "../core/cell.ts";
import type { CellParams, Layer, Rules, Shape } from "../core/types.ts";

/**
 * État de l'éditeur : la cellule (paramètres, règles, layout), ce qui en découle (netlist, DRC, rapport), la
 * sélection et l'historique d'annulation. Toute modification passe par `edit` : copie, modification, recalcul,
 * étape d'annulation, puis notification (rendu + texte du document).
 */

export type Analysis = Omit<Generated, "layout">;

export class Store {
  cell: CellFile;
  analysis: Analysis;
  selection = new Set<string>();
  /** Couche des rectangles dessinés. */
  activeLayer: Layer = "metal1";
  hidden = new Set<Layer>();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private listeners = new Set<(docChanged: boolean) => void>();

  constructor(cell: CellFile) {
    this.cell = cell;
    this.analysis = analyze(cell);
  }

  subscribe(fn: (docChanged: boolean) => void): void { this.listeners.add(fn); }
  private emit(docChanged: boolean): void { for (const fn of this.listeners) fn(docChanged); }
  /** Changement d'affichage seul (sélection, couches visibles…). */
  changed(): void { this.emit(false); }

  get text(): string { return serializeCell(this.cell); }

  /** Modifie le layout (retouche, F7). */
  editLayout(fn: (shapes: Shape[]) => Shape[] | void): void {
    this.snapshot();
    const shapes = this.cell.layout.shapes.map(s => ({ ...s }));
    const out = fn(shapes) ?? shapes;
    this.cell = { ...this.cell, layout: { ...this.cell.layout, shapes: out }, edited: true };
    for (const id of [...this.selection]) if (!out.some(s => s.id === id)) this.selection.delete(id);
    this.refresh();
  }

  /** Régénère le layout depuis les paramètres (les retouches sont perdues : à confirmer avant). Lève ParamError. */
  regenerate(params: CellParams, rules: Rules = this.cell.rules): void {
    const g = generate(params, rules);
    this.snapshot();
    this.cell = { ...this.cell, params, rules, layout: g.layout, edited: false };
    this.selection.clear();
    this.refresh();
  }

  /** Remplace tout (rechargement depuis le disque). */
  replace(cell: CellFile): void {
    this.cell = cell;
    this.selection.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.analysis = analyze(cell);
    this.emit(false);
  }

  nextId(): string {
    let n = this.cell.layout.shapes.length + 1;
    const ids = new Set(this.cell.layout.shapes.map(s => s.id));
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
    for (const id of [...this.selection]) if (!this.cell.layout.shapes.some(s => s.id === id)) this.selection.delete(id);
    this.refresh();
    return true;
  }

  private snapshot(): void {
    this.undoStack.push(JSON.stringify(this.cell));
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }

  private refresh(): void {
    this.analysis = analyze(this.cell);
    this.emit(true);
  }

  shape(id: string): Shape | undefined { return this.cell.layout.shapes.find(s => s.id === id); }
  get selected(): Shape[] { return this.cell.layout.shapes.filter(s => this.selection.has(s.id)); }
}
