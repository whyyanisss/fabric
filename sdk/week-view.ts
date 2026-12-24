/**
 * Vue « Semaine » du panneau des tâches : colonnes des jours, lignes des heures, blocs posés à la souris.
 * - glisser dans une colonne vide : nouveau bloc, nommé aussitôt ; un simple clic ne pose rien ;
 * - glisser un bloc : le déplacer (autre jour, autre heure) ; son bord haut ou bas : l'étirer ;
 * - double-clic ou F2 : le renommer ; Suppr : l'ôter ; Ctrl+Z : annuler le dernier changement ;
 * - Ctrl+C / Ctrl+X : copier / couper le bloc choisi ; Ctrl+V : le coller sous la souris (sinon le lendemain, même heure) ;
 * - glisser une tâche de la colonne de gauche sur la grille : un bloc d'une heure à son nom.
 * - au clavier : ↑ ↓ choisissent un bloc, Maj + flèches le déplacent, Alt + ↑ ↓ changent sa fin ;
 * - ← → : semaine précédente, suivante. Une semaine commence vide ; on peut partir de la semaine type, ou copier une
 *   semaine sur la suivante.
 * - les séances de l'emploi du temps du master (courses.ts) sont posées sous les blocs, en lecture seule.
 * Les blocs sont gardés dans `data/.semaine.json`, relu avant chaque changement (plusieurs fenêtres).
 */

import * as courses from "./courses.ts";
import * as store from "./courses-store.ts";
import { scan, type Found } from "./find.ts";
import { rewrite } from "./locked.ts";
import { glide } from "./motion.ts";
import { knownFrom } from "./now-view.ts";
import { minsLabel, type Task } from "./tasks-list.ts";
import { platform } from "./platform/index.ts";
import * as path from "./path.ts";
import { splitTag, tagKey } from "./text.ts";
import * as week from "./week-plan.ts";
import type { Block, Plan, WeekKey } from "./week-plan.ts";

