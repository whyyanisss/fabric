/**
 * Liste de tâches, ouverte par Ctrl+Espace depuis le lanceur et tous les outils. Chargée sur chaque page par
 * scripts/build.mjs, après look.js. Les tâches sont gardées dans `data/.taches.json` (le point le cache des listes
 * du lanceur). Le fichier est relu avant chaque changement : plusieurs fenêtres peuvent s'en servir.
 * Le lanceur l'ouvre aussi à la souris, par l'événement « fabric:tasks ».
 * Onglet « Maintenant » : le bloc en cours, ses documents et ses tâches (now-view.ts).
 * Onglet « Semaine » : une semaine datée ou la semaine type, en blocs sur une grille jours × heures (week-view.ts).
 */

import { stem } from "./find.ts";
import { platform } from "./platform/index.ts";
import { appRoot } from "./root.ts";
import { glide, retitle, settle } from "./motion.ts";
import * as tasks from "./tasks-list.ts";
import * as store from "./tasks-store.ts";
import type { Removed, Task } from "./tasks-list.ts";
import * as nowView from "./now-view.ts";
import * as weekView from "./week-view.ts";

const CSS = `
.fx-tasks{--t-bg:#fcfcfb;--t-fg:#17171a;--t-mut:#73737a;--t-dim:#8f8f96;--t-line:#e7e7e4;--t-line2:#d9d9d5;--t-hover:#f0f0ee;--t-sel:#b4472f;--t-title:"Inter","Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;
  width:min(620px,calc(100vw - 32px));max-width:none;height:100vh;max-height:none;margin:0 auto;padding:max(12px,calc((100vh - 600px)/2)) 0 10px;border:0;background:none;
  color:var(--t-mut);font:13px/1.45 var(--mono,Consolas,monospace);overflow:hidden}
:root[data-theme=dark] .fx-tasks{--t-bg:#131315;--t-fg:#e8e8e6;--t-mut:#8b8b92;--t-dim:#77777e;--t-line:#27272b;--t-line2:#4a4a51;--t-hover:#222225;--t-sel:#d97c66}
.fx-tasks[open]{display:flex;flex-direction:column;align-items:center;gap:12px}
.fx-tasks:focus-visible{outline:none}
/* Le papier du lanceur, posé sur l'outil. */
.fx-tasks::backdrop{background:linear-gradient(#efefed 1px,transparent 1px) 0 0/13px 13px,linear-gradient(90deg,#efefed 1px,transparent 1px) 0 0/13px 13px,#fcfcfb}
:root[data-theme=dark] .fx-tasks::backdrop{background:linear-gradient(#141416 1px,transparent 1px) 0 0/13px 13px,linear-gradient(90deg,#141416 1px,transparent 1px) 0 0/13px 13px,#0a0a0b}
.fx-tasks input,.fx-tasks button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;box-shadow:none}
.fx-tasks .t-tabs{flex:none;display:flex;align-items:center;height:34px;padding:0 8px;background:var(--t-bg);border:1px solid var(--t-line);border-radius:12px;box-shadow:0 8px 24px rgba(20,20,30,.08)}
.fx-tasks .t-tabs button{padding:3px 8px;border-radius:9px;cursor:pointer}
.fx-tasks .t-tabs button:hover{color:var(--t-fg);background:none}
.fx-tasks .t-tabs button[aria-selected="true"]{color:var(--t-sel);font-weight:600}
.fx-tasks .t-tabs span{display:contents}
.fx-tasks .t-tabs .t-home{margin-right:4px;color:var(--t-fg);font-weight:600}
.fx-tasks .t-tabs .t-home::before{content:"❯";margin-right:1ch;color:var(--t-sel)}
.fx-tasks .t-tabs .t-home:hover{color:var(--t-sel)}
.fx-tasks .t-tabs .t-back{display:flex;margin-right:8px;color:var(--t-fg)}
.fx-tasks .t-tabs .t-back::before{content:"←";margin-right:1ch;color:var(--t-sel)}
.fx-tasks .t-tabs .t-back:hover{color:var(--t-sel)}
.fx-tasks .t-back b{font-weight:600;max-width:24ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fx-tasks h2{flex:none;margin:0;font:500 clamp(26px,5.4vh,44px)/1.15 var(--t-title);letter-spacing:-.03em;color:var(--t-fg);text-align:center;font-variant-numeric:tabular-nums}
.fx-tasks .t-box{width:100%;min-height:0;display:flex;flex-direction:column;background:var(--t-bg);border:1px solid var(--t-line);border-radius:18px;box-shadow:0 14px 40px rgba(20,20,30,.1);overflow:hidden}
.fx-tasks .t-new{flex:none;width:100%;height:50px;box-sizing:border-box;padding:0 20px;font:400 16px var(--t-title);color:var(--t-fg);caret-color:var(--t-sel);outline:none}
.fx-tasks .t-new::placeholder{color:var(--t-dim)}
.fx-tasks .t-due{flex:none;margin:0;padding:0 20px 10px;font-size:11px}
.fx-tasks .t-due b{color:var(--t-sel);font-weight:600}
.fx-tasks ul{list-style:none;margin:0;padding:8px 6px;border-top:1px solid var(--t-line);overflow:auto;min-height:0}
.fx-tasks ul:empty{display:none}
.fx-tasks li{display:flex;align-items:flex-start;gap:1ch;padding:2px 12px;border-radius:9px;line-height:22px;color:var(--t-fg);cursor:default}
.fx-tasks li::before{content:"·";flex:none;width:1ch;color:var(--t-dim)}
.fx-tasks li:hover,.fx-tasks li[aria-selected="true"]{background:var(--t-hover)}
.fx-tasks li[aria-selected="true"]::before{content:"❯";color:var(--t-sel);font-weight:600}
.fx-tasks li[aria-selected="true"] span{color:var(--t-sel);font-weight:600}
.fx-tasks li input[type=checkbox]{appearance:none;flex:none;width:12px;height:12px;margin:5px .5ch 0 0;border:1px solid var(--t-line2);border-radius:3px;cursor:pointer}
.fx-tasks li input[type=checkbox]:hover{border-color:var(--t-sel)}
.fx-tasks li input[type=checkbox]:checked{background:var(--t-mut);border-color:var(--t-mut)}
.fx-tasks li span,.fx-tasks li input[type=text]{flex:1;min-width:0;word-break:break-word}
.fx-tasks li input[type=text]{outline:none;box-shadow:0 1px 0 var(--t-sel)}
.fx-tasks li em{flex:none;font-style:normal;font-size:11px;color:var(--t-mut)}
.fx-tasks li em.soon{color:var(--t-sel)}
.fx-tasks li em.late{color:var(--t-sel);font-weight:600}
.fx-tasks li.done em{visibility:hidden}
.fx-tasks li.done span{color:var(--t-mut);font-weight:400;text-decoration:line-through}
.fx-tasks li.done .t-tag{opacity:.55}
.fx-tasks li button{color:var(--t-mut);cursor:pointer;visibility:hidden}
.fx-tasks li button:hover{color:var(--t-sel);background:none}
.fx-tasks li:hover button,.fx-tasks li[aria-selected="true"] button{visibility:visible}
.fx-tasks .t-error{flex:none;margin:0;padding:0 20px 14px;color:var(--t-sel)}
.fx-tasks footer{flex:none;max-width:100%;padding:4px 10px;border-radius:8px;font-size:11px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fx-tasks footer button{margin-left:1ch;padding:0 6px;border-radius:6px;cursor:pointer}
.fx-tasks footer button:hover{color:var(--t-sel);background:none}
.fx-tasks li input:focus-visible{outline:none}
.fx-tasks button:focus-visible{outline:2px solid var(--t-sel);outline-offset:1px}
/* Le curseur est sur une tâche : il ne clignote pas aussi dans le champ vide. */
.fx-tasks .t-box:has(li[aria-selected="true"]) .t-new:placeholder-shown{caret-color:transparent}
${weekView.WEEK_CSS}${nowView.NOW_CSS}`;

