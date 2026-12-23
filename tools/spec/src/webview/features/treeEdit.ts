import * as ops from "../../core/filetree/edit.ts";
import { fileTreeProps, iconChoices, iconId, iconLabel, iconShape, rowAt, rowRect, treeInk, visibleRows, type TreeNode } from "../../core/filetree/filetree.ts";
import { deleteObjects, setProps } from "../../core/model/index.ts";
import { flash, fonts, sel, sync, workspace, ws } from "../app/context.ts";
import { closeEditor } from "./text.ts";

/**
 * Arborescence écrite sur la page : le dessin est l'éditeur. Un champ sans fond, posé sur le nom de la ligne courante,
 * reçoit le clavier ; chaque frappe va aussitôt dans le document. À la souris : chevron = plier, icône = la choisir,
 * glisser une ligne = la ranger ailleurs. Il n'y a rien à valider ; quitter retire les lignes restées sans nom.
 */

interface Session {
  id: string;
  /** Nœud en cours de saisie. */
  at: number;
  layer: HTMLElement;
  input: HTMLInputElement;
  /** Fond de la ligne courante, et repère de la ligne qu'on glisse. */
  mark: HTMLElement;
  line: HTMLElement;
  bar: HTMLElement;
  picker: HTMLElement | null;
}
let cur: Session | null = null;
const IN_VSCODE = location.protocol === "vscode-webview:";

const object = () => (cur ? sync.doc?.objects[cur.id] : undefined);
const nodesOf = (): TreeNode[] => fileTreeProps(object()!).nodes ?? [];
const rowsOf = (): number[] => visibleRows(fileTreeProps(object()!));

/** Arborescence en cours de saisie ? */
export const treeEditing = (): boolean => cur !== null;

/** Ouvre l'arborescence sur la page ; `at` : la ligne sous ce point de l'écran ; `all` : son nom est choisi en entier. */
export function editTree(id: string, at?: { x: number; y: number }, all = false): void {
  closeTree();
  closeEditor(true);
  const o = sync.doc?.objects[id], wrap = o ? workspace.wrapOf(o.page) : null;
  if (!o || !wrap || o.type !== "filetree" || !sync.editable) return;
  if (o.locked) { flash("Verrouillé (Ctrl+L)."); return; }
  if (sel.ids.length !== 1 || sel.ids[0] !== id) sel.select([id]);
  if (sel.hover) { sel.hover = null; sel.draw(); }
  const el = (tag: string, cls: string) => Object.assign(document.createElement(tag), { className: cls });
  const layer = el("div", "tree-layer"), mark = el("i", "row"), line = el("i", "drop"), input = el("input", "tree-name f-sans-regular") as HTMLInputElement, bar = el("div", "");
  line.hidden = true;
  Object.assign(input, { type: "text", spellcheck: false, placeholder: "nom", autocomplete: "off" });
  input.setAttribute("aria-label", "Nom du dossier ou du fichier");
  bar.id = "treebar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Arborescence");
  layer.append(mark, line, input);
  wrap.append(layer);
  document.body.append(bar);
  const s: Session = cur = { id, at: 0, layer, input, mark, line, bar, picker: null };
  listen(s);
  if (!nodesOf().length) write(ops.addBelow([], 0));
  const row = at ? rowUnder(at.y) : 0;
  go(rowsOf()[row] ?? 0, at ? caretUnder(row, at.x) : undefined);
  if (all) input.select();
  flash("Entrée : ligne suivante · Tab : dans le dossier · / : crée un dossier · Échap : terminer");
}

/** Termine la saisie. Une arborescence sans aucun nom disparaît. */
export function closeTree(): void {
  const s = cur, o = object();
  if (!s) return;
  const before = o ? nodesOf() : [], kept = ops.tidy(before);
  drop();
  if (!o) return;
  if (!kept.length) { sel.clear(); sync.update(d => deleteObjects(d, [s.id]), true); }
  else if (JSON.stringify(kept) !== JSON.stringify(before)) sync.update(d => setProps(d, [s.id], { nodes: kept }));
  sel.draw();
}

/** Quitte sans rien écrire (document rechargé, objet supprimé ailleurs). */
export function dropTree(): void { if (cur) drop(); }