export const WEEK_CSS = `
.fx-tasks.week{width:min(1240px,calc(100vw - 32px));padding-top:12px;gap:8px}
.fx-tasks.week .t-box{flex:1}
.fx-tasks .t-week{display:none;flex:1;min-height:0}
.fx-tasks.week .t-week{display:flex}
.fx-tasks.week .t-list{display:none}
.fx-tasks .w-side{flex:none;width:200px;display:flex;flex-direction:column;padding:12px 8px;border-right:1px solid var(--t-line);overflow:auto}
.fx-tasks .w-side h3{margin:14px 10px 2px;font:inherit;font-size:11px;color:var(--t-dim)}
.fx-tasks .w-side h3:first-child{margin-top:0}
.fx-tasks .w-chip{padding:2px 10px 2px calc(10px + 2ch);text-indent:-2ch;border-radius:9px;color:var(--t-fg);line-height:20px;cursor:grab;word-break:break-word}
.fx-tasks .w-chip::before{content:"· ";color:var(--t-dim)}
.fx-tasks .w-chip small{text-indent:0}
.fx-tasks .w-chip:hover{background:var(--t-hover)}
.fx-tasks .w-chip.placed{color:var(--t-mut)}
.fx-tasks .w-chip small{display:block;font-size:11px}
.fx-tasks .w-tot{display:flex;gap:6px;padding:1px 10px;font-size:12px;color:var(--t-fg)}
.fx-tasks .w-tot span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fx-tasks .w-tot span:last-child{color:var(--t-mut);white-space:nowrap}
.fx-tasks .w-main{flex:1;min-width:0;display:flex;flex-direction:column}
.fx-tasks .w-nav{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:6px 12px 6px 8px;border-bottom:1px solid var(--t-line);font-size:12px;white-space:nowrap}
.fx-tasks .w-nav button{padding:3px 8px;border-radius:9px;color:var(--t-mut);cursor:pointer}
.fx-tasks .w-nav button:hover{background:var(--t-hover);color:var(--t-fg)}
.fx-tasks .w-nav button[aria-pressed="true"]{color:var(--t-sel)}
.fx-tasks .w-nav .w-state{flex:1;padding:0 8px;color:var(--t-mut);font-size:11px;overflow:hidden;text-overflow:ellipsis}
.fx-tasks .w-nav [hidden]{display:none}
.fx-tasks .w-head{position:sticky;top:0;z-index:2;background:var(--t-bg);display:grid;grid-template-columns:44px repeat(7,1fr);border-bottom:1px solid var(--t-line);font-size:12px;color:var(--t-mut)}
.fx-tasks .w-head div{padding:6px 8px}
.fx-tasks .w-head .today{color:var(--t-sel);font-weight:700}
.fx-tasks .w-body{flex:1;min-height:0;overflow:auto;position:relative}
.fx-tasks .w-grid{display:grid;grid-template-columns:44px repeat(7,1fr);position:relative;padding-top:8px}
.fx-tasks .w-hours div{height:var(--w-h);box-sizing:border-box;padding:0 6px;text-align:right;font-size:11px;color:var(--t-mut);transform:translateY(-.6em)}
.fx-tasks .w-col{position:relative;border-left:1px solid var(--t-line);cursor:crosshair;
  background:repeating-linear-gradient(to bottom,var(--t-line) 0 1px,transparent 1px calc(var(--w-h) / 2),color-mix(in srgb,var(--t-line) 45%,transparent) calc(var(--w-h) / 2) calc(var(--w-h) / 2 + 1px),transparent calc(var(--w-h) / 2 + 1px) var(--w-h))}
.fx-tasks .w-col.today{background-color:color-mix(in srgb,var(--t-sel) 5%,transparent)}
.fx-tasks .w-col.drop{background-color:var(--t-hover)}
.fx-tasks .w-b{position:absolute;box-sizing:border-box;padding:1px 6px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;border-radius:3px;
  font-size:12px;line-height:1.25;overflow:hidden;cursor:grab;user-select:none}
/* Aplat franc, le nom à la teinte du tag : blocs du planning et tags des tâches. En oklch, toutes les teintes ont la même clarté. */
.fx-tasks{--w-fill:.86 .085;--w-ink:.31 .08}
:root[data-theme=dark] .fx-tasks{--w-fill:.42 .095;--w-ink:.95 .035}
.fx-tasks .w-b,.fx-tasks .t-tag{color:oklch(var(--w-ink) var(--w-hue));background:oklch(var(--w-fill) var(--w-hue))}
.fx-tasks .t-tag{display:inline-block;padding:0 6px;border-radius:3px;font-size:11px;font-weight:600;line-height:18px;text-indent:0}
.fx-tasks .w-b.sel{box-shadow:0 0 0 2px var(--t-sel)}
:root .fx-tasks .w-col .w-b.ghost{pointer-events:none;z-index:3;border:2px dashed var(--t-sel);background:color-mix(in srgb,var(--t-sel) 22%,var(--t-bg));color:var(--t-fg);font-size:11px}
.fx-tasks .w-b .w-name{max-width:100%;word-break:break-word}
.fx-tasks .w-b b{font-weight:600}
.fx-tasks .w-b .w-end,.fx-tasks .w-b .w-top{position:absolute;left:0;right:0;bottom:0;height:6px;cursor:ns-resize}
.fx-tasks .w-b .w-top{top:0;bottom:auto}
.fx-tasks .w-b input{width:100%;text-align:center;font-weight:600;outline:none;box-shadow:0 1px 0 var(--t-sel)}
/* Séance de l'emploi du temps : elle se lit, le trait plein à gauche dit qu'elle ne bouge pas. */
.fx-tasks .w-b.course{cursor:default;border-left:4px solid oklch(var(--w-ink) var(--w-hue));border-radius:0 3px 3px 0}
.fx-tasks .w-b.exam{color:oklch(var(--w-fill) var(--w-hue));background:oklch(var(--w-ink) var(--w-hue))}
.fx-tasks .w-b.course .w-name{width:100%;word-break:normal;overflow:hidden;text-overflow:ellipsis}
.fx-tasks .w-b.tight{padding:1px 2px;font-size:10.5px}
.fx-tasks .w-b.tight b{display:block}
.fx-tasks .w-b.off{opacity:.55}
.fx-tasks .w-b.off b{text-decoration:line-through}
.fx-tasks .w-b small{max-width:100%;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fx-tasks .w-b a{color:inherit}
.fx-tasks .w-side h3 button{float:right;color:var(--t-mut);cursor:pointer}
.fx-tasks .w-side h3 button:hover{color:var(--t-fg)}
.fx-tasks .w-sub{display:flex;align-items:baseline;gap:6px;width:100%;padding:2px 10px;border-radius:9px;text-align:left;color:var(--t-mut);cursor:pointer}
.fx-tasks .w-sub::before{content:"+";width:1ch;color:var(--t-dim)}
.fx-tasks .w-sub[aria-pressed=true]{color:var(--t-fg)}
.fx-tasks .w-sub[aria-pressed=true]::before{content:"✓";color:var(--t-sel)}
.fx-tasks .w-sub:hover{background:var(--t-hover)}
.fx-tasks .w-set{display:flex;flex-wrap:wrap;gap:3px;padding:1px 10px 6px calc(10px + 2ch)}
.fx-tasks .w-set button{padding:0 6px;border-radius:3px;font-size:11px;line-height:18px;color:var(--t-dim);text-decoration:line-through;cursor:pointer}
.fx-tasks .w-set button[aria-pressed=true]{color:var(--t-fg);background:var(--t-hover);text-decoration:none}
.fx-tasks .w-side select{margin:2px 10px;max-width:calc(100% - 20px);font:inherit;font-size:12px;color:var(--t-mut);background:none;border:0}
.fx-tasks .w-side option{color:var(--t-fg);background:var(--t-bg)}
.fx-tasks .w-now{position:absolute;left:0;right:0;height:0;border-top:2px solid var(--t-sel);pointer-events:none}
.fx-tasks .w-side .w-empty{margin:0;padding:2px 10px}
.fx-tasks .w-empty{color:var(--t-mut);font-size:12px}
`;

