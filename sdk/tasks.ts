/**
 * Liste de tâches, ouverte par Ctrl+Espace depuis le lanceur et tous les outils. Chargée sur chaque page par
 * scripts/build.mjs, après look.js. Les tâches sont gardées dans `data/.taches.json` (le point le cache des listes
 * du lanceur). Le fichier est relu avant chaque changement : plusieurs fenêtres peuvent s'en servir.
 * Le lanceur l'ouvre aussi à la souris, par l'événement « fabric:tasks ».
 * Onglet « Semaine » : une semaine datée ou la semaine type, en blocs sur une grille jours × heures (week-view.ts).
 */

import { rewrite } from "./locked.ts";
import { platform } from "./platform/index.ts";
import * as path from "./path.ts";
import * as tasks from "./tasks-list.ts";
import type { Removed, Task } from "./tasks-list.ts";
import * as weekView from "./week-view.ts";

const CSS = `
.fx-tasks{--t-bg:#fff;--t-fg:#17171a;--t-mut:#73737a;--t-line:#e7e7e4;--t-hover:#f0f0ee;--t-sel:#b4472f;
  width:min(520px,calc(100vw - 32px));max-height:min(560px,calc(100vh - 96px));margin:12vh auto auto;padding:0;border:0;border-radius:12px;
  background:var(--t-bg);color:var(--t-fg);box-shadow:0 12px 40px rgba(0,0,0,.28);font:13px/1.45 var(--mono,Consolas,monospace);overflow:hidden}
:root[data-theme=dark] .fx-tasks{--t-bg:#161618;--t-fg:#e8e8e6;--t-mut:#8b8b92;--t-line:#27272b;--t-hover:#222225;--t-sel:#d97c66}
.fx-tasks[open]{display:flex;flex-direction:column}
.fx-tasks:focus-visible{outline:none}
.fx-tasks::backdrop{background:rgba(10,10,12,.32)}
.fx-tasks input,.fx-tasks button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0}
.fx-tasks .t-new{width:100%;box-sizing:border-box;padding:14px 16px;border-bottom:1px solid var(--t-line);outline:none}
.fx-tasks ul{list-style:none;margin:0;padding:6px 0;overflow:auto;min-height:0}
.fx-tasks li{display:flex;align-items:flex-start;gap:10px;padding:5px 16px;cursor:default}
.fx-tasks li:hover{background:var(--t-hover)}
.fx-tasks li[aria-selected="true"]{background:var(--t-hover);box-shadow:inset 3px 0 0 var(--t-sel)}
.fx-tasks li input[type=checkbox]{flex:none;width:13px;height:13px;margin-top:3px;accent-color:var(--t-sel);cursor:pointer}
.fx-tasks li span,.fx-tasks li input[type=text]{flex:1;min-width:0;word-break:break-word}
.fx-tasks li input[type=text]{outline:none;box-shadow:0 1px 0 var(--t-sel)}
.fx-tasks li em{flex:none;font-style:normal;font-size:11px;line-height:19px;color:var(--t-mut)}
.fx-tasks li em.soon{color:var(--t-sel)}
.fx-tasks li em.late{color:var(--t-sel);font-weight:600}
.fx-tasks li.done em{visibility:hidden}
.fx-tasks .t-due{margin:0;padding:6px 16px;border-bottom:1px solid var(--t-line);color:var(--t-mut);font-size:11px}
.fx-tasks li.done span{color:var(--t-mut);text-decoration:line-through}
.fx-tasks li button{color:var(--t-mut);cursor:pointer;visibility:hidden}
.fx-tasks li:hover button,.fx-tasks li[aria-selected="true"] button{visibility:visible}
.fx-tasks .t-empty{margin:0;padding:14px 16px;color:var(--t-mut)}
.fx-tasks footer{display:flex;gap:12px;align-items:center;padding:8px 16px;border-top:1px solid var(--t-line);color:var(--t-mut);font-size:11px}
.fx-tasks footer .t-hint{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fx-tasks footer button{cursor:pointer;white-space:nowrap}
.fx-tasks footer button:hover{color:var(--t-sel)}
.fx-tasks .t-tabs{display:flex;gap:2px;align-items:center;padding:8px 12px 0;border-bottom:1px solid var(--t-line)}
.fx-tasks .t-tabs button{padding:5px 10px;border-radius:6px 6px 0 0;color:var(--t-mut);cursor:pointer;box-shadow:inset 0 -2px 0 transparent}
.fx-tasks .t-tabs button[aria-selected="true"]{color:var(--t-fg);box-shadow:inset 0 -2px 0 var(--t-sel)}
.fx-tasks .t-tabs span{flex:1;text-align:right;color:var(--t-mut);font-size:11px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fx-tasks.week .t-tabs span{visibility:visible}
.fx-tasks:not(.week) .t-tabs span{visibility:hidden}
${weekView.WEEK_CSS}`;