function drop(): void {
  const s = cur!, a = document.activeElement, focused = s.layer.contains(a) || !!s.picker?.contains(a);
  cur = null;
  for (const el of [s.layer, s.bar, s.picker]) el?.remove();
  if (focused) ws.focus({ preventScroll: true });
}

/** Ctrl+Z / Ctrl+Y (aussi relayés par VS Code) : l'historique du document, sans quitter la saisie. */
export function treeHistory(dir: "undo" | "redo"): boolean {
  if (!cur) return false;
  sync[dir]();
  if (cur && object()) go(cur.at);
  return true;
}

/* ---------- Document ---------- */

/** Écrit le résultat d'une opération ; `typing` : les frappes d'un même nom se regroupent dans une étape. */
function write(r: ops.Edited | null, typing = false): boolean {
  const s = cur;
  if (!s || !r) return false;
  s.at = r.at;
  sync.update(d => setProps(d, [s.id], { nodes: r.nodes }), typing ? `tree:${s.id}:${r.at}` : true);
  return true;
}
/** Opération, puis curseur sur la ligne rendue. */
const run = (r: ops.Edited | null, caret?: number): void => { if (write(r)) go(r!.at, caret); };
const caret = (): number | undefined => cur!.input.selectionStart ?? undefined;

/** Place la saisie sur le nœud `i` (caché par un dossier replié : sur ce dossier). */
function go(i: number, at?: number): void {
  const s = cur;
  if (!s || !object()) return;
  s.at = rowsOf().filter(r => r <= i).at(-1) ?? 0;
  const name = nodesOf()[s.at]?.name ?? "", c = Math.min(at ?? name.length, name.length);
  s.input.value = name;
  s.input.focus({ preventScroll: true });
  s.input.setSelectionRange(c, c);
  draw();
  reveal();
}

const rowOf = (): number => rowsOf().indexOf(cur!.at);

/* ---------- Clavier ---------- */

function enter(): void {
  const s = cur!, nodes = nodesOf();
  if (!s.input.value.trim()) { // ligne vide : elle sort du dossier ; au premier niveau, c'est fini
    const out = ops.outdent(nodes, s.at);
    if (out) run(out); else closeTree();
  } else run(s.input.selectionEnd === 0 ? ops.addAbove(nodes, s.at) : ops.addBelow(nodes, s.at));
}

function indent(): void {
  const r = ops.indent(nodesOf(), cur!.at);
  if (r) run(r, caret()); else flash("Pas de dossier au-dessus où ranger cette ligne.");
}

function removeRow(): void {
  const up = rowsOf()[rowOf() - 1] ?? 0, r = ops.remove(nodesOf(), cur!.at);
  run(r.nodes.length ? { ...r, at: up } : ops.addBelow([], 0));
}

function key(e: KeyboardEvent): void {
  const s = cur;
  if (!s || e.isComposing) return;
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = e.key.toLowerCase(), nodes = nodesOf();
  if (mod && (k === "z" || k === "y")) { if (IN_VSCODE) return; treeHistory(k === "y" || e.shiftKey ? "redo" : "undo"); }
  else if (e.key === "Enter") enter();
  else if (e.key === "Escape") closeTree();
  else if (e.key === "Tab") { if (e.shiftKey) run(ops.outdent(nodes, s.at), caret()); else indent(); }
  else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !mod) {
    const d = e.key === "ArrowUp" ? -1 : 1, next = rowsOf()[rowOf() + d];
    if (e.altKey) run(ops.shift(nodes, s.at, d), caret());
    else if (next !== undefined) go(next, caret());
  } else if ((e.key === "Delete" && mod) || (e.key === "Backspace" && !s.input.value && nodes.length > 1 && !ops.hasKids(nodes, s.at))) removeRow();
  else return;
  e.preventDefault();
  e.stopPropagation();
}

/** Le nom a changé : un « / » a pu créer des dossiers et déplacer la saisie. */
function typed(): void {
  const s = cur;
  if (!s) return;
  const from = s.at, r = ops.rename(nodesOf(), from, s.input.value), moved = r.at !== from;
  write(r, !moved);
  if (moved) go(r.at);
  else if (s.input.value !== r.nodes[r.at]!.name) go(r.at, caret());
  else { draw(); reveal(); }
}