/** Heures affichées : de 6h à minuit. */
const HOURS = (week.DAY_END - week.DAY_START) / 60;
/** Hauteur d'une heure à l'écran (px) : réglée pour que toute la journée tienne dans le panneau. */
let HOUR = 28;
let PX_MIN = HOUR / 60;

export interface WeekHost {
  /** Tâches à faire, proposées à gauche pour être glissées sur la grille. */
  todo(): Task[];
  /** Toutes les tâches : leurs tags ont une teinte, comme ceux des blocs. */
  all(): Task[];
  /** Rend le clavier au panneau (après une saisie). */
  focus(): void;
  /** La semaine affichée, écrite dans le grand titre du panneau. */
  title(text: string): void;
}

let root: HTMLElement;
let side: HTMLElement;
let body: HTMLElement;
let head: HTMLElement;
let grid: HTMLElement;
let cols: HTMLElement[] = [];
let host: WeekHost;

let nav: { state: HTMLElement; now: HTMLButtonElement; type: HTMLButtonElement; course: HTMLButtonElement; copy: HTMLButtonElement; fill: HTMLButtonElement; empty: HTMLButtonElement };

let plan: Plan = { type: [], weeks: {} };
/** L'emploi du temps du master, posé sous les blocs. */
let timetable: courses.Courses = courses.none();
let lessons: courses.CourseBlock[] = [];
/** Fichiers de `data/` : leurs noms disent quelles matières on suit, avant tout choix. */
let found: Found[] = [];
/** Le choix des matières et des groupes remplace la colonne de gauche. */
let picking = false;
let trouble = "";
const known = () => knownFrom(host.all(), plan, found);
const lessonsOf = (key: WeekKey) => (key === null ? [] : courses.weekOf(timetable, key, known(), week.blocksOf(plan, key)));
/** Semaine affichée. « now » suit le calendrier, même si la fenêtre reste ouverte plusieurs jours. */
let at: "now" | "type" | (string & {}) = "now";
const thisWeek = (): string => week.mondayOf(new Date());
const shownWeek = (): WeekKey => (at === "type" ? null : at === "now" ? thisWeek() : at);
/** Blocs de la semaine affichée. */
let blocks: Block[] = [];
let selected: string | null = null;
let editing: string | null = null;
/** Changements de la séance, le dernier annulé en premier par Ctrl+Z (`undefined` : semaine jamais planifiée). */
const history: { key: WeekKey; before: Block[] | undefined; after: Block[] | undefined }[] = [];
/** Bloc copié (Ctrl+C / Ctrl+X). */
let clip: Block | null = null;
/** Case sous la souris, où Ctrl+V colle. */
let hover: { day: number; min: number } | null = null;
let queue: Promise<void> = Promise.resolve();
let hues = new Map<string, number>();

const file = async () => path.join(await platform.files.dataDir(), ".semaine.json");

async function read(): Promise<Plan> {
  const p = await file();
  return (await platform.fs.exists(p)) ? week.parse(await platform.fs.readText(p)) : { type: [], weeks: {} };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Change les blocs de la semaine affichée au moment de l'appel. */
function update(change: (current: Block[]) => Block[]): Promise<void> {
  const key = shownWeek();
  return replace(key, p => change(week.blocksOf(p, key)));
}

/** Remplace les blocs de la semaine `key`, et le garde pour Ctrl+Z. */
function replace(key: WeekKey, make: (p: Plan) => Block[]): Promise<void> {
  return sync(p => {
    const before = week.own(p, key), after = make(p);
    if (same(week.blocksOf(p, key), after)) return p;
    history.push({ key, before, after });
    return week.setBlocks(p, key, after);
  });
}

/** Annule le dernier changement et montre sa semaine ; sans effet si une autre fenêtre l'a modifiée depuis. */
function undo(): boolean {
  const last = history.pop();
  if (!last) return false;
  at = last.key === null ? "type" : last.key === thisWeek() ? "now" : last.key;
  void sync(p => (same(week.own(p, last.key), last.after) ? week.setBlocks(p, last.key, last.before) : p));
  return true;
}

async function write(next: Plan): Promise<void> {
  await platform.fs.mkdir(await platform.files.dataDir());
  await platform.fs.writeText(await file(), JSON.stringify(next, null, 2));
  void platform.bus.emit("week");
}

/** Relit le fichier, applique `change`, enregistre et réaffiche. */
function sync(change?: (current: Plan) => Plan): Promise<void> {
  queue = queue.then(async () => {
    try {
      plan = change ? await rewrite("week", read, change, write) : await read();
      render();
    } catch (e) {
      side.querySelector(".w-err")?.remove();
      const p = el("p", { class: "w-empty w-err" }, `Semaine inaccessible (data/.semaine.json) : ${(e as Error).message ?? e}`);
      side.prepend(p);
    }
  });
  return queue;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const today = () => (new Date().getDay() + 6) % 7;

export function build(h: WeekHost): HTMLElement {
  host = h;
  root = el("div", { class: "t-week" });
  side = el("aside", { class: "w-side" });
  const main = el("div", { class: "w-main" });
  head = el("div", { class: "w-head" });
  body = el("div", { class: "w-body" });
  grid = el("div", { class: "w-grid" });
  const hours = el("div", { class: "w-hours" });
  for (let hr = 0; hr < HOURS; hr++) hours.append(el("div", {}, `${week.DAY_START / 60 + hr}h`));
  cols = week.DAYS.map((_, i) => {
    const c = el("div", { class: "w-col", "data-day": String(i) });
    c.addEventListener("pointerdown", e => { if (e.target === c && e.button === 0) create(e, i); });
    c.addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("text/x-fx-task")) { e.preventDefault(); c.classList.add("drop"); } });
    c.addEventListener("dragleave", () => c.classList.remove("drop"));
    c.addEventListener("drop", e => {
      c.classList.remove("drop");
      const text = e.dataTransfer?.getData("text/x-fx-task");
      if (!text) return;
      e.preventDefault();
      const at = minuteAt(e.clientY) - 30, mins = host.todo().find(t => t.text === text)?.mins ?? 60;
      const id = crypto.randomUUID();
      selected = id;
      void update(l => week.add(l, { id, day: i, start: at, end: at + mins, text }));
    });
    return c;
  });
  grid.append(hours, ...cols);
  grid.addEventListener("pointermove", e => { hover = cols.some(c => c.contains(e.target as Node)) ? { day: dayAt(e.clientX), min: minuteAt(e.clientY) } : null; });
  grid.addEventListener("pointerleave", () => { hover = null; });
  body.append(head, grid); // dans la zone qui défile : les jours restent au-dessus de leurs colonnes
  main.append(buildNav(), body);
  root.append(side, main);
  return root;
}