let dialog: HTMLDialogElement | null = null;
let field: HTMLInputElement;
let listing: HTMLUListElement;
let message: HTMLParagraphElement;
/** Échéance comprise pendant la frappe. */
let dueHint: HTMLParagraphElement;
/** Grand titre : ce qu'il reste à faire, ou la semaine affichée. */
let title: HTMLHeadingElement;
let weekTitle = "";
let hints: HTMLSpanElement;
let clear: HTMLButtonElement;
let tabs: HTMLButtonElement[] = [];
/** « fabric », en tête de la barre : retour au lanceur. */
let home: HTMLButtonElement;
/** Retour où on en était : le document ou le dossier qui est dessous. */
let back: HTMLButtonElement;
/** Onglet affiché, gardé d'une ouverture à l'autre. */
type View = "now" | "list" | "week";
let view: View = (["now", "week"] as const).find(v => v === localStorage.getItem("fx.tasks.view")) ?? "list";

let list: Task[] = [];
let selected: string | null = null;
let editing: string | null = null;
/** Suppressions de la séance, la dernière reprise en premier par Ctrl+Z. */
const trash: Removed[][] = [];
/** Lecture et écritures à la file : deux changements rapprochés ne s'écrasent pas. */
let queue: Promise<void> = Promise.resolve();

