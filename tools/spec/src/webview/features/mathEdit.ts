import { FormulaEditor } from "../../core/math/edit.ts";
import { areaOf, caretAt, carets, markedTex, nearest, vertical, type Caret } from "../../core/math/caret.ts";
import { DEFAULT_MATH_SIZE, mathProps } from "../../core/math/math.ts";
import { PALETTE, type PaletteButton } from "../../core/math/symbols.ts";
import type { MarkBox } from "../../core/math/typeset.ts";
import { deleteObjects } from "../../core/model/index.ts";
import { PT_MM } from "../../core/text/styles.ts";
import { flash, sel, sync, vscode, workspace, ws } from "../app/context.ts";
import { loadMath, markedTypeset, mathReady } from "../services/mathLoader.ts";
import { closeEditor } from "./text.ts";

/**
 * Saisie d'une formule sur la page : la formule dessinée est l'éditeur. Une zone de texte invisible reçoit le clavier,
 * `FormulaEditor` tient l'arbre et le curseur, et chaque frappe recompose l'objet du document. Il n'y a donc rien à
 * valider : quitter la formule, d'un clic, par Entrée ou par Échap, garde ce qui est écrit.
 */

interface Session {
  id: string;
  f: FormulaEditor;
  /** Calque du curseur et de la sélection, posé sur l'objet. */
  layer: HTMLElement;
  keys: HTMLTextAreaElement;
  boxes: Map<string, MarkBox>;
  list: Caret[];
  /** Dernière source écrite dans le document. */
  written: string;
}

let cur: Session | null = null;
let bar: HTMLElement | null = null;
/** Rangée de signes ouverte dans la palette (gardée d'une formule à l'autre). */
let drawer: "greek" | "symbols" | null = null;

const object = () => (cur ? sync.doc?.objects[cur.id] : undefined);

/** Ouvre la formule sur la page ; `at` : le curseur se place sous ce point de l'écran. */
export function editMath(id: string, at?: { x: number; y: number }): void {
  if (!mathReady()) {
    void loadMath(m => vscode.postMessage(m)).then(() => editMath(id, at)).catch(e => flash(String((e as Error).message)));
    return;
  }
  closeMath();
  closeEditor(true);
  const o = sync.doc?.objects[id], wrap = o ? workspace.wrapOf(o.page) : null;
  if (!o || !wrap || o.type !== "math" || !sync.editable) return;
  if (o.locked) { flash("Verrouillé (Ctrl+L)."); return; }
  if (sel.ids.length !== 1 || sel.ids[0] !== id) sel.select([id]);
  if (sel.hover) { sel.hover = null; sel.draw(); }
  const layer = document.createElement("div"), keys = document.createElement("textarea"), f = new FormulaEditor(mathProps(o).tex);
  layer.className = "math-layer";
  keys.className = "math-keys";
  keys.spellcheck = false;
  keys.setAttribute("autocapitalize", "off");
  keys.setAttribute("aria-label", "Saisie de la formule");
  layer.append(keys);
  wrap.append(layer);
  const s: Session = cur = { id, f, layer, keys, boxes: new Map(), list: [], written: f.tex };
  listen(s);
  measure();
  if (at) { const c = caretUnder(at.x, at.y); if (c) f.place(c.row, c.at); }
  keys.focus({ preventScroll: true });
  draw();
  flash("/ ^ _ · Tab : case suivante · Entrée : terminer");
}

/** Formule en cours de saisie ? */
export const mathEditing = (): boolean => cur !== null;

/** Termine la saisie. Une formule vide disparaît. */
export function closeMath(): void {
  const s = cur;
  if (!s) return;
  s.f.finish();
  commitMath();
  drop();
  if (s.f.empty && sync.doc?.objects[s.id]) { sel.clear(); sync.update(d => deleteObjects(d, [s.id]), true); }
  else sel.draw();
}

/** Quitte sans rien écrire (document rechargé, objet supprimé ailleurs). */
export function dropMath(): void { if (cur) drop(); }

function drop(): void {
  const s = cur!, focused = document.activeElement === s.keys;
  cur = null;
  s.layer.remove();
  if (bar) bar.hidden = true;
  if (focused) ws.focus({ preventScroll: true });
}