function buildNav(): HTMLElement {
  const bar = el("div", { class: "w-nav" });
  const button = (text: string, title: string, run: () => void) => {
    const b = el("button", { type: "button", title }, text);
    b.onclick = () => { run(); host.focus(); };
    return b;
  };
  nav = {
    state: el("span", { class: "w-state", "aria-live": "polite" }),
    now: button("aujourd’hui", "Revenir à la semaine en cours", () => go("now")),
    course: button("mes cours", "Matières et groupes de l'emploi du temps du master", () => { picking = !picking; render(); }),
    type: button("semaine type", "Le modèle à reprendre dans une semaine vide", () => go(at === "type" ? "now" : "type")),
    copy: button("copier sur la suivante", "Remplace la semaine suivante par celle-ci (Ctrl+Z annule)", copyToNext),
    fill: button("partir de la semaine type", "Copie les blocs de la semaine type dans cette semaine (Ctrl+Z annule)", () => { void replace(shownWeek(), p => p.type); }),
    empty: button("vider", "Ôte tous les blocs de cette semaine (Ctrl+Z annule)", () => { void replace(shownWeek(), () => []); })
  };
  const prev = button("‹", "Semaine précédente (←)", () => step(-1)), next = button("›", "Semaine suivante (→)", () => step(1));
  prev.setAttribute("aria-label", "Semaine précédente");
  next.setAttribute("aria-label", "Semaine suivante");
  bar.append(prev, next, nav.now, nav.state, nav.fill, nav.empty, nav.copy, nav.course, nav.type);
  return bar;
}

function go(to: string): void {
  at = to === thisWeek() ? "now" : to;
  selected = null;
  hover = null;
  render();
}

/** Semaine précédente ou suivante ; depuis la semaine type, on retrouve d'abord la semaine en cours. */
function step(n: number): void {
  const key = shownWeek();
  go(key === null ? "now" : week.shiftWeek(key, n));
}

function copyToNext(): void {
  const key = shownWeek();
  if (key === null) return;
  const next = week.shiftWeek(key, 1);
  void replace(next, p => week.blocksOf(p, key)).then(() => go(next));
}

/** Minute de la journée sous une ordonnée de l'écran. */
const minuteAt = (clientY: number) => week.DAY_START + (clientY - cols[0]!.getBoundingClientRect().top) / PX_MIN;
/** Ordonnée d'une minute de la journée dans sa colonne. */
const yOf = (min: number) => (min - week.DAY_START) * PX_MIN;
/** Jour sous une abscisse de l'écran (le plus proche). */
function dayAt(clientX: number): number {
  let best = 0, dist = Infinity;
  cols.forEach((c, i) => { const r = c.getBoundingClientRect(), d = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0; if (d < dist) { dist = d; best = i; } });
  return best;
}

export const show = async (): Promise<void> => { await loadCourses(); await sync(); void follow(); };
export const planned = async (): Promise<Plan> => { await sync(); return plan; };

async function loadCourses(): Promise<void> {
  try {
    timetable = await store.read();
    if (!found.length) found = await scan(platform.fs, await platform.files.dataDir());
  } catch (e) { trouble = String((e as Error).message ?? e); }
}
/** Relit l'emploi du temps s'il date ; ce qui est à l'écran reste en attendant. */
async function follow(force = false): Promise<void> {
  if (!force && !store.stale(timetable)) return;
  try { timetable = await store.refresh(); trouble = ""; }
  catch (e) { trouble = String((e as Error).message ?? e); }
  render();
}
const choose = (make: (c: courses.Courses) => courses.Courses): Promise<void> => store.change(make).then(c => { timetable = c; render(); }, e => { trouble = String((e as Error).message ?? e); render(); });