let dialog: HTMLDialogElement | null = null;
let field: HTMLInputElement;
let listing: HTMLUListElement;
let message: HTMLParagraphElement;
/** Échéance comprise pendant la frappe. */
let dueHint: HTMLParagraphElement;
let count: HTMLSpanElement;
let clear: HTMLButtonElement;
let tabs: HTMLButtonElement[] = [];
/** Onglet affiché, gardé d'une ouverture à l'autre. */
let view: "list" | "week" = localStorage.getItem("fx.tasks.view") === "week" ? "week" : "list";

let list: Task[] = [];
let selected: string | null = null;
let editing: string | null = null;
/** Suppressions de la séance, la dernière reprise en premier par Ctrl+Z. */
const trash: Removed[][] = [];
/** Lecture et écritures à la file : deux changements rapprochés ne s'écrasent pas. */
let queue: Promise<void> = Promise.resolve();

const file = async () => path.join(await platform.files.dataDir(), ".taches.json");

async function read(): Promise<Task[]> {
  const p = await file();
  return (await platform.fs.exists(p)) ? tasks.parse(await platform.fs.readText(p)) : [];
}

async function write(next: Task[]): Promise<void> {
  await platform.fs.mkdir(await platform.files.dataDir());
  await platform.fs.writeText(await file(), JSON.stringify(next, null, 2));
  void platform.bus.emit("tasks");
}

