/** Le tableau Label / Opcode / Paramètres / Commentaires et sa navigation au clavier. */

import type { Line } from "../core/source.ts";
import { parseLine, splitLines, writeSource } from "../core/source.ts";
import type { Store } from "./store.ts";

export const COLUMNS: readonly [keyof Line, string][] = [["label", "Label"], ["op", "Opcode"], ["params", "Paramètres"], ["comment", "Commentaires"]];

export type Caret = "start" | "end" | "all";

interface RowView { el: HTMLElement; num: HTMLElement; inputs: HTMLInputElement[] }

export interface TableOptions {
  /** Faux : tableau sans exécution (SPEC), donc sans points d'arrêt. */
  breakpoints?: boolean;
  /** Où poser le menu du clic droit (défaut : la page). */
  menuHost?: HTMLElement;
}

export class TableView {
  private store: Store;
  private body: HTMLElement;
  private views = new Map<number, RowView>();
  private execId: number | null = null;
  private menu: HTMLElement | null = null;
  private readonly options: TableOptions;
  /** Écouteurs posés sur la fenêtre : retirés par `destroy` quand le tableau est fermé. */
  private readonly life = new AbortController();
  /** Glisser des lignes par leur numéro : lignes prises, point de départ, destination. */
  private drag: {
    /** move : déplacer des lignes ; select : étendre la sélection ; cell : parti d'une case, pas encore sorti de sa ligne. */
    mode: "move" | "select" | "cell"; from: number;
    rows: number[]; x: number; y: number; active: boolean; target: number; collapse: number | null;
  } | null = null;

  constructor(host: HTMLElement, store: Store, options: TableOptions = {}) {
    this.store = store;
    this.options = options;
    host.innerHTML = `<div class="thead"><span class="num">#</span><span></span>${COLUMNS.map(([k, name]) => `<span class="c-${k}">${name}</span>`).join("")}</div><div class="tbody"></div>`;
    this.body = host.querySelector(".tbody")!;
    this.body.addEventListener("input", e => {
      const at = this.locate(e.target);
      if (at && at.col >= 0) this.store.edit(at.row, COLUMNS[at.col]![0], (e.target as HTMLInputElement).value);
    });
    this.body.addEventListener("focusin", e => {
      const at = this.locate(e.target);
      if (at && at.col >= 0) { this.store.clearSelection(); this.store.setCursor(at.row, at.col); }
    });
    this.body.addEventListener("keydown", e => this.key(e));
    this.body.addEventListener("paste", e => this.paste(e));
    this.body.addEventListener("copy", e => this.copy(e, false));
    this.body.addEventListener("cut", e => this.copy(e, true));
    this.body.addEventListener("pointerdown", e => this.press(e));
    const { signal } = this.life;
    addEventListener("pointermove", e => this.dragMove(e), { signal });
    addEventListener("pointerup", () => this.release(true), { signal });
    addEventListener("pointercancel", () => this.release(false), { signal });
    this.body.addEventListener("click", e => {
      const at = this.locate(e.target);
      if (at && (e.target as HTMLElement).classList.contains("plus")) this.insert(at.row + 1);
    });
    this.body.addEventListener("dblclick", e => {
      const at = this.locate(e.target);
      if (at && this.options.breakpoints !== false && (e.target as HTMLElement).classList.contains("num")) this.store.toggleBreakpoint(at.row);
    });
    this.body.addEventListener("contextmenu", e => {
      const at = this.locate(e.target);
      if (!at) return;
      e.preventDefault();
      if (!this.store.selection.has(this.store.rows[at.row]!.id)) this.store.selectOnly(at.row);
      this.openMenu(at.row, e.clientX, e.clientY);
    });
    addEventListener("pointerdown", e => { if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu(); }, { capture: true, signal });
    this.render();
  }

  destroy(): void {
    this.closeMenu();
    this.life.abort();
  }

  private locate(target: EventTarget | null): { row: number; col: number } | null {
    const el = (target as HTMLElement | null)?.closest<HTMLElement>(".trow");
    if (!el) return null;
    const row = this.store.rows.findIndex(r => r.id === Number(el.dataset.id));
    const col = (target as HTMLElement).dataset.col;
    return row < 0 ? null : { row, col: col === undefined ? -1 : Number(col) };
  }