/** Les tâches qui n'ont pas de bloc, posées d'un coup dans les trous avant leur échéance. */
function placeAll(): void {
  const now = new Date(), ahead = Object.entries(plan.weeks).filter(([k]) => k >= thisWeek()).flatMap(([, l]) => l);
  const left = host.todo().filter(t => !week.placeOf(ahead, t.text));
  const { add, short } = week.fill(plan, left, lessonsOf, now, () => crypto.randomUUID());
  void (async () => {
    for (const [k, l] of add) await replace(k, p => [...week.blocksOf(p, k), ...l]);
    const first = [...add.keys()].sort()[0];
    if (first) go(first);
    if (short.length) nav.state.textContent = `pas assez de place : ${short.join(", ")}`;
  })();
}

/** Teinte de chaque tag : les blocs d'abord, pour qu'elle reste la même d'une semaine à l'autre. */
export const colours = (): Map<string, number> =>
  week.palette([...[plan.type, ...Object.keys(plan.weeks).sort().map(k => plan.weeks[k]!)].flat(), ...host.all().filter(t => splitTag(t.text).tag),
    ...courses.subjects(timetable, known()).filter(s => s.on).map(s => ({ text: s.name }))]);

/** Un texte, son tag à part s'il en a un. */
export function tagged(text: string, hues: Map<string, number>): Node[] {
  const { tag, rest } = splitTag(text);
  if (!tag) return [document.createTextNode(rest)];
  const chip = el("b", { class: "t-tag" }, tag);
  chip.style.setProperty("--w-hue", String(hues.get(tagKey(text)) ?? 220));
  return rest ? [chip, document.createTextNode(` ${rest}`)] : [chip];
}

/** Hauteur d'une heure pour que 6h–minuit tienne dans la place laissée au panneau (14 px au moins). */
function fit(): void {
  const room = body.clientHeight - head.offsetHeight - 10;
  if (room <= 0) return; // vue cachée : on garde la dernière mesure
  HOUR = Math.max(14, Math.floor(room / HOURS));
  PX_MIN = HOUR / 60;
  body.style.setProperty("--w-h", `${HOUR}px`);
  for (const c of cols) c.style.height = `${HOURS * HOUR}px`;
}

addEventListener("resize", () => { if (root?.isConnected && root.offsetParent) render(); });

function render(): void {
  if (!root) return;
  if (editing && root.querySelector(".w-b input")) return; // une saisie en cours n'est pas reconstruite sous les doigts
  editing = null;
  const key = shownWeek(), current = key === thisWeek();
  blocks = week.blocksOf(plan, key);
  renderHead(key, current);
  fit();
  if (!blocks.some(b => b.id === selected)) selected = null;
  lessons = lessonsOf(key);
  const lanes = week.lanes([...blocks, ...lessons]);
  hues = colours();
  const ghost = root.querySelector(".w-b.ghost"); // un bloc en train d'être tiré reste visible si la grille se redessine
  for (const c of cols) c.replaceChildren();
  for (const b of [...blocks, ...lessons]) {
    const ln = lanes.get(b.id) ?? { col: 0, cols: 1 }, node = "exam" in b ? lessonNode(b as courses.CourseBlock) : blockNode(b);
    if (ln.cols > 2) node.classList.add("tight");
    Object.assign(node.style, { top: `${yOf(b.start)}px`, height: `${Math.max(12, (b.end - b.start) * PX_MIN - 1)}px`, left: `calc(${(ln.col / ln.cols) * 100}% + 2px)`, width: `calc(${100 / ln.cols}% - 4px)` });
    cols[b.day]?.append(node);
  }
  if (ghost) cols[Number((ghost as HTMLElement).dataset.day)]?.append(ghost);
  placeNow();
  renderSide();
}

/** Jour du dernier affichage : à minuit, tout est redessiné. */
let drawn = "";
/** Trait de l'heure qu'il est, dans la colonne du jour. */
function placeNow(): void {
  root.querySelector(".w-now")?.remove();
  const now = new Date(), min = now.getHours() * 60 + now.getMinutes();
  drawn = now.toDateString();
  if (shownWeek() !== thisWeek() || min < week.DAY_START) return;
  const line = el("div", { class: "w-now" });
  line.style.top = `${yOf(min)}px`;
  cols[today()]!.append(line);
}
function tick(): void {
  if (!root?.isConnected || !root.offsetParent) return;
  if (drawn === new Date().toDateString()) placeNow(); else render();
}
setInterval(tick, 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });

/** Barre de la semaine et dates des jours. */
function renderHead(key: WeekKey, current: boolean): void {
  host.title(key === null ? "semaine type" : week.weekLabel(key));
  renderState();
  nav.now.hidden = current;
  nav.fill.hidden = key === null || blocks.length > 0 || !plan.type.length;
  nav.empty.hidden = nav.copy.hidden = key === null || !blocks.length;
  nav.type.setAttribute("aria-pressed", String(key === null));
  nav.course.setAttribute("aria-pressed", String(picking));
  head.replaceChildren(el("div"), ...week.DAYS.map((d, i) =>
    el("div", current && i === today() ? { class: "today" } : {}, key === null ? d : `${d} ${week.dateOf(key, i).getUTCDate()}`)));
  cols.forEach((c, i) => c.classList.toggle("today", current && i === today()));
}