/** Ctrl+Z / Ctrl+Y relayés par VS Code. */
export function mathHistory(dir: "undo" | "redo"): boolean {
  if (!cur) return false;
  cur.f[dir]();
  update();
  return true;
}

/* ---------- Document ---------- */

const emOf = (): number => (mathProps(object()!).size ?? DEFAULT_MATH_SIZE) * PT_MM;

/** Compose la formule avec ses repères ; erreur de TeX : la précédente reste, avec un message. */
function measure(): ReturnType<NonNullable<ReturnType<typeof markedTypeset>>> | null {
  const s = cur!, p = mathProps(object()!);
  try {
    const r = markedTypeset()!(markedTex(s.f.root), p.display, p.size ?? DEFAULT_MATH_SIZE);
    s.boxes = r.boxes;
    s.list = carets(s.f.root, r.boxes, { ...r.render, em: emOf() });
    return r;
  } catch (e) {
    flash(`Formule : ${(e as Error).message}`);
    return null;
  }
}

/** Après une touche ou un clic : écrit la formule si elle a changé, puis redessine le curseur. */
function update(): void {
  const s = cur, o = object();
  if (!s) return;
  if (!o) { drop(); return; }
  if (s.f.tex === s.written) {
    // Parenthèses retirées puis remises, case vidée : l'arbre a pu changer sans que la source change.
    measure();
    draw();
    return;
  }
  const tex = s.written = s.f.tex, r = measure();
  sync.update(d => {
    const t = d.objects[s.id]!, { error: _e, ...p } = mathProps(t), base = p.render?.baseline;
    t.props = { ...p, tex, ...(r ? { render: r.render } : {}) } as unknown as Record<string, unknown>;
    if (!r) return;
    t.w = r.render.w;
    t.h = r.render.h;
    // La ligne d'écriture ne bouge pas quand une fraction agrandit la formule vers le haut.
    if (base !== undefined) t.y = Math.max(0, t.y + base - r.render.baseline);
  }, `math:${s.id}`);
  draw();
}

/** Écrit la formule telle qu'elle sera imprimée (sans les cases vides montrées pendant un calcul aligné). */
export function commitMath(): void {
  const s = cur, o = object(), retypeset = mathReady();
  if (!s || !o || !retypeset) return;
  update();
  if (!s.f.tex.includes("{aligned}") || s.written !== mathProps(object()!).tex) return;
  sync.update(d => retypeset(d.objects[s.id]!), `math:${s.id}`);
}

/* ---------- Clavier ---------- */

const IN_VSCODE = location.protocol === "vscode-webview:";

function listen(s: Session): void {
  const { keys, f } = s;
  keys.addEventListener("keydown", e => {
    if (e.isComposing) return;
    // AltGr arrive en Ctrl+Alt : ce n'est pas un raccourci (« \ », « { », « ^ » d'un clavier français).
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = e.key.toLowerCase();
    if (mod && (k === "z" || k === "y")) {
      if (IN_VSCODE) return;
      e.preventDefault();
      if (k === "y" || e.shiftKey) f.redo(); else f.undo();
      update();
      return;
    }
    if (mod && k !== "a" && k !== "home" && k !== "end" && k !== "backspace") return;
    switch (e.key) {
      case "ArrowLeft": f.move(-1, e.shiftKey); break;
      case "ArrowRight": f.move(1, e.shiftKey); break;
      case "ArrowUp": case "ArrowDown": {
        const from = caretAt(s.list, f.row, f.at), to = from && vertical(f.root, s.list, from, e.key === "ArrowUp" ? -1 : 1);
        if (to) f.place(to.row, to.at, e.shiftKey);
        break;
      }
      case "Home": f.edge(-1, e.shiftKey); break;
      case "End": f.edge(1, e.shiftKey); break;
      case "Tab": f.tab(e.shiftKey); break;
      case "Backspace": f.backspace(); break;
      case "Delete": f.del(); break;
      case "Enter":
        e.preventDefault();
        if (e.shiftKey) f.newline(); else if (!f.enterKey()) { closeMath(); return; }
        break;
      case "Escape": e.preventDefault(); e.stopPropagation(); closeMath(); return;
      default:
        if (mod && k === "a") { f.selectAll(); break; }
        return; // caractère : il arrive par « input »
    }
    e.preventDefault();
    update();
  });
  const take = () => { const v = keys.value; keys.value = ""; if (v) { f.type(v); update(); } };
  keys.addEventListener("input", e => { if (!(e as InputEvent).isComposing) take(); });
  keys.addEventListener("compositionend", take);
  const clip = (e: ClipboardEvent, t: string) => { e.preventDefault(); e.stopPropagation(); if (t) e.clipboardData?.setData("text/plain", t); };
  keys.addEventListener("copy", e => clip(e, f.copy()));
  keys.addEventListener("cut", e => { clip(e, f.cutSelection()); update(); });
  keys.addEventListener("paste", e => { const t = e.clipboardData?.getData("text/plain") ?? ""; clip(e, ""); f.paste(t); update(); });
  // Focus parti ailleurs dans l'interface : fin de la saisie. Fenêtre quittée : elle reprend au retour.
  keys.addEventListener("blur", () => setTimeout(() => { if (cur === s && document.hasFocus() && document.activeElement !== keys) closeMath(); }, 0));
}

