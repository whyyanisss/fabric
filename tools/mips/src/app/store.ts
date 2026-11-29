/** Le tableau en cours d'édition : lignes, curseur, points d'arrêt, annuler / rétablir. */

import { emptyLine, type Line } from "../core/source.ts";

export interface Row extends Line { id: number }
/** « text » : saisie dans une case ; « rows » : lignes ajoutées, retirées ou remplacées ; « cursor » ; « marks ». */
export type Change = "text" | "rows" | "cursor" | "marks";

const HISTORY = 300;
const TYPING_PAUSE = 500;

export class Store {
  rows: Row[] = [];
  /** Identifiants des lignes portant un point d'arrêt (conservés quand les lignes bougent). */
  readonly breakpoints = new Set<number>();
  cursor = { row: 0, col: 0 };
  /** Colonnes alignées dans le fichier et l'aperçu. */
  aligned = true;
  private nextId = 1;
  private history: Row[][] = [];
  private position = 0;
  private typing: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(change: Change) => void>();

  constructor(lines: readonly Line[]) {
    this.reset(lines);
  }

  subscribe(fn: (change: Change) => void): void {
    this.listeners.add(fn);
  }

  private emit(change: Change): void {
    for (const fn of this.listeners) fn(change);
  }

  private make(line: Line): Row {
    return { ...line, id: this.nextId++ };
  }

  private snapshot(): Row[] {
    return this.rows.map(r => ({ ...r }));
  }

  private reset(lines: readonly Line[]): void {
    this.cancelTyping();
    this.rows = (lines.length ? lines : [emptyLine()]).map(l => this.make(l));
    this.breakpoints.clear();
    this.cursor = { row: 0, col: 0 };
    this.history = [this.snapshot()];
    this.position = 0;
  }

  /** Remplace tout le tableau (fichier rechargé) : l'historique repart de zéro. */
  load(lines: readonly Line[]): void {
    this.reset(lines);
    this.emit("rows");
  }

  setCursor(row: number, col: number): void {
    this.cursor = { row, col };
    this.emit("cursor");
  }

  /** Saisie : regroupée dans l'historique tant qu'on continue de taper. */
  edit(index: number, key: keyof Line, value: string): void {
    const row = this.rows[index];
    if (!row || row[key] === value) return;
    row[key] = value;
    this.cancelTyping();
    this.typing = setTimeout(() => { this.typing = null; this.record(); this.emit("marks"); }, TYPING_PAUSE);
    this.emit("text");
  }

  private cancelTyping(): void {
    if (this.typing !== null) clearTimeout(this.typing);
    this.typing = null;
  }

  private flush(): void {
    if (this.typing === null) return;
    this.cancelTyping();
    this.record();
  }

  private record(): void {
    const now = this.snapshot(), last = this.history[this.position]!;
    if (JSON.stringify(now) === JSON.stringify(last)) return;
    this.history.splice(this.position + 1, Infinity, now);
    if (this.history.length > HISTORY) this.history.shift();
    this.position = this.history.length - 1;
  }

  private change(fn: () => void): void {
    this.flush();
    fn();
    this.record();
    this.emit("rows");
  }

  /** Insère des lignes avant la position `at` ; renvoie l'index de la première. */
  insert(at: number, lines: readonly Line[] = [emptyLine()]): number {
    const i = Math.max(0, Math.min(at, this.rows.length));
    this.change(() => this.rows.splice(i, 0, ...lines.map(l => this.make(l))));
    return i;
  }

  /** La dernière ligne restante est vidée plutôt que supprimée. */
  remove(index: number): void {
    const row = this.rows[index];
    if (!row) return;
    this.change(() => {
      if (this.rows.length === 1) Object.assign(row, emptyLine());
      else {
        this.rows.splice(index, 1);
        this.breakpoints.delete(row.id);
      }
    });
  }

  duplicate(index: number): number | null {
    const row = this.rows[index];
    return row ? this.insert(index + 1, [{ label: row.label, op: row.op, params: row.params, comment: row.comment }]) : null;
  }

  move(index: number, delta: number): boolean {
    const to = index + delta;
    if (!this.rows[index] || !this.rows[to]) return false;
    this.change(() => { [this.rows[index], this.rows[to]] = [this.rows[to]!, this.rows[index]!]; });
    return true;
  }

  /** Collage de plusieurs lignes : à la place d'une ligne vide, sinon en dessous. Renvoie l'index de la dernière. */
  paste(index: number, lines: readonly Line[]): number {
    const row = this.rows[index]!;
    const blank = !(row.label.trim() || row.op.trim() || row.params.trim() || row.comment.trim());
    const at = blank ? index : index + 1;
    this.change(() => this.rows.splice(at, blank ? 1 : 0, ...lines.map(l => this.make(l))));
    return at + lines.length - 1;
  }

  toggleBreakpoint(index: number): void {
    const row = this.rows[index];
    if (!row) return;
    if (!this.breakpoints.delete(row.id)) this.breakpoints.add(row.id);
    this.emit("marks");
  }

  get canUndo(): boolean { return this.position > 0 || this.typing !== null; }
  get canRedo(): boolean { return this.typing === null && this.position < this.history.length - 1; }

  undo(): void { this.travel(-1); }
  redo(): void { this.travel(1); }

  private travel(delta: number): void {
    this.flush();
    const next = this.history[this.position + delta];
    if (!next) return;
    this.position += delta;
    this.rows = next.map(r => ({ ...r }));
    this.emit("rows");
  }

  /** Ce qui détermine le programme assemblé (les commentaires n'en font pas partie). */
  signature(): string {
    return JSON.stringify(this.rows.map(r => [r.label.trim(), r.op.trim(), r.params.trim()]));
  }

  /** Tout le contenu, pour reconnaître un retour à l'état du fichier ouvert. */
  content(): string {
    return JSON.stringify(this.rows.map(r => [r.label, r.op, r.params, r.comment]));
  }
}
