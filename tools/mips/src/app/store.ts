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
  /** Lignes sélectionnées (par identifiant) ; vide : seule la ligne du curseur est visée. */
  readonly selection = new Set<number>();
  /** Ligne d'où part une sélection étendue avec Maj. */
  anchor = 0;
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
    this.selection.clear();
    this.anchor = 0;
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
    this.prune();
    this.record();
    this.emit("rows");
  }

  /** Oublie les lignes sélectionnées qui n'existent plus. */
  private prune(): void {
    const ids = new Set(this.rows.map(r => r.id));
    for (const id of this.selection) if (!ids.has(id)) this.selection.delete(id);
  }

  /* ---------- Sélection de lignes ---------- */

  selectedIndices(): number[] {
    const out: number[] = [];
    this.rows.forEach((r, i) => { if (this.selection.has(r.id)) out.push(i); });
    return out;
  }

  /** Les lignes visées par une opération : la sélection, sinon la ligne du curseur. */
  targets(): number[] {
    const picked = this.selectedIndices();
    return picked.length ? picked : [Math.max(0, Math.min(this.cursor.row, this.rows.length - 1))];
  }

  selectRows(indices: readonly number[], anchor = indices[0] ?? 0): void {
    this.selection.clear();
    for (const i of indices) { const row = this.rows[i]; if (row) this.selection.add(row.id); }
    this.anchor = anchor;
    this.emit("marks");
  }

  selectOnly(row: number): void { this.selectRows([row], row); }

  /** De l'ancre à `row` (Maj+clic, Maj+flèche). */
  selectRange(row: number): void {
    const from = Math.min(this.anchor, row), to = Math.max(this.anchor, row);
    this.selectRows(Array.from({ length: to - from + 1 }, (_, k) => from + k), this.anchor);
  }

  toggleSelect(row: number): void {
    const r = this.rows[row];
    if (!r) return;
    if (!this.selection.delete(r.id)) this.selection.add(r.id);
    this.anchor = row;
    this.emit("marks");
  }

  selectAll(): void { this.selectRows(this.rows.map((_, i) => i), 0); }

  clearSelection(): void {
    if (!this.selection.size) return;
    this.selection.clear();
    this.emit("marks");
  }

  /** Supprime plusieurs lignes ; si tout est supprimé, il reste une ligne vide. */
  removeMany(indices: readonly number[]): void {
    const gone = new Set(indices);
    if (!gone.size) return;
    this.change(() => {
      for (const i of gone) { const r = this.rows[i]; if (r) this.breakpoints.delete(r.id); }
      const keep = this.rows.filter((_, i) => !gone.has(i));
      this.rows = keep.length ? keep : [this.make(emptyLine())];
    });
  }

  /** Décale les lignes d'un cran ; celles qui butent sur le bord ou sur un autre bloc restent en place. */
  moveBy(indices: readonly number[], delta: -1 | 1): boolean {
    const picked = new Set(indices.map(i => this.rows[i]?.id));
    const next = [...this.rows], n = next.length;
    if (delta < 0) {
      for (let i = 1; i < n; i++) if (picked.has(next[i]!.id) && !picked.has(next[i - 1]!.id)) [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
    } else {
      for (let i = n - 2; i >= 0; i--) if (picked.has(next[i]!.id) && !picked.has(next[i + 1]!.id)) [next[i + 1], next[i]] = [next[i]!, next[i + 1]!];
    }
    if (next.every((r, i) => r === this.rows[i])) return false;
    this.change(() => { this.rows = next; });
    return true;
  }

  /** Déplace les lignes devant la ligne `target` (rows.length : à la fin) ; renvoie l'index de la première, null si rien ne change. */
  moveTo(indices: readonly number[], target: number): number | null {
    const picked = new Set(indices);
    const moving = this.rows.filter((_, i) => picked.has(i));
    const rest = this.rows.filter((_, i) => !picked.has(i));
    const at = this.rows.slice(0, target).filter((_, i) => !picked.has(i)).length;
    const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    if (!moving.length || next.every((r, i) => r === this.rows[i])) return null;
    this.change(() => { this.rows = next; });
    return at;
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
    this.prune();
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