function pasteText(text: string): boolean {
  const r = ops.paste(nodesOf(), cur!.at, text);
  run(r);
  return !!r;
}

function listen(s: Session): void {
  const { input, bar } = s;
  input.addEventListener("keydown", key);
  input.addEventListener("input", e => { if (!(e as InputEvent).isComposing) typed(); });
  input.addEventListener("compositionend", typed);
  input.addEventListener("paste", e => {
    const t = e.clipboardData?.getData("text/plain") ?? "";
    e.stopPropagation();
    if (/\n/.test(t.trim())) { e.preventDefault(); pasteText(t); } // un seul nom : collage ordinaire
  });
  // Focus parti ailleurs dans l'interface : fin de la saisie. Fenêtre quittée : elle reprend au retour.
  input.addEventListener("blur", () => setTimeout(() => {
    const a = document.activeElement;
    if (cur === s && document.hasFocus() && a !== input && !s.picker?.contains(a)) closeTree();
  }, 0));
  bar.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); });
  bar.addEventListener("mousedown", e => e.preventDefault()); // le clavier reste à la ligne
  bar.addEventListener("click", e => {
    const act = (e.target as Element).closest<HTMLElement>("button")?.dataset.act, nodes = nodesOf();
    closePicker();
    if (act === "file" || act === "folder") run(ops.addBelow(nodes, s.at, act === "folder"));
    else if (act === "in") indent();
    else if (act === "out") run(ops.outdent(nodes, s.at), caret());
    else if (act === "kind") run(ops.toggleKind(nodes, s.at), caret());
    else if (act === "del") removeRow();
    else if (act === "paste") navigator.clipboard.readText().then(t => { if (cur === s && !pasteText(t)) flash("Rien à coller : copiez d'abord une arborescence."); }, () => flash("Collez avec Ctrl+V."));
  });
}

/* ---------- Souris ---------- */

/** Point de l'écran → repère de l'objet (mm). */
function local(x: number, y: number): { x: number; y: number } {
  const o = object()!, p = workspace.toPage(o.page, x, y);
  return { x: p.x - o.x, y: p.y - o.y };
}
const rowUnder = (y: number): number => Math.max(0, Math.min(rowsOf().length - 1, rowAt(object()!, local(0, y).y)));

/** Position dans le nom de la ligne `r` sous l'abscisse écran `x`. */
function caretUnder(r: number, x: number): number {
  const box = rowRect(object()!, r), name = nodesOf()[rowsOf()[r]!]?.name ?? "", f = fonts!["sans-regular"], target = local(x, 0).x - box.x;
  const width = (n: number) => (f.advance(name.slice(0, n)) / f.unitsPerEm) * box.text;
  let i = 0;
  while (i < name.length && (width(i) + width(i + 1)) / 2 < target) i++;
  return i;
}