/** Relit le fichier, applique `change` (s'il y en a un), enregistre et réaffiche. Faux si c'est impossible. */
function update(change?: (current: Task[]) => Task[]): Promise<boolean> {
  const done = queue.then(async () => {
    try {
      list = change ? await rewrite("tasks", read, change, write) : await read();
      field.disabled = false;
      render();
      return true;
    } catch (e) {
      // Fichier illisible ou Fabric arrêté : on le dit, et on n'écrit rien par-dessus.
      message.textContent = `Tâches inaccessibles (data/.taches.json) : ${(e as Error).message ?? e}`;
      message.hidden = false;
      if (!change) { list = []; field.disabled = true; listing.replaceChildren(); }
      return false;
    }
  });
  queue = done.then(() => {});
  return done;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function render(): void {
  const shown = tasks.ordered(list);
  if (!shown.some(t => t.id === selected)) selected = null;
  // Une saisie en cours n'est pas reconstruite sous les doigts.
  if (editing && shown.some(t => t.id === editing) && listing.querySelector("input[type=text]")) return;
  editing = null;
  listing.replaceChildren(...shown.map(row));
  message.textContent = "Rien à faire. Écris une tâche puis Entrée.";
  message.hidden = shown.length > 0;
  const left = list.filter(t => !t.done).length;
  count.textContent = `${left} à faire`;
  clear.hidden = left === list.length;
  listing.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}

function row(t: Task): HTMLLIElement {
  const li = el("li", { role: "option", "aria-selected": String(t.id === selected), "data-id": t.id });
  li.classList.toggle("done", t.done);
  const box = el("input", { type: "checkbox", "aria-label": `Terminée : ${t.text}` });
  box.checked = t.done;
  box.onchange = () => { field.focus(); void update(l => tasks.toggle(l, t.id)); };
  const text = el("span", { title: "Double-clic ou F2 : modifier" }, t.text);
  text.ondblclick = () => rename(t.id);
  const del = el("button", { type: "button", title: "Supprimer", "aria-label": `Supprimer : ${t.text}` }, "✕");
  del.onclick = () => { field.focus(); drop([t.id]); };
  li.onclick = e => { if (e.target === li || e.target === text) select(t.id); };
  li.append(box, text);
  if (t.due) {
    const left = tasks.daysLeft(t.due, new Date());
    li.append(el("em", { class: left < 0 ? "late" : left < 2 ? "soon" : "", title: t.due.split("-").reverse().join("/") }, tasks.dueLabel(t.due, new Date())));
  }
  li.append(del);
  return li;
}

/** Change la ligne choisie sans reconstruire la liste (le double-clic doit retrouver la même ligne). */
function select(id: string | null): void {
  selected = id;
  for (const li of listing.children) {
    const on = (li as HTMLElement).dataset.id === id;
    li.setAttribute("aria-selected", String(on));
    if (on) li.scrollIntoView({ block: "nearest" });
  }
}

function move(step: number): void {
  const shown = tasks.ordered(list);
  if (!shown.length) return;
  const at = shown.findIndex(t => t.id === selected);
  select(shown[at < 0 ? (step > 0 ? 0 : shown.length - 1) : Math.max(0, Math.min(shown.length - 1, at + step))]!.id);
}

function rename(id: string): void {
  const task = list.find(t => t.id === id);
  const text = [...listing.children].find(li => (li as HTMLElement).dataset.id === id)?.querySelector("span");
  if (!task || !text) return;
  select(id);
  editing = id;
  const input = el("input", { type: "text", spellcheck: "false", "aria-label": "Modifier la tâche" });
  input.value = tasks.editable(task);
  const finish = (keep: boolean) => {
    if (editing !== id) return;
    editing = null;
    const value = input.value;
    input.replaceWith(text);
    if (keep) void update(l => tasks.edit(l, id, value));
  };
  input.onblur = () => finish(true);
  input.addEventListener("fx-key", e => { finish((e as CustomEvent<boolean>).detail); field.focus(); });
  text.replaceWith(input);
  input.focus();
  input.select();
}

function drop(ids: string[]): void {
  void update(current => {
    const out = tasks.remove(current, ids);
    if (out.removed.length) trash.push(out.removed);
    return out.list;
  });
}

function build(): HTMLDialogElement {
  const style = el("style");
  style.textContent = CSS;
  document.head.append(style);
  const box = el("dialog", { class: "fx-tasks", "aria-label": "Tâches" });
  field = el("input", { class: "t-new", type: "text", placeholder: "Nouvelle tâche… (pour vendredi, avant le 12/01, @demain)", "aria-label": "Nouvelle tâche", autocomplete: "off", autofocus: "" });
  listing = el("ul", { role: "listbox", "aria-label": "Tâches" });
  message = el("p", { class: "t-empty", role: "status" });
  dueHint = el("p", { class: "t-due", role: "status", hidden: "" });
  field.addEventListener("input", showDue);
  const foot = el("footer");
  count = el("span");
  clear = el("button", { type: "button" }, "effacer les terminées");
  clear.onclick = () => { field.focus(); drop(list.filter(t => t.done).map(t => t.id)); };
  foot.append(count, el("span", { class: "t-hint" }, "↑↓ · ↵ cocher · F2 modifier · suppr · ^Z · esc"), clear);
  for (const e of [field, dueHint, listing, message, foot]) e.classList.add("t-list");
  const bar = el("div", { class: "t-tabs", role: "tablist" });
  tabs = (["list", "week"] as const).map(v => {
    const b = el("button", { type: "button", role: "tab", "data-v": v }, v === "list" ? "Tâches" : "Semaine");
    b.onclick = () => setView(v);
    return b;
  });
  bar.append(...tabs, el("span", {}, "glisser : poser · ←→ semaine · ↑↓ choisir · ⇧ flèches déplacer · alt ↑↓ étirer · F2 nom · ^C ^V · suppr · ^Z"));
  const plan = weekView.build({ todo: () => list.filter(t => !t.done), focus: () => box.focus() });
  box.tabIndex = -1;
  box.append(bar, field, dueHint, listing, message, foot, plan);
  // La souris et le presse-papiers restent dans le panneau : l'outil en dessous ne doit pas y réagir.
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel", "copy", "cut", "paste", "input", "dragover", "drop"])
    box.addEventListener(type, e => e.stopPropagation());
  // Clic à côté du panneau : le fond appartient à l'élément <dialog> lui-même.
  box.addEventListener("pointerdown", e => {
    const r = box.getBoundingClientRect();
    if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close();
  });
  document.body.append(box);
  return box;
}

/** Ce qui sera retenu comme échéance, avant de valider. */
function showDue(): void {
  const { text, due } = tasks.parseDue(field.value, new Date());
  dueHint.hidden = !due;
  if (due) dueHint.textContent = `« ${text} » · échéance : ${new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${due}T00:00:00Z`))}`;
}

function setView(v: "list" | "week"): void {
  view = v;
  localStorage.setItem("fx.tasks.view", v);
  dialog?.classList.toggle("week", v === "week");
  for (const t of tabs) t.setAttribute("aria-selected", String(t.dataset.v === v));
  if (v === "week") { weekView.show(); dialog?.focus(); } else field.focus();
}

function toggleDialog(): void {
  if (dialog?.open) { dialog.close(); return; }
  // Un outil peut avoir reconstruit la page entière : le panneau est alors recréé.
  if (!dialog?.isConnected) dialog = build();
  selected = null;
  editing = null;
  field.value = "";
  dueHint.hidden = true;
  field.disabled = false;
  dialog.showModal();
  setView(view);
  void update().then(() => { if (view === "list") field.focus(); else weekView.show(); });
}

function keys(e: KeyboardEvent): void {
  const open = !!dialog?.open;
  const shortcut = e.code === "Space" && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
  if (!open && !shortcut) return;
  // Chargé avant les outils et en capture : aucune touche ne leur parvient tant que le panneau est ouvert.
  e.stopImmediatePropagation();
  if (shortcut) { e.preventDefault(); if (!e.repeat) toggleDialog(); return; }
  if (e.isComposing) return;
  const target = e.target as HTMLElement;
  const renaming = editing !== null && target.matches("li input[type=text]");
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === "Tab") { e.preventDefault(); setView(view === "list" ? "week" : "list"); return; }
  if (view === "week") {
    if (weekView.key(e)) return;
    if (e.key === "Escape") { e.preventDefault(); dialog!.close(); }
    else if (mod && ["s", "o", "p"].includes(e.key.toLowerCase())) e.preventDefault();
    return;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    if (renaming) target.dispatchEvent(new CustomEvent("fx-key", { detail: false }));
    else dialog!.close();
    return;
  }
  if (renaming) {
    if (e.key === "Enter") { e.preventDefault(); target.dispatchEvent(new CustomEvent("fx-key", { detail: true })); }
    return;
  }
  // Ces raccourcis du navigateur n'ont rien à faire ici.
  if (mod && ["s", "o", "p"].includes(e.key.toLowerCase())) { e.preventDefault(); return; }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); move(e.key === "ArrowDown" ? 1 : -1); }
  else if (e.key === "F2" && selected) { e.preventDefault(); rename(selected); }
  else if (target !== field) return;
  else if (e.key === "Enter") {
    e.preventDefault();
    const text = field.value, id = selected;
    if (text.trim()) {
      field.value = "";
      dueHint.hidden = true;
      selected = null;
      // Pas enregistrée : le texte revient dans le champ, sauf si on a déjà tapé autre chose.
      void update(l => tasks.add(l, text, crypto.randomUUID())).then(ok => { if (!ok && !field.value) field.value = text; });
    } else if (id) void update(l => tasks.toggle(l, id));
  } else if (e.key === "Delete" && !field.value && selected) {
    e.preventDefault();
    const shown = tasks.ordered(list), at = shown.findIndex(t => t.id === selected), id = selected;
    selected = (shown[at + 1] ?? shown[at - 1])?.id ?? null;
    drop([id]);
  } else if (mod && e.key.toLowerCase() === "z" && !field.value) {
    e.preventDefault();
    const last = trash.pop();
    if (last) void update(l => tasks.restore(l, last));
  }
}

addEventListener("keydown", keys, true);
addEventListener("fabric:tasks", () => { if (!dialog?.open) toggleDialog(); });
addEventListener("keyup", e => { if (dialog?.open) e.stopImmediatePropagation(); }, true);
void platform.bus.listen("tasks", () => { if (dialog?.open) void update(); });