/** Le bloc choisi et ses heures. */
function renderState(): void {
  const b = blocks.find(x => x.id === selected);
  const key = shownWeek(), room = b && key ? courses.roomFor(timetable, key, b) : "";
  nav.state.textContent = b ? `${b.text || "(sans nom)"} : ${week.when(b)}${room && ` · ${room}`}` : key ? courses.weekName(timetable, key) : "";
}

/** Une séance du master : sa matière, sa salle. */
function lessonNode(b: courses.CourseBlock): HTMLElement {
  const n = el("div", { class: `w-b course${b.exam ? " exam" : ""}${b.off ? " off" : ""}`, title: [b.text, `${week.clock(b.start)} à ${week.clock(b.end)}`, b.off ? "annulé" : b.room].filter(Boolean).join(" · ") });
  n.style.setProperty("--w-hue", String(hues.get(tagKey(b.text)) ?? 220));
  const { tag, rest } = splitTag(b.text), name = el("div", { class: "w-name" });
  name.append(el("b", {}, tag || rest), tag && rest && ` ${rest}`);
  n.append(name);
  if (b.off) n.append(el("small", {}, "annulé"));
  else if (b.room) n.append(b.link ? el("a", { href: b.link, target: "_blank", rel: "noreferrer" }, b.room) : el("small", {}, b.room));
  return n;
}

function blockNode(b: Block): HTMLElement {
  const n = el("div", { class: `w-b${b.id === selected ? " sel" : ""}`, "data-id": b.id, title: `${b.text || "(sans nom)"} — ${week.clock(b.start)} à ${week.clock(b.end)}` });
  n.style.setProperty("--w-hue", String(hues.get(tagKey(b.text)) ?? 220));
  const { tag, rest } = splitTag(b.text), name = el("div", { class: "w-name" });
  name.append(el("b", {}, tag || rest || "(sans nom)"), tag && rest && ` ${rest}`);
  n.append(el("span", { class: "w-top" }), name, el("span", { class: "w-end" }));
  n.addEventListener("pointerdown", e => { if (e.button === 0 && !(e.target as HTMLElement).matches("input")) grab(e, b, edgeOf(e.target as HTMLElement)); });
  n.addEventListener("dblclick", () => rename(b.id));
  return n;
}

/** Le choix des cours : une matière, puis ses groupes. */
function renderPicker(): void {
  const list = courses.subjects(timetable, known()), names = () => list.filter(s => s.on).map(s => s.name);
  const press = (text: string, on: boolean, cls: string, run: () => void) => { const b = el("button", { type: "button", "aria-pressed": String(on), ...(cls && { class: cls }) }, text); b.onclick = run; return b; };
  const top = el("h3", {}, "mes cours"), again = el("button", { type: "button", title: timetable.read ? `Lu le ${new Date(timetable.read).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}` : "Jamais lu" }, "relire");
  again.onclick = () => { again.textContent = "…"; void follow(true); };
  top.append(again);
  // Les matières du semestre passé ne sont plus à choisir.
  const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10), ahead = new Set(timetable.sessions.filter(s => s.date >= since && s.end).map(s => courses.describe(s).subject));
  const scroll = side.scrollTop, others = courses.CALENDARS.filter(c => !timetable.calendars.includes(c));
  const add = el("select", { "aria-label": "Ajouter un agenda" });
  add.append(new Option("ajouter…", ""), ...others.map(c => new Option(courses.calendarName(c), c)));
  add.onchange = () => { const c = add.value; if (c) void choose(t => ({ ...t, calendars: [...t.calendars, c] })).then(() => follow(true)); };
  side.replaceChildren(top, ...(trouble ? [el("p", { class: "w-empty w-err" }, trouble)] : []),
    ...timetable.calendars.flatMap((cal, i) => [
      ...(i ? [el("h3", {}, courses.calendarName(cal))] : []),
      ...list.filter(s => s.cal === cal && ahead.has(s.name)).flatMap(s => [
        press(s.name, s.on, "w-sub", () => void choose(t => ({ ...t, subjects: s.on ? names().filter(n => n !== s.name) : [...names(), s.name] }))),
        ...(s.on && s.series.length > 1 ? [(() => { const d = el("div", { class: "w-set" }); d.append(...s.series.map(x => press(x.kind, x.on, "", () => void choose(t => ({ ...t, off: x.on ? [...t.off, x.key] : t.off.filter(o => o !== x.key) }))))); return d; })()] : [])])]),
    el("h3", {}, "autres agendas"),
    ...timetable.calendars.slice(1).map(c => press(courses.calendarName(c), true, "w-sub", () => void choose(t => ({ ...t, calendars: t.calendars.filter(x => x !== c) })))), add);
  side.scrollTop = scroll;
}