/** Appui sur la zone de travail : true s'il concerne l'arborescence en cours ; ailleurs, la saisie se termine. */
export function treePointerDown(e: PointerEvent): boolean {
  const s = cur, o = object();
  if (!s || !o || e.button === 1) return false;
  const p = local(e.clientX, e.clientY);
  if (e.button !== 0 || p.x < 0 || p.x > o.w || p.y < 0 || p.y > o.h) { closeTree(); return false; }
  e.preventDefault();
  closePicker();
  const row = rowUnder(e.clientY), index = rowsOf()[row]!, box = rowRect(o, row);
  if (nodesOf()[index]!.folder && p.x >= box.chevron - 0.5 && p.x < box.icon) { run(ops.toggleOpen(nodesOf(), index)); return true; }
  const onIcon = p.x >= box.icon && p.x < box.x;
  go(index, onIcon ? undefined : caretUnder(row, e.clientX));
  // Au-delà de quelques pixels, la ligne se déplace ; son niveau suit l'écart horizontal depuis l'appui.
  const grab = p.x - box.icon;
  let target: { at: number; depth: number } | null = null, dragging = false;
  const move = (m: PointerEvent) => {
    if (cur !== s) return;
    dragging ||= Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 4;
    if (!dragging) return;
    const q = local(m.clientX, m.clientY);
    target = aim(index, q.x - grab, q.y);
  };
  const up = () => {
    for (const t of ["pointermove", "pointerup", "pointercancel"] as const) removeEventListener(t, t === "pointermove" ? move : up);
    s.line.hidden = true;
    s.layer.classList.remove("dragging");
    if (cur !== s) return;
    if (target) run(ops.moveTo(nodesOf(), index, target.at, target.depth));
    else if (onIcon && !dragging) pickIcon(index);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
  return true;
}

/** Point de chute d'une ligne glissée : entre deux lignes, au niveau donné par l'abscisse (mm). Trace le repère. */
function aim(index: number, x: number, y: number): { at: number; depth: number } | null {
  const s = cur!, o = object()!, nodes = nodesOf(), rows = rowsOf(), first = rowRect(o, 0);
  s.layer.classList.add("dragging");
  const gap = Math.max(0, Math.min(rows.length, Math.round((y - first.y) / first.h))), at = rows[gap] ?? nodes.length;
  const range = ops.depthRange(nodes, index, at);
  s.line.hidden = !range;
  if (!range) return null;
  const base = first.icon - nodes[rows[0]!]!.depth * first.indent;
  const depth = Math.max(range[0], Math.min(range[1], Math.round((x - base) / first.indent))), k = workspace.scale, left = base + depth * first.indent;
  s.line.style.cssText = `left:${left * k}px;top:${(first.y + gap * first.h) * k - 1}px;width:${Math.max(6, o.w - left - 1) * k}px`;
  return { at, depth };
}

/** Double-clic dans l'arborescence en cours : tout le nom. */
export function treeDoubleClick(): boolean {
  if (!cur) return false;
  if (!cur.picker) cur.input.select();
  return true;
}

/* ---------- Icônes ---------- */

const svgIcon = (id: string) => {
  const sh = iconShape(id);
  return `<svg viewBox="0 0 ${sh.s} ${sh.s}" width="20" height="20">${sh.p.map(([c, d, o]) => `<path d="${d}" fill="${c}"${o !== undefined ? ` fill-opacity="${o}"` : ""}/>`).join("")}</svg>`;
};

function closePicker(): void {
  const p = cur?.picker;
  if (!cur || !p) return;
  cur.picker = null;
  p.remove();
}

/** Choix de l'icône, sous la ligne ; « Automatique » la redonne au nom du fichier. */
function pickIcon(index: number): void {
  const s = cur!, o = object()!, n = nodesOf()[index]!, all = iconChoices(n.folder);
  const pick = document.createElement("div");
  pick.id = "treepick";
  pick.innerHTML = `<input type="search" placeholder="Chercher une icône…" spellcheck="false"><button type="button" class="auto" data-id="">${svgIcon(iconId({ name: n.name, folder: n.folder }))}<span>Automatique, d'après le nom</span></button><div></div>`;
  const q = pick.querySelector("input")!, grid = pick.querySelector("div")!;
  const fill = () => {
    const t = q.value.trim().toLowerCase(), first = (id: string) => Number(!iconLabel(id).startsWith(t));
    const list = all.filter(id => iconLabel(id).includes(t)).sort((a, b) => first(a) - first(b)).slice(0, 120);
    grid.innerHTML = list.map(id => `<button type="button" data-id="${id}" title="${iconLabel(id)}" aria-label="${iconLabel(id)}" aria-pressed="${n.icon === id}">${svgIcon(id)}</button>`).join("") || "<p>Aucune icône de ce nom.</p>";
  };
  const choose = (id: string) => { closePicker(); run(ops.setIcon(nodesOf(), index, id)); };
  fill();
  q.addEventListener("input", fill);
  pick.addEventListener("mousedown", e => { if (e.target !== q) e.preventDefault(); });
  pick.addEventListener("click", e => { const b = (e.target as Element).closest<HTMLElement>("button"); if (b) choose(b.dataset.id!); });
  pick.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); closePicker(); go(s.at); }
    else if (e.key === "Enter") { e.preventDefault(); const b = grid.querySelector("button"); if (b) choose(b.dataset.id!); }
  });
  q.addEventListener("blur", () => setTimeout(() => {
    if (cur !== s || s.picker !== pick || !document.hasFocus() || pick.contains(document.activeElement)) return;
    closePicker();
    if (document.activeElement !== s.input) closeTree();
  }, 0));
  document.body.append(pick);
  s.picker = pick;
  const box = rowRect(o, rowOf()), a = workspace.toClient(o.page, o.x + box.icon, o.y + box.y + box.h);
  pick.style.left = `${Math.max(8, Math.min(innerWidth - pick.offsetWidth - 8, a.x))}px`;
  pick.style.top = `${Math.max(8, Math.min(innerHeight - pick.offsetHeight - 8, a.y + 2))}px`;
  q.focus({ preventScroll: true });
}