/** Relit le fichier, applique `change` (s'il y en a un), enregistre et réaffiche. Faux si c'est impossible. */
function update(change?: (current: Task[]) => Task[]): Promise<boolean> {
  const done = queue.then(async () => {
    try {
      list = change ? await store.change(change) : await store.read();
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

let remaining = "";
let nowTitle = "";
function showTitle(): void { retitle(title, view === "week" ? weekTitle : view === "now" ? nowTitle : remaining); }

function render(): void {
  const shown = tasks.ordered(list);
  if (!shown.some(t => t.id === selected)) selected = null;
  // Une saisie en cours n'est pas reconstruite sous les doigts.
  if (editing && shown.some(t => t.id === editing) && listing.querySelector("input[type=text]")) return;
  editing = null;
  const was = new Map([...listing.children].map(li => [(li as HTMLElement).dataset.id, li.classList.contains("done")]));
  const hues = weekView.colours();
  listing.replaceChildren(...shown.map(t => row(t, hues)));
  // Cochée ou décochée à l'instant : la case saute (motion.css).
  for (const t of shown) if (was.has(t.id) && was.get(t.id) !== t.done) [...listing.children].find(li => (li as HTMLElement).dataset.id === t.id)!.classList.add("ticked");
  settle(listing);
  message.hidden = true;
  const left = list.filter(t => !t.done).length;
  remaining = left ? `${left} à faire` : "rien à faire";
  clear.hidden = view !== "list" || left === list.length;
  nowView.redraw();
  showTitle();
  listing.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}

function row(t: Task, hues: Map<string, number>): HTMLLIElement {
  const li = el("li", { role: "option", "aria-selected": String(t.id === selected), "data-id": t.id });
  li.classList.toggle("done", t.done);
  const box = el("input", { type: "checkbox", "aria-label": `Terminée : ${t.text}` });
  box.checked = t.done;
  box.onchange = () => { field.focus(); void update(l => tasks.toggle(l, t.id)); };
  const text = el("span", { title: "Double-clic ou F2 : modifier" });
  text.append(...weekView.tagged(t.text, hues));
  text.ondblclick = () => rename(t.id);
  const del = el("button", { type: "button", title: "Supprimer", "aria-label": `Supprimer : ${t.text}` }, "✕");
  del.onclick = () => { field.focus(); drop([t.id]); };
  li.onclick = e => { if (e.target === li || text.contains(e.target as Node)) select(t.id); };
  li.append(box, text);
  if (t.mins) li.append(el("em", {}, tasks.minsLabel(t.mins)));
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
  settle(listing);
}

function move(step: number): void {
  const shown = tasks.ordered(list);
  if (!shown.length) return;
  const at = shown.findIndex(t => t.id === selected);
  select(shown[at < 0 ? (step > 0 ? 0 : shown.length - 1) : Math.max(0, Math.min(shown.length - 1, at + step))]!.id);
}

/** Bouton atteint aux flèches (onglets, barre de la semaine, « effacer les terminées »). */
let place: HTMLElement | null = null;
const onButton = () => !!place && document.activeElement === place;
const usable = (all: Iterable<HTMLElement>) => [...all].filter(b => b.checkVisibility());
const weekBar = () => usable(dialog!.querySelectorAll<HTMLElement>(".w-nav button"));
const chosenRow = () => listing.querySelector<HTMLElement>('[aria-selected="true"]');

/** Où est le curseur : un bouton, sinon la ligne ou le bloc choisi, sinon le champ. */
function cursor(): HTMLElement | null {
  if (onButton()) return place;
  return view === "week" ? weekView.current() : view === "now" ? nowView.current() : chosenRow() ?? field;
}

/** Amène le curseur sur un bouton, dans le champ, ou sur la tâche `id`. */
function reach(to: HTMLElement, id: string | null = null): void {
  const from = cursor()?.getBoundingClientRect();
  if (view === "list") select(id); else if (view === "week") weekView.leave();
  const button = to instanceof HTMLButtonElement;
  place = button ? to : null;
  (button || to === field ? to : field).focus();
  if (from) glide(from, to, !button);
}

/** Flèche depuis un bouton : ← → dans sa barre, ↑ ↓ vers ce qui est au-dessus ou en dessous. */
function fromButton(b: HTMLElement, key: string): void {
  const tab = tabs.find(t => t.dataset.v === view)!, bar = usable([back, home, ...tabs]), inTabs = bar.includes(b);
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const row: HTMLElement[] = inTabs ? bar : b === clear ? [clear] : weekBar(), to = row[row.indexOf(b) + (key === "ArrowRight" ? 1 : -1)];
    if (to) reach(to);
  } else if (view === "list") {
    const last = listing.lastElementChild as HTMLElement | null;
    if (inTabs && key === "ArrowDown") reach(field);
    else if (b === clear && key === "ArrowUp") { if (last) reach(last, last.dataset.id!); else reach(field); }
  } else if (view === "now") { if (key === "ArrowDown") { place = null; dialog!.focus(); const to = nowView.current(); if (to) glide(b.getBoundingClientRect(), to, true); } }
  else if (inTabs) { if (key === "ArrowDown") reach(weekBar()[0]!); }
  else if (key === "ArrowUp") reach(tab);
  else {
    const from = b.getBoundingClientRect(), to = weekView.enter();
    place = null;
    dialog!.focus();
    if (to) glide(from, to, true);
  }
}

/** ↑ ↓ dans la liste : la barre du haut, le champ, les tâches, puis « effacer les terminées ». */
function walk(step: 1 | -1): void {
  const rows = [...listing.children] as HTMLElement[], at = rows.findIndex(li => li.dataset.id === selected), to = rows[at + step];
  if (at < 0 && step < 0) reach(tabs[0]!);
  else if (at < 0) { if (to) reach(to, to.dataset.id!); else if (!clear.hidden) reach(clear); }
  else if (to) move(step);
  else if (step < 0) reach(field);
  else if (!clear.hidden) reach(clear);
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
  field = el("input", { class: "t-new", type: "text", placeholder: "Nouvelle tâche pour vendredi", title: "Échéance dans le texte : pour vendredi, avant le 12/01, @demain", "aria-label": "Nouvelle tâche", autocomplete: "off", autofocus: "" });
  listing = el("ul", { role: "listbox", "aria-label": "Tâches" });
  message = el("p", { class: "t-error", role: "alert", hidden: "" });
  dueHint = el("p", { class: "t-due", role: "status", hidden: "" });
  field.addEventListener("input", showDue);
  const foot = el("footer");
  title = el("h2", { "aria-live": "polite" });
  hints = el("span");
  clear = el("button", { type: "button" }, "effacer les terminées");
  clear.onclick = () => { field.focus(); drop(list.filter(t => t.done).map(t => t.id)); };
  foot.append(hints, clear);
  for (const e of [field, dueHint, listing, message]) e.classList.add("t-list");
  const bar = el("div", { class: "t-tabs" }), views = el("span", { role: "tablist" });
  back = el("button", { type: "button", class: "t-back", title: "Revenir (Échap)" });
  back.onclick = () => box.close();
  home = el("button", { type: "button", class: "t-home", title: "Retour au lanceur" }, "fabric");
  home.onclick = goHome;
  tabs = (["now", "list", "week"] as const).map(v => {
    const b = el("button", { type: "button", role: "tab", "data-v": v }, { now: "maintenant", list: "tâches", week: "semaine" }[v]);
    b.onclick = () => setView(v);
    return b;
  });
  views.append(...tabs);
  bar.append(back, home, views);
  const plan = weekView.build({ todo: () => list.filter(t => !t.done), all: () => list, focus: () => { if (!onButton()) box.focus(); }, title: text => { weekTitle = text; showTitle(); } });
  const card = el("div", { class: "t-box" });
  const present = nowView.build({ tasks: () => list, toggle: id => void update(l => tasks.toggle(l, id)), title: text => { nowTitle = text; showTitle(); }, tagged: text => weekView.tagged(text, weekView.colours()), close: () => box.close(), plan: weekView.planned });
  card.append(field, dueHint, listing, message, present, plan);
  box.tabIndex = -1;
  box.append(bar, title, card, foot);
  // La souris et le presse-papiers restent dans le panneau : l'outil en dessous ne doit pas y réagir.
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel", "copy", "cut", "paste", "input", "dragover", "drop"])
    box.addEventListener(type, e => e.stopPropagation());
  // Clic sur le papier, à côté de la carte : on referme.
  box.addEventListener("pointerdown", e => { if (e.target === box || e.target === title) box.close(); });
  document.body.append(box);
  return box;
}

/** Ce qu'on retrouve en fermant : le document ouvert, l'outil, ou le dossier affiché par le lanceur. */
function under(): string {
  const file = new URLSearchParams(location.search).get("file");
  if (file) return stem(file);
  return location.pathname.includes("/tools/") ? document.title : document.querySelector("#head button:last-of-type")?.textContent?.replace("❯", "").trim() || "fabric";
}

/** Au lanceur, à sa racine. Depuis un outil, window.ts demande d'abord s'il faut enregistrer. */
function goHome(): void {
  dialog!.close();
  if (location.pathname.includes("/tools/")) dispatchEvent(new CustomEvent("fabric:go", { detail: { url: appRoot().href } }));
  else document.querySelector<HTMLButtonElement>("#head button")?.click();
}

/** Ce qui sera retenu comme échéance, avant de valider. */
function showDue(): void {
  const { text, due, mins } = tasks.parseTask(field.value, new Date());
  dueHint.hidden = !due && !mins;
  if (!due && mins) dueHint.replaceChildren(`${text} · `, el("b", {}, tasks.minsLabel(mins)));
  if (due) dueHint.replaceChildren(`${text} · ${mins ? `${tasks.minsLabel(mins)} · ` : ""}`, el("b", {}, new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${due}T00:00:00Z`))));
}

function setView(v: View): void {
  view = v;
  localStorage.setItem("fx.tasks.view", v);
  dialog?.classList.toggle("week", v === "week");
  dialog?.classList.toggle("now", v === "now");
  hints.textContent = v === "now" ? "· esc revenir · ↑↓ · ↵ ouvrir ou cocher" : v === "week"
    ? "· esc revenir · ←→ semaine · ↑↓ choisir · ⇧ flèches déplacer · alt ↑↓ étirer · F2 nom · ^C ^V · suppr · ^Z"
    : "· esc revenir · ↑↓ · ↵ cocher · F2 modifier · suppr · ^Z";
  clear.hidden = v !== "list" || !list.some(t => t.done);
  showTitle();
  for (const t of tabs) t.setAttribute("aria-selected", String(t.dataset.v === v));
  if (v === "week") void weekView.show();
  else if (v === "now") void nowView.show();
  else if (!field.disabled) render(); // les teintes suivent le planning
  // Onglet choisi aux flèches : le curseur y reste, ↓ entre dans la vue.
  if (!onButton()) (v === "list" ? field : dialog)?.focus();
}

function toggleDialog(): void {
  if (dialog?.open) { dialog.close(); return; }
  // Un outil peut avoir reconstruit la page entière : le panneau est alors recréé.
  if (!dialog?.isConnected) dialog = build();
  selected = null;
  editing = null;
  place = null;
  const name = under();
  back.replaceChildren(el("b", {}, name));
  back.setAttribute("aria-label", `Revenir à ${name}`);
  // Déjà à la racine du lanceur : « ← fabric » suffit.
  home.hidden = !location.pathname.includes("/tools/") && name === "fabric";
  field.value = "";
  dueHint.hidden = true;
  field.disabled = false;
  dialog.showModal();
  setView(view);
  // Le planning d'abord : il donne leur teinte aux tags.
  void weekView.show().then(() => update()).then(() => { if (view === "week") void weekView.show(); else if (view === "now") void nowView.show(); else if (!onButton()) field.focus(); });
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
  if (mod && e.key === "Tab") { e.preventDefault(); const all: View[] = ["now", "list", "week"]; setView(all[(all.indexOf(view) + (e.shiftKey ? 2 : 1)) % 3]!); return; }
  const plain = !mod && !e.altKey && !e.shiftKey, arrow = plain && e.key.startsWith("Arrow");
  // Aussi quand le bouton a été atteint par Tab.
  if (target instanceof HTMLButtonElement && !target.closest("li") && target.matches(":focus-visible")) place = target;
  if (onButton()) {
    if (arrow) { e.preventDefault(); fromButton(place!, e.key); return; }
    if (e.key === "Enter" || e.key === " ") return; // le bouton s'active seul
    // On écrit : la frappe va dans le champ.
    if (view === "list" && plain && e.key.length === 1) { place = null; field.focus(); return; }
  }
  if (view === "now") {
    if (arrow && e.key === "ArrowUp" && nowView.atTop()) { e.preventDefault(); reach(tabs[0]!); return; }
    if (nowView.key(e)) return;
    if (e.key === "Escape") { e.preventDefault(); dialog!.close(); }
    // On écrit : une nouvelle tâche.
    else if (plain && e.key.length === 1) { setView("list"); field.focus(); }
    else if (mod && ["s", "o", "p"].includes(e.key.toLowerCase())) e.preventDefault();
    return;
  }
  if (view === "week") {
    if (arrow && e.key === "ArrowUp" && !target.matches("input") && weekView.atTop()) { e.preventDefault(); reach(weekBar()[0]!); return; }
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
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); walk(e.key === "ArrowDown" ? 1 : -1); }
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