/* ---------- Souris ---------- */

const MARGIN = 2.5; // mm autour de la formule qui lui appartiennent encore

function caretUnder(x: number, y: number): Caret | undefined {
  const o = object()!, p = workspace.toPage(o.page, x, y);
  return nearest(cur!.list, p.x - o.x, p.y - o.y);
}

/** Clic sur la zone de travail : place le curseur (true), ou termine la saisie si le clic est ailleurs. */
export function mathPointerDown(e: PointerEvent): boolean {
  const s = cur, o = object();
  if (!s || !o || e.button === 1) return false;
  const p = workspace.toPage(o.page, e.clientX, e.clientY);
  if (e.button !== 0 || p.x < o.x - MARGIN || p.x > o.x + o.w + MARGIN || p.y < o.y - MARGIN || p.y > o.y + o.h + MARGIN) { closeMath(); return false; }
  e.preventDefault();
  const c = caretUnder(e.clientX, e.clientY);
  if (!c) return true;
  s.f.place(c.row, c.at, e.shiftKey);
  update();
  const from = { row: s.f.row, at: s.f.at };
  const move = (m: PointerEvent) => {
    const to = cur === s ? caretUnder(m.clientX, m.clientY) : undefined;
    if (!to) return;
    s.f.place(from.row, from.at);
    if (to.row !== from.row || to.at !== from.at) s.f.place(to.row, to.at, true);
    draw();
  };
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
  if (!e.shiftKey) { addEventListener("pointermove", move); addEventListener("pointerup", up); }
  return true;
}

/** Double-clic dans la formule en cours : toute la case. */
export function mathDoubleClick(): boolean {
  if (!cur) return false;
  cur.f.selectRow();
  draw();
  return true;
}

/* ---------- Dessin ---------- */

function draw(): void {
  const s = cur, o = object();
  if (!s) return;
  if (!o) { drop(); return; }
  const k = workspace.scale, { f, layer, keys } = s, c = caretAt(s.list, f.row, f.at);
  layer.style.left = `${o.x * k}px`;
  layer.style.top = `${o.y * k}px`;
  for (const el of layer.querySelectorAll("i, b")) el.remove();
  const box = (cls: string, a: { x0: number; y0: number; x1: number; y1: number } | null | undefined, pad = 0) => {
    if (!a) return;
    const el = document.createElement("i");
    el.className = cls;
    el.style.cssText = `left:${(a.x0 - pad) * k}px;top:${(a.y0 - pad) * k}px;width:${(a.x1 - a.x0 + 2 * pad) * k}px;height:${(a.y1 - a.y0 + 2 * pad) * k}px`;
    layer.append(el);
  };
  const p = f.path.at(-1), picked = f.selection;
  if (p) box("slot", f.row.length ? areaOf(f.row, 0, f.row.length, s.boxes) : s.boxes.get(`h${p.item.id}_${p.slot}`), 0.35);
  if (picked) box("picked", areaOf(f.row, ...picked, s.boxes));
  if (c) {
    if (!picked) box("caret", { x0: c.x, x1: c.x, y0: c.y0, y1: c.y1 });
    keys.style.left = `${c.x * k}px`;
    keys.style.top = `${c.y0 * k}px`;
    if (f.entry !== null) {
      const t = document.createElement("b");
      t.textContent = `\\${f.entry}`;
      t.style.cssText = `left:${c.x * k}px;top:${c.y1 * k + 3}px`;
      layer.append(t);
    }
    reveal(o.page, o.x + c.x, o.y + c.y0, o.y + c.y1);
  }
  placeBar();
}