  private create(id: number): RowView {
    const el = document.createElement("div");
    el.className = "trow";
    el.dataset.id = String(id);
    const num = document.createElement("span");
    num.className = "num";
    num.title = "Clic ou glisser : sélectionner (Maj : plage, Ctrl : ajouter) · glisser une ligne sélectionnée : déplacer" + (this.options.breakpoints === false ? "" : " · double-clic : point d'arrêt (F9)");
    num.tabIndex = -1;
    const plus = document.createElement("button");
    plus.className = "plus";
    plus.textContent = "+";
    plus.tabIndex = -1;
    plus.title = "Insérer une ligne en dessous";
    el.append(num, plus);
    const inputs = COLUMNS.map(([key, name], col) => {
      const input = document.createElement("input");
      input.className = `c-${key}`;
      input.dataset.col = String(col);
      input.spellcheck = false;
      input.autocomplete = "off";
      input.setAttribute("aria-label", name);
      el.append(input);
      return input;
    });
    return { el, num, inputs };
  }

  /** Met le tableau affiché au niveau du contenu, en gardant les lignes déjà là. */
  render(): void {
    const seen = new Set<number>();
    this.store.rows.forEach((row, i) => {
      let v = this.views.get(row.id);
      if (!v) this.views.set(row.id, v = this.create(row.id));
      seen.add(row.id);
      if (this.body.children[i] !== v.el) this.body.insertBefore(v.el, this.body.children[i] ?? null);
      v.inputs.forEach((input, col) => {
        const value = row[COLUMNS[col]![0]];
        if (input.value !== value) input.value = value;
      });
    });
    for (const [id, v] of this.views) if (!seen.has(id)) { v.el.remove(); this.views.delete(id); }
    this.marks();
  }

  /** Numéros, points d'arrêt, ligne courante et ligne en cours d'exécution. */
  marks(): void {
    this.store.rows.forEach((row, i) => {
      const v = this.views.get(row.id);
      if (!v) return;
      const bp = this.store.breakpoints.has(row.id);
      v.num.textContent = `${bp ? "● " : ""}${i + 1}`;
      v.el.classList.toggle("bp", bp);
      v.el.classList.toggle("cur", i === this.store.cursor.row);
      v.el.classList.toggle("sel", this.store.selection.has(row.id));
      v.el.classList.toggle("exec", row.id === this.execId);
    });
  }

  /** Ligne de la prochaine instruction (null : aucune). */
  showExec(index: number | null, scroll: boolean): void {
    const id = index === null ? null : this.store.rows[index]?.id ?? null;
    if (id === this.execId) return;
    this.execId = id;
    this.marks();
    if (scroll && id !== null) this.views.get(id)?.el.scrollIntoView({ block: "nearest" });
  }

  focus(row: number, col: number, caret?: Caret): void {
    const i = Math.max(0, Math.min(row, this.store.rows.length - 1)), c = Math.max(0, Math.min(col, 3));
    const input = this.views.get(this.store.rows[i]!.id)?.inputs[c];
    if (!input) return;
    input.focus();
    if (caret === "all") input.select();
    else if (caret) { const at = caret === "start" ? 0 : input.value.length; input.setSelectionRange(at, at); }
    input.scrollIntoView({ block: "nearest" });
    this.store.setCursor(i, c);
  }

  /* ---------- Opérations (barre d'outils, menu, clavier) ---------- */

  insert(at: number, col = 0): void {
    this.focus(this.store.insert(at), col);
  }

  /** Supprime une ligne vide (Retour arrière) et place le curseur. */
  private removeAt(index: number, then: [number, number]): void {
    this.store.remove(index);
    this.focus(...then);
  }

  /** Focus sur le numéro d'une ligne : les touches agissent alors sur les lignes, pas sur le texte d'une case. */
  focusNum(row: number): void {
    const i = Math.max(0, Math.min(row, this.store.rows.length - 1));
    const v = this.views.get(this.store.rows[i]!.id);
    if (!v) return;
    v.num.focus({ preventScroll: true });
    v.el.scrollIntoView({ block: "nearest" });
    this.store.setCursor(i, this.store.cursor.col);
  }