function renderSide(): void {
  if (picking) { renderPicker(); return; }
  const todo = host.todo(), tot = week.totals(blocks);
  const chip = (t: Task) => {
    const b = week.placeOf(blocks, t.text), c = el("div", { class: b ? "w-chip placed" : "w-chip", draggable: "true", title: "Glisser sur la grille" });
    c.append(...tagged(t.text, hues));
    if (!b && t.mins) c.append(el("small", {}, minsLabel(t.mins)));
    if (b) c.append(el("small", {}, week.when(b)));
    c.addEventListener("dragstart", e => { e.dataTransfer?.setData("text/x-fx-task", t.text); e.dataTransfer!.effectAllowed = "copy"; });
    return c;
  };
  const of = (on: boolean) => todo.filter(t => !!week.placeOf(blocks, t.text) === on).map(chip), left = of(false), done = of(true);
  const place = el("button", { type: "button", title: "Les pose dans les trous, avant leur échéance (Ctrl+Z annule)" }, "placer");
  place.onclick = () => { placeAll(); host.focus(); };
  const title = el("h3", {}, "tâches à placer");
  if (left.length && shownWeek() !== null) title.append(place);
  side.replaceChildren(
    title,
    ...(left.length ? left : [el("p", { class: "w-empty" }, todo.length ? "toutes placées" : "aucune")]),
    ...(done.length ? [el("h3", {}, "déjà placées"), ...done] : []),
    ...(tot.length ? [el("h3", {}, "heures"), ...tot.map(t => { const r = el("div", { class: "w-tot" }); r.append(el("span", {}, t.text), el("span", {}, week.duration(t.minutes))); return r; })] : [])
  );
}

function select(id: string | null): void {
  selected = id;
  for (const n of root.querySelectorAll<HTMLElement>(".w-b")) n.classList.toggle("sel", n.dataset.id === id);
  renderState();
}

/** Place du curseur : rien au-dessus de lui dans la grille. */
export const atTop = (): boolean => selected === null || selected === week.neighbour(blocks, null, 1);
export const current = (): HTMLElement | null => root.querySelector<HTMLElement>(".w-b.sel");
/** Le curseur quitte la grille : plus de bloc choisi, Suppr n'ôte rien. */
export const leave = (): void => select(null);
/** On entre dans la grille : le bloc déjà choisi, sinon le premier. */
export function enter(): HTMLElement | null {
  select(selected ?? week.neighbour(blocks, null, 1));
  return current();
}

/** Les écouteurs sont posés en capture : le panneau arrête la propagation des événements de souris. */

/** Glisser dans une colonne vide : un bloc de la taille tirée, puis son nom. Un simple clic ne fait que désélectionner. */
function create(e: PointerEvent, day: number): void {
  e.preventDefault();
  const col = cols[day]!, from = minuteAt(e.clientY), ghost = el("div", { class: "w-b ghost", "data-day": String(day) });
  ghost.style.setProperty("--w-hue", "220");
  let moved = false;
  const place = (y: number) => {
    const s = week.span(from, minuteAt(y));
    Object.assign(ghost.style, { top: `${yOf(s.start)}px`, height: `${(s.end - s.start) * PX_MIN - 1}px`, left: "2px", width: "calc(100% - 4px)" });
    ghost.textContent = `${week.clock(s.start)} – ${week.clock(s.end)}`;
  };
  const mv = (m: PointerEvent) => {
    if (!moved && Math.abs(m.clientY - e.clientY) <= 4) return;
    if (!moved) { moved = true; col.append(ghost); }
    place(m.clientY);
  };
  const up = (u: PointerEvent) => {
    removeEventListener("pointermove", mv, true);
    removeEventListener("pointerup", up, true);
    ghost.remove();
    if (!moved) { select(null); return; }
    const s = week.span(from, minuteAt(u.clientY)), id = crypto.randomUUID();
    selected = id;
    void update(l => week.add(l, { id, day, start: s.start, end: s.end, text: "" })).then(() => rename(id, true));
  };
  addEventListener("pointermove", mv, true);
  addEventListener("pointerup", up, true);
}

/** Bord d'un bloc sous la souris : haut, bas, ou aucun (le bloc entier). */
const edgeOf = (t: HTMLElement): "top" | "end" | null => (t.classList.contains("w-top") ? "top" : t.classList.contains("w-end") ? "end" : null);