/** Fait défiler la page si le curseur sort de la vue. */
function reveal(page: string, x: number, y0: number, y1: number): void {
  const v = ws.getBoundingClientRect(), a = workspace.toClient(page, x, y0), b = workspace.toClient(page, x, y1), m = 24;
  const dx = a.x > v.left + ws.clientWidth - m ? a.x - v.left - ws.clientWidth + m : a.x < v.left + m ? a.x - v.left - m : 0;
  const dy = b.y > v.top + ws.clientHeight - m ? b.y - v.top - ws.clientHeight + m : a.y < v.top + m ? a.y - v.top - m : 0;
  if (dx || dy) ws.scrollBy(dx, dy);
}

/* ---------- Palette ---------- */

const button = ([label, what, title]: PaletteButton) => `<button type="button" data-ins="${what.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" title="${title.replace(/"/g, "&quot;")}" aria-label="${title.split(" : ")[0]!}">${label}</button>`;

function barHtml(inGrid: boolean): string {
  const tab = (k: "greek" | "symbols", label: string, title: string) => `<button type="button" data-drawer="${k}" title="${title}" aria-pressed="${drawer === k}">${label}</button>`;
  return `<div>${PALETTE.structures.map(button).join("")}<span></span>${tab("greek", "αβγ", "Lettres grecques")}${tab("symbols", "≤∞", "Signes")}</div>
    ${drawer ? `<div>${PALETTE[drawer].map(button).join("")}</div>` : ""}
    ${inGrid ? `<div class="grid"><button type="button" data-grid="line+" title="Ligne en dessous (Entrée)">+ ligne</button><button type="button" data-grid="line-">− ligne</button><button type="button" data-grid="column+" title="Colonne à droite (&amp;)">+ colonne</button><button type="button" data-grid="column-">− colonne</button></div>` : ""}`;
}

let barKey = "";
function placeBar(): void {
  const o = object();
  if (!bar || !cur || !o) return;
  const inGrid = !!cur.f.grid, key = `${drawer}|${inGrid}`;
  if (key !== barKey) { barKey = key; bar.innerHTML = barHtml(inGrid); }
  bar.hidden = false;
  const v = ws.getBoundingClientRect(), a = workspace.toClient(o.page, o.x, o.y), b = workspace.toClient(o.page, o.x, o.y + o.h);
  bar.style.maxWidth = `${ws.clientWidth - 16}px`;
  const w = bar.offsetWidth, h = bar.offsetHeight, above = a.y - h - 16;
  const top = above >= v.top + 6 ? above : Math.min(b.y + 28, v.top + ws.clientHeight - h - 6);
  bar.style.left = `${Math.max(v.left + 8, Math.min(v.left + ws.clientWidth - w - 8, a.x - 6))}px`;
  bar.style.top = `${top}px`;
}

/** Branchements (appelé une fois au démarrage). */
export function install(): void {
  bar = document.createElement("div");
  bar.id = "mathbar";
  bar.hidden = true;
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Formule");
  document.body.appendChild(bar);
  bar.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); });
  bar.addEventListener("mousedown", e => e.preventDefault()); // le clavier reste à la formule
  bar.addEventListener("click", e => {
    const b = (e.target as Element).closest<HTMLElement>("button"), f = cur?.f;
    if (!b || !f) return;
    if (b.dataset.drawer) { const k = b.dataset.drawer as "greek" | "symbols"; drawer = drawer === k ? null : k; draw(); return; }
    if (b.dataset.grid) { const [what, d] = [b.dataset.grid.slice(0, -1) as "line" | "column", b.dataset.grid.endsWith("+") ? 1 : -1] as const; f[what](d); }
    else if (b.dataset.ins) f.insert(b.dataset.ins);
    update();
  });
  // Zoom, défilement, recalcul du document : le curseur suit la formule.
  const inner = sel.draw.bind(sel);
  sel.draw = () => { inner(); if (cur) draw(); };
  ws.addEventListener("scroll", () => placeBar(), { passive: true });
  addEventListener("resize", () => placeBar());
}