  /** Les trois opérations suivantes visent la sélection, ou la ligne du curseur s'il n'y en a pas. */
  removeRows(): void {
    const rows = this.store.targets(), col = this.store.cursor.col, selected = this.store.selection.size > 0;
    this.store.removeMany(rows);
    const next = Math.min(rows[0]!, this.store.rows.length - 1);
    if (selected) this.focusNum(next); else this.focus(next, col);
  }

  duplicateRows(): void {
    const rows = this.store.targets(), col = this.store.cursor.col, selected = this.store.selection.size > 0;
    const copies = rows.map(i => { const r = this.store.rows[i]!; return { label: r.label, op: r.op, params: r.params, comment: r.comment }; });
    const at = this.store.insert(rows[rows.length - 1]! + 1, copies);
    if (selected) { this.store.selectRows(copies.map((_, k) => at + k)); this.focusNum(at); } else this.focus(at, col);
  }

  moveRows(delta: -1 | 1): void {
    const rows = this.store.targets(), col = this.store.cursor.col, selected = this.store.selection.size > 0;
    const id = this.store.rows[this.store.cursor.row]?.id;
    if (!this.store.moveBy(rows, delta)) return;
    const at = this.store.rows.findIndex(r => r.id === id);
    if (selected) this.focusNum(at); else this.focus(at, col);
  }

  /* ---------- Sélection et déplacement à la souris ---------- */

  private press(e: PointerEvent): void {
    const el = e.target as HTMLElement;
    if (e.button !== 0) return;
    const at = this.locate(el);
    if (!el.classList.contains("num")) {
      if (el.closest("button")) return;
      // Clic dans la zone vide ou au bord d'une ligne : on quitte la sélection.
      if (!at || !el.closest("input")) { this.store.clearSelection(); return; }
      // Depuis une case : tirer vers une autre ligne sélectionne les lignes traversées.
      this.drag = { mode: "cell", from: at.row, rows: [], x: e.clientX, y: e.clientY, active: false, target: -1, collapse: null };
      return;
    }
    if (!at) return;
    e.preventDefault();
    this.focusNum(at.row);
    if (e.shiftKey) { this.store.selectRange(at.row); return; }
    if (e.ctrlKey || e.metaKey) { this.store.toggleSelect(at.row); return; }
    const picked = this.store.selection.has(this.store.rows[at.row]!.id);
    // Sur une ligne déjà sélectionnée : on déplace le bloc ; sinon tirer sélectionne une plage.
    if (!picked) this.store.selectOnly(at.row);
    this.drag = {
      mode: picked ? "move" : "select", from: at.row, rows: this.store.selectedIndices(), x: e.clientX, y: e.clientY,
      active: false, target: -1, collapse: picked && this.store.selection.size > 1 ? at.row : null
    };
    el.setPointerCapture(e.pointerId);
  }

  /** Ligne sous la hauteur `y` (la première ou la dernière au-delà des bords). */
  private rowAt(y: number): number {
    const rows = this.store.rows;
    for (let i = 0; i < rows.length; i++) if (y < this.views.get(rows[i]!.id)!.el.getBoundingClientRect().bottom) return i;
    return rows.length - 1;
  }

  private dropIndex(y: number): number {
    const rows = this.store.rows;
    for (let i = 0; i < rows.length; i++) {
      const box = this.views.get(rows[i]!.id)!.el.getBoundingClientRect();
      if (y < box.top + box.height / 2) return i;
    }
    return rows.length;
  }

  private showDrop(target: number): void {
    this.body.querySelectorAll(".drop-before,.drop-end").forEach(el => el.classList.remove("drop-before", "drop-end"));
    const rows = this.store.rows;
    if (target < 0) return;
    const at = target < rows.length ? rows[target] : rows[rows.length - 1];
    this.views.get(at!.id)?.el.classList.add(target < rows.length ? "drop-before" : "drop-end");
  }