/** Déplacer un bloc, ou l'étirer par son bord haut ou bas. Sans mouvement : il est seulement choisi. */
function grab(e: PointerEvent, b: Block, edge: "top" | "end" | null): void {
  e.preventDefault();
  e.stopPropagation();
  select(b.id);
  host.focus();
  const node = e.currentTarget as HTMLElement, offset = minuteAt(e.clientY) - b.start;
  let moved = false, day = b.day, start = b.start, stop = b.end;
  const mv = (m: PointerEvent) => {
    if (!moved && Math.abs(m.clientY - e.clientY) + Math.abs(m.clientX - e.clientX) < 4) return;
    moved = true;
    node.style.cursor = edge ? "ns-resize" : "grabbing";
    if (edge === "end") {
      stop = Math.max(b.start + week.STEP, Math.min(week.DAY_END, week.snap(minuteAt(m.clientY))));
      node.style.height = `${(stop - b.start) * PX_MIN - 1}px`;
      return;
    }
    if (edge === "top") {
      start = Math.min(b.end - week.STEP, Math.max(week.DAY_START, week.snap(minuteAt(m.clientY))));
      Object.assign(node.style, { top: `${yOf(start)}px`, height: `${(b.end - start) * PX_MIN - 1}px` });
      return;
    }
    const len = b.end - b.start;
    start = Math.max(week.DAY_START, Math.min(week.DAY_END - len, week.snap(minuteAt(m.clientY) - offset)));
    day = dayAt(m.clientX);
    if (node.parentElement !== cols[day]) { cols[day]!.append(node); Object.assign(node.style, { left: "2px", width: "calc(100% - 4px)" }); }
    node.style.top = `${yOf(start)}px`;
  };
  const up = () => {
    removeEventListener("pointermove", mv, true);
    removeEventListener("pointerup", up, true);
    if (!moved) return;
    void update(l => (edge === "end" ? week.resize(l, b.id, stop) : edge === "top" ? week.resizeStart(l, b.id, start) : week.move(l, b.id, day, start)));
  };
  addEventListener("pointermove", mv, true);
  addEventListener("pointerup", up, true);
}

/** Nom d'un bloc, écrit dans le bloc. `fresh` : bloc qui vient d'être posé, ôté si on renonce. */
function rename(id: string, fresh = false): void {
  const b = blocks.find(x => x.id === id), node = root.querySelector<HTMLElement>(`.w-b[data-id="${id}"]`);
  if (!b || !node) return;
  select(id);
  editing = id;
  const input = el("input", { type: "text", spellcheck: "true", "aria-label": "Nom du bloc", placeholder: "Nom du bloc" });
  input.value = b.text;
  const title = node.querySelector(".w-name")!;
  const finish = (keep: boolean) => {
    if (editing !== id) return;
    editing = null;
    const text = input.value.trim();
    input.replaceWith(title); // plus de saisie dans la page : l'affichage suivant peut tout reconstruire
    if (!keep && fresh) void update(l => week.remove(l, id));
    else if (keep && text !== b.text) void update(l => week.edit(l, id, text));
    else render();
    host.focus();
  };
  input.addEventListener("blur", () => { if (input.isConnected) finish(true); });
  input.addEventListener("fx-key", ev => finish((ev as CustomEvent<boolean>).detail));
  title.replaceWith(input);
  input.focus();
  input.select();
}

/** Touches de la vue : renvoie vrai si elle s'en est servie. */
export function key(e: KeyboardEvent): boolean {
  const target = e.target as HTMLElement;
  if (editing && target.matches(".w-b input")) {
    if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); target.dispatchEvent(new CustomEvent("fx-key", { detail: e.key === "Enter" })); return true; }
    return e.key !== "Escape";
  }
  if (target.matches("input") && (target as HTMLInputElement).value) return false;
  const mod = e.ctrlKey || e.metaKey;
  if ((e.key === "Delete" || e.key === "Backspace") && selected) {
    e.preventDefault();
    const id = selected;
    selected = null;
    void update(l => week.remove(l, id));
    return true;
  }
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !mod && !e.altKey && !e.shiftKey) { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); return true; }
  const vertical = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, horizontal = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
  if (vertical && !mod && !e.altKey && !e.shiftKey) {
    e.preventDefault();
    const from = current()?.getBoundingClientRect();
    select(week.neighbour(blocks, selected, vertical));
    const to = current();
    if (from && to) glide(from, to, true);
    return true;
  }
  if ((vertical || horizontal) && !mod && e.shiftKey !== e.altKey) {
    e.preventDefault(); // Alt + ← : le navigateur quitterait la page
    const id = selected;
    if (id && e.shiftKey) void update(l => week.nudge(l, id, horizontal, vertical * week.STEP));
    else if (id && vertical) void update(l => week.stretch(l, id, vertical * week.STEP));
    return true;
  }
  if (e.key === "F2" && selected) { e.preventDefault(); rename(selected); return true; }
  const k = e.key.toLowerCase();
  if (mod && (k === "c" || k === "x") && selected) {
    const b = blocks.find(x => x.id === selected);
    if (!b) return false;
    e.preventDefault();
    clip = { ...b };
    if (k === "x") {
      selected = null;
      void update(l => week.remove(l, b.id));
    }
    return true;
  }
  if (mod && k === "v" && clip) {
    e.preventDefault();
    const c = clip, id = crypto.randomUUID(), len = c.end - c.start;
    const day = hover ? hover.day : Math.min(6, c.day + 1);
    const start = hover ? week.snap(hover.min - len / 2) : c.start;
    selected = id;
    void update(l => week.move(week.add(l, { ...c, id }), id, day, start));
    return true;
  }
  if (mod && e.key.toLowerCase() === "z") {
    if (!undo()) return false;
    e.preventDefault();
    return true;
  }
  return false;
}

void platform.bus.listen("courses", () => { if (root?.isConnected) void loadCourses().then(render); });
void platform.bus.listen("week", () => { if (root?.isConnected) void sync(); });