/* ---------- Dessin ---------- */

function draw(): void {
  const s = cur, o = object();
  if (!s) return;
  if (!o) { drop(); return; }
  const row = rowOf();
  if (row < 0) return; // l'opération en cours va replacer la saisie
  const k = workspace.scale, box = rowRect(o, row), ink = treeInk(o);
  s.layer.style.left = `${o.x * k}px`;
  s.layer.style.top = `${o.y * k}px`;
  s.mark.style.cssText = `left:0;top:${box.y * k}px;width:${o.w * k}px;height:${box.h * k}px`;
  s.input.style.cssText = `left:${box.x * k}px;top:${box.y * k}px;width:${Math.max(box.w, 20) * k}px;height:${box.h * k}px;font-size:${box.text * k}px;caret-color:${ink};--ink:${ink}`;
  placeBar();
}

/** Fait défiler la page si la ligne sort de la vue. */
function reveal(): void {
  const o = object(), row = o ? rowOf() : -1;
  if (!o || row < 0) return;
  const box = rowRect(o, row), v = ws.getBoundingClientRect(), a = workspace.toClient(o.page, 0, o.y + box.y).y, b = a + box.h * workspace.scale, m = 24;
  const dy = b > v.top + ws.clientHeight - m ? b - v.top - ws.clientHeight + m : a < v.top + m ? a - v.top - m : 0;
  if (dy) ws.scrollBy(0, dy);
}

function placeBar(): void {
  const s = cur, o = object();
  if (!s || !o) return;
  const nodes = nodesOf(), folder = !!nodes[s.at]?.folder, kids = ops.hasKids(nodes, s.at), state = `${folder}|${kids}`;
  if (s.bar.dataset.state !== state) {
    s.bar.dataset.state = state;
    const b = (act: string, label: string, title: string, off = false) => `<button type="button" data-act="${act}" title="${title}"${off ? " disabled" : ""}>${label}</button>`;
    s.bar.innerHTML = b("file", "+ Fichier", "Nouvelle ligne (Entrée)") + b("folder", "+ Dossier", "Ou un nom suivi de /") + "<span></span>"
      + b("out", "←", "Sortir du dossier (Maj+Tab)") + b("in", "→", "Ranger dans le dossier du dessus (Tab)") + "<span></span>"
      + b("kind", folder ? "En fichier" : "En dossier", kids ? "Ce dossier n'est pas vide" : "Changer la nature de la ligne", kids)
      + b("paste", "Coller", "Coller une arborescence : texte en retrait, sortie de « tree », liste de chemins (Ctrl+V)") + b("del", "Supprimer", "La ligne et son contenu (Ctrl+Suppr)");
  }
  const v = ws.getBoundingClientRect(), a = workspace.toClient(o.page, o.x, o.y), z = a.y + o.h * workspace.scale, w = s.bar.offsetWidth, h = s.bar.offsetHeight, above = a.y - h - 10;
  s.bar.style.left = `${Math.max(v.left + 8, Math.min(v.left + ws.clientWidth - w - 8, a.x))}px`;
  s.bar.style.top = `${above >= v.top + 6 ? above : Math.min(z + 10, v.top + ws.clientHeight - h - 6)}px`;
}

/** Branchements (appelé une fois au démarrage). */
export function install(): void {
  // Zoom, défilement, recalcul du document : la saisie suit le dessin.
  const inner = sel.draw.bind(sel);
  sel.draw = () => { inner(); if (cur) draw(); };
  ws.addEventListener("scroll", () => placeBar(), { passive: true });
  addEventListener("resize", () => placeBar());
}
