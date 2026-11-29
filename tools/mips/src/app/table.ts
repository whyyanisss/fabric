/** Le tableau Label / Opcode / Paramètres / Commentaires et sa navigation au clavier. */

import type { Line } from "../core/source.ts";
import { parseLine, splitLines } from "../core/source.ts";
import type { Store } from "./store.ts";

export const COLUMNS: readonly [keyof Line, string][] = [["label", "Label"], ["op", "Opcode"], ["params", "Paramètres"], ["comment", "Commentaires"]];

export type Caret = "start" | "end" | "all";

interface RowView { el: HTMLElement; num: HTMLElement; inputs: HTMLInputElement[] }

export class TableView {
  private store: Store;
  private body: HTMLElement;
  private views = new Map<number, RowView>();
  private execId: number | null = null;
  private menu: HTMLElement | null = null;

  constructor(host: HTMLElement, store: Store) {
    this.store = store;
    host.innerHTML = `<div class="thead"><span class="num">#</span><span></span>${COLUMNS.map(([k, name]) => `<span class="c-${k}">${name}</span>`).join("")}</div><div class="tbody"></div>`;
    this.body = host.querySelector(".tbody")!;
    this.body.addEventListener("input", e => {
      const at = this.locate(e.target);
      if (at && at.col >= 0) this.store.edit(at.row, COLUMNS[at.col]![0], (e.target as HTMLInputElement).value);
    });
    this.body.addEventListener("focusin", e => {
      const at = this.locate(e.target);
      if (at && at.col >= 0) this.store.setCursor(at.row, at.col);
    });
    this.body.addEventListener("keydown", e => this.key(e));
    this.body.addEventListener("paste", e => this.paste(e));
    this.body.addEventListener("click", e => {
      const at = this.locate(e.target);
      if (at && (e.target as HTMLElement).classList.contains("plus")) this.insert(at.row + 1);
    });
    this.body.addEventListener("dblclick", e => {
      const at = this.locate(e.target);
      if (at && (e.target as HTMLElement).classList.contains("num")) this.store.toggleBreakpoint(at.row);
    });
    this.body.addEventListener("contextmenu", e => {
      const at = this.locate(e.target);
      if (!at) return;
      e.preventDefault();
      this.openMenu(at.row, e.clientX, e.clientY);
    });
    addEventListener("pointerdown", e => { if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu(); }, true);
    this.render();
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
    num.title = "Double-clic : point d'arrêt (F9)";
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

  remove(index: number, then?: [number, number]): void {
    const col = this.store.cursor.col;
    this.store.remove(index);
    this.focus(...(then ?? [index, col]));
  }

  duplicate(index: number): void {
    const col = this.store.cursor.col, at = this.store.duplicate(index);
    if (at !== null) this.focus(at, col);
  }

  move(index: number, delta: number): void {
    const col = this.store.cursor.col;
    if (this.store.move(index, delta)) this.focus(index + delta, col);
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
    if (!at || at.col < 0 || e.isComposing) return;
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
      if (e.altKey) this.move(row, delta);
      else if (row + delta >= 0 && row + delta < rows) this.focus(row + delta, col);
    } else if (e.key === "ArrowLeft" && plain && !e.shiftKey && collapsed && input.selectionStart === 0) {
      if (col > 0) this.focus(row, col - 1, "end"); else if (row > 0) this.focus(row - 1, 3, "end");
    } else if (e.key === "ArrowRight" && plain && !e.shiftKey && collapsed && input.selectionStart === input.value.length) {
      if (col < 3) this.focus(row, col + 1, "start"); else if (row < rows - 1) this.focus(row + 1, 0, "start");
    } else if (e.key === "Delete" && ctrl) {
      this.remove(row);
    } else if ((e.key === "Backspace" || e.key === "Delete") && plain && blank && rows > 1) {
      this.remove(row, e.key === "Backspace" ? [Math.max(0, row - 1), 3] : [row, col]);
    } else if (ctrl && !e.altKey && e.key.toLowerCase() === "d") {
      this.duplicate(row);
    } else handled = false;

    if (handled) e.preventDefault();
  }

  private paste(e: ClipboardEvent): void {
    const at = this.locate(e.target);
    const lines = splitLines(e.clipboardData?.getData("text/plain") ?? "");
    if (!at || lines.length < 2) return; // collage ordinaire dans la case
    e.preventDefault();
    this.focus(this.store.paste(at.row, lines.map(parseLine)), 0);
  }

  private openMenu(row: number, x: number, y: number): void {
    this.closeMenu();
    const menu = document.createElement("div");
    menu.className = "ctxmenu";
    const entries: ([string, string, () => void] | null)[] = [
      ["Insérer une ligne au-dessus", "Maj+Entrée", () => this.insert(row)],
      ["Insérer une ligne en dessous", "Ctrl+Entrée", () => this.insert(row + 1)],
      ["Dupliquer", "Ctrl+D", () => this.duplicate(row)],
      ["Point d'arrêt", "F9", () => this.store.toggleBreakpoint(row)],
      null,
      ["Monter", "Alt+↑", () => this.move(row, -1)],
      ["Descendre", "Alt+↓", () => this.move(row, 1)],
      null,
      ["Supprimer", "Ctrl+Suppr", () => this.remove(row)]
    ];
    for (const entry of entries) {
      if (!entry) { menu.append(document.createElement("hr")); continue; }
      const [label, keys, run] = entry;
      const b = document.createElement("button");
      b.append(label, Object.assign(document.createElement("kbd"), { textContent: keys }));
      b.onclick = () => { this.closeMenu(); run(); };
      menu.append(b);
    }
    document.body.append(menu);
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