  private dragMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    if (!d.active) {
      if (d.mode === "cell") {
        if (this.rowAt(e.clientY) === d.from) return;
        d.mode = "select";
        getSelection()?.removeAllRanges();
        this.focusNum(d.from);
        this.store.selectOnly(d.from);
      } else if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      d.active = true;
      this.body.classList.add("dragging");
    }
    const box = this.body.getBoundingClientRect();
    if (e.clientY < box.top + 24) this.body.scrollTop -= 14;
    else if (e.clientY > box.bottom - 24) this.body.scrollTop += 14;
    if (d.mode === "select") { this.store.selectRange(this.rowAt(e.clientY)); return; }
    d.target = this.dropIndex(e.clientY);
    this.showDrop(d.target);
  }

  private release(drop: boolean): void {
    const d = this.drag;
    this.drag = null;
    this.body.classList.remove("dragging");
    this.showDrop(-1);
    if (!d) return;
    if (!d.active) { if (d.collapse !== null && drop) this.store.selectOnly(d.collapse); return; }
    if (d.mode !== "move" || !drop || d.target < 0) return;
    const at = this.store.moveTo(d.rows, d.target);
    if (at !== null) this.focusNum(at);
  }

  private copy(e: ClipboardEvent, cut: boolean): void {
    const at = this.locate(e.target);
    if (!at || at.col >= 0) return; // dans une case : copier-coller ordinaire
    const lines = this.store.targets().map(i => { const r = this.store.rows[i]!; return { label: r.label, op: r.op, params: r.params, comment: r.comment }; });
    e.clipboardData?.setData("text/plain", writeSource(lines, this.store.aligned));
    e.preventDefault();
    if (cut) this.removeRows();
  }

  /** Remplace l'opcode de la ligne courante et passe aux paramètres. */
  setMnemonic(mnemonic: string): void {
    const i = Math.min(this.store.cursor.row, this.store.rows.length - 1);
    this.store.edit(i, "op", mnemonic);
    this.render();
    this.focus(i, 2, "all");
  }

  private key(e: KeyboardEvent): void {
    const at = this.locate(e.target);
    if (!at || e.isComposing) return;
    if (at.col < 0) { this.numKey(e, at.row); return; }
    const { row, col } = at, input = e.target as HTMLInputElement;
    const ctrl = e.ctrlKey || e.metaKey, plain = !ctrl && !e.altKey;
    const collapsed = input.selectionStart === input.selectionEnd;
    const data = this.store.rows[row]!;
    const blank = !(data.label.trim() || data.op.trim() || data.params.trim() || data.comment.trim());
    const rows = this.store.rows.length;
    let handled = true;

    if (e.key === "Enter") {
      if (e.shiftKey) this.insert(row);
      else if (ctrl) this.insert(row + 1);
      else if (col < 3) this.focus(row, col + 1, "all");
      else this.insert(row + 1);
    } else if (e.key === "Tab" && plain) {
      const c = col + (e.shiftKey ? -1 : 1);
      if (c >= 0 && c <= 3) this.focus(row, c, "all");
      else if (c > 3) { if (row < rows - 1) this.focus(row + 1, 0, "all"); else this.insert(row + 1); }
      else if (row > 0) this.focus(row - 1, 3, "all");
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !ctrl) {
      const delta = e.key === "ArrowUp" ? -1 : 1;
      if (e.altKey) this.moveRows(delta);
      else if (e.shiftKey) {
        // Maj+↑/↓ : on passe à la sélection de lignes
        const to = Math.max(0, Math.min(rows - 1, row + delta));
        this.store.anchor = row;
        this.store.selectRange(to);
        this.focusNum(to);
      } else if (row + delta >= 0 && row + delta < rows) this.focus(row + delta, col);
      else handled = false; // au bord du tableau, la flèche continue vers les autres commandes (sdk/arrows.ts)
    } else if (e.key === "ArrowLeft" && plain && !e.shiftKey && collapsed && input.selectionStart === 0) {
      if (col > 0) this.focus(row, col - 1, "end"); else handled = false;
    } else if (e.key === "ArrowRight" && plain && !e.shiftKey && collapsed && input.selectionStart === input.value.length) {
      if (col < 3) this.focus(row, col + 1, "start"); else handled = false;
    } else if (e.key === "Delete" && ctrl) {
      this.removeRows();
    } else if ((e.key === "Backspace" || e.key === "Delete") && plain && blank && rows > 1) {
      this.removeAt(row, e.key === "Backspace" ? [Math.max(0, row - 1), 3] : [row, col]);
    } else if (ctrl && !e.altKey && e.key.toLowerCase() === "d") {
      this.duplicateRows();
    } else handled = false;

    if (handled) e.preventDefault();
  }

  /** Touches quand le focus est sur un numéro de ligne : elles agissent sur les lignes sélectionnées. */
  private numKey(e: KeyboardEvent, row: number): void {
    const ctrl = e.ctrlKey || e.metaKey, rows = this.store.rows.length;
    let handled = true;
    if (e.key === "Escape" && this.drag) this.release(false);
    else if (e.key === "Escape") this.store.clearSelection();
    else if (e.key === "Delete" || e.key === "Backspace") this.removeRows();
    else if (e.key === "Enter" || e.key === "F2") this.focus(row, this.store.cursor.col, "end");
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const delta = e.key === "ArrowUp" ? -1 : 1, to = Math.max(0, Math.min(rows - 1, row + delta));
      if (e.altKey) this.moveRows(delta);
      else if (e.shiftKey) { this.store.selectRange(to); this.focusNum(to); }
      else { this.store.selectOnly(to); this.focusNum(to); }
    } else if (e.key === "ArrowRight" && !ctrl && !e.altKey && !e.shiftKey) this.focus(row, 0, "start");
    else if (ctrl && e.key.toLowerCase() === "a") this.store.selectAll();
    else if (ctrl && !e.altKey && e.key.toLowerCase() === "d") this.duplicateRows();
    else handled = false; // Ctrl+C / X / V : événements copy, cut et paste
    if (handled) e.preventDefault();
  }

  private paste(e: ClipboardEvent): void {
    const at = this.locate(e.target);
    const lines = splitLines(e.clipboardData?.getData("text/plain") ?? "");
    if (!at || (at.col >= 0 && lines.length < 2) || (at.col < 0 && !lines.some(l => l.trim()))) return; // collage ordinaire dans la case
    e.preventDefault();
    this.focus(this.store.paste(at.row, lines.map(parseLine)), 0);
  }

  private openMenu(row: number, x: number, y: number): void {
    this.closeMenu();
    const menu = document.createElement("div");
    menu.className = "ctxmenu";
    const n = this.store.selection.size, many = n > 1 ? ` (${n} lignes)` : "";
    const entries: ([string, string, () => void] | null)[] = [
      ["Insérer une ligne au-dessus", "Maj+Entrée", () => this.insert(row)],
      ["Insérer une ligne en dessous", "Ctrl+Entrée", () => this.insert(row + 1)],
      [`Dupliquer${many}`, "Ctrl+D", () => this.duplicateRows()],
      ...(this.options.breakpoints === false ? [] : [["Point d'arrêt", "F9", () => this.store.toggleBreakpoint(row)] as [string, string, () => void]]),
      null,
      [`Monter${many}`, "Alt+↑", () => this.moveRows(-1)],
      [`Descendre${many}`, "Alt+↓", () => this.moveRows(1)],
      null,
      [`Supprimer${many}`, "Ctrl+Suppr", () => this.removeRows()]
    ];
    for (const entry of entries) {
      if (!entry) { menu.append(document.createElement("hr")); continue; }
      const [label, keys, run] = entry;
      const b = document.createElement("button");
      b.append(label, Object.assign(document.createElement("kbd"), { textContent: keys }));
      b.onclick = () => { this.closeMenu(); run(); };
      menu.append(b);
    }
    (this.options.menuHost ?? document.body).append(menu);
    menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 4)}px`;
    menu.style.top = `${Math.min(y, innerHeight - menu.offsetHeight - 4)}px`;
    this.menu = menu;
  }

  closeMenu(): boolean {
    const open = !!this.menu;
    this.menu?.remove();
    this.menu = null;
    return open;
  }
}
