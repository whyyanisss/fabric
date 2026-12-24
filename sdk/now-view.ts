/**
 * Vue « maintenant » du panneau des tâches : le bloc en cours et ce qu'il en reste, le dossier et les tâches de sa
 * matière, la suite de la journée, le prochain examen.
 */
import * as courses from "./courses.ts";
import * as store from "./courses-store.ts";
import { scan, stem, type Found } from "./find.ts";
import { settle } from "./motion.ts";
import { platform } from "./platform/index.ts";
import { listTools, toolForFile, toolUrl, type ToolManifest } from "./registry.ts";
import { appRoot } from "./root.ts";
import { leads } from "./lead.ts";
import { filesOf, homeOf, momentOf, subjectOf, type Moment } from "./subject.ts";
import { dayKey, daysLeft, dueLabel, minsLabel, type Task } from "./tasks-list.ts";
import { fold } from "./text.ts";
import * as week from "./week-plan.ts";

export const NOW_CSS = `
.fx-tasks .t-now{display:none;flex:1;min-height:0;flex-direction:column}
.fx-tasks.now .t-now{display:flex}
.fx-tasks.now .t-list{display:none}
.fx-tasks .n-bar{flex:none;height:3px;margin:0;background:var(--t-line);overflow:hidden}
.fx-tasks .n-bar i{display:block;height:100%;background:var(--t-sel);transform-origin:0 0;transition:scale .6s var(--out,ease)}
.fx-tasks .n-bar[hidden]{display:none}
.fx-tasks .t-now ul{padding-top:6px}
.fx-tasks .t-now li{cursor:pointer}
.fx-tasks .t-now li.head{min-height:0;padding:12px 12px 2px;font-size:11px;color:var(--t-dim);cursor:default}
.fx-tasks .t-now li>span:not(.k){flex:1;min-width:0}
.fx-tasks .t-now li.still{cursor:default}
.fx-tasks .t-now li .k{flex:none;width:6ch;color:var(--t-mut);font-variant-numeric:tabular-nums}
`;

/** Tout ce qu'il faut pour savoir où on en est ; aussi lu par le lanceur et par Ctrl+K. */
export interface Situation extends Moment { subject: string; kind: string; room: string; known: Set<string>; subjects: string[]; files: Found[]; all: Found[]; exams: ReturnType<typeof courses.exams>; today: (week.Block & { room?: string; off?: boolean })[] }

const isCourse = (b: week.Block) => b.id.startsWith("cours ");

/** Matières déjà connues : tags des tâches et des blocs, dossiers et documents de SPEC. */
export const knownFrom = (tasks: Task[], plan: week.Plan, all: Found[]): Set<string> => new Set([
  ...courses.tagsOf([...tasks, ...plan.type, ...Object.values(plan.weeks).flat()]),
  ...all.filter(f => f.rel.startsWith("spec/") && !f.outside).map(f => fold(stem(f.rel)))]);

export async function situation(tasks: Task[], plan: week.Plan, now = new Date(), cached?: courses.Courses): Promise<Situation> {
  const root = await platform.files.dataDir();
  const [all, c] = await Promise.all([scan(platform.fs, root).catch((): Found[] => []), cached ?? store.read().catch(courses.none)]);
  const known = knownFrom(tasks, plan, all), key = week.mondayOf(now), own = week.blocksOf(plan, key);
  const blocks = [...own.map(b => ({ ...b, room: courses.roomFor(c, key, b) })), ...courses.weekOf(c, key, known, own)];
  const day = (now.getDay() + 6) % 7, m = momentOf(blocks, isCourse, day, now.getHours() * 60 + now.getMinutes());
  const followed = courses.subjects(c, known).filter(s => s.on && s.coded).map(s => s.name);
  const subjects = followed.length ? followed : [...new Set([...tasks, ...own].map(t => subjectOf(t.text).subject).filter(Boolean))];
  const { subject, kind } = subjectOf((m.at ?? m.next)?.text ?? "", subjects);
  const files = filesOf(all, subject), at = await platform.fs.mtimes(files.map(f => f.path)).catch(() => files.map(() => null));
  const sorted = files.map((f, i) => ({ f, at: at[i] ?? 0 })).sort((a, b) => Number(!!a.f.outside) - Number(!!b.f.outside) || b.at - a.at).map(x => x.f);
  return { ...m, subject, kind, room: (blocks.find(b => b === (m.at ?? m.next)) as { room?: string } | undefined)?.room ?? "", known, subjects, files: sorted, all, exams: courses.exams(c, known, dayKey(now)), today: blocks.filter(b => b.day === day).sort((a, b) => a.start - b.start) };
}

const visit = (url: URL, tool?: ToolManifest) => {
  // Dans un outil, window.ts propose d'abord d'enregistrer ; au lanceur, on y va.
  if (location.pathname.includes("/tools/")) dispatchEvent(new CustomEvent("fabric:go", { detail: { url: url.href, size: tool?.window } }));
  else location.href = url.href;
};

/** Ouvre un document dans son outil ; un fichier qu'aucun outil n'ouvre, dans Windows. */
export async function openDocument(file: string, at?: string): Promise<void> {
  const tool = toolForFile(await listTools(), file);
  if (tool && !tool.preview) visit(toolUrl(tool, { file, at }), tool);
  else await platform.shell.open(file);
}

/** Un dossier de `data/`, dans le lanceur. */
export function openFolder(rel: string): void {
  const url = new URL(appRoot().href);
  url.searchParams.set("folder", rel);
  visit(url);
}

/** « 1 h 20 », « 12 min ». */
export const span = (min: number): string => (min < 60 ? `${min} min` : week.duration(min));

interface Row { key: string; run?: () => void; cells: (Node | string)[]; cls?: string }
export interface NowHost { tasks(): Task[]; toggle(id: string): void; title(text: string): void; tagged(text: string): Node[]; close(): void; plan(): Promise<week.Plan> }

let host: NowHost, root: HTMLElement, bar: HTMLElement, list: HTMLUListElement, rows: Row[] = [], at = 0, now: Situation | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

export function build(h: NowHost): HTMLElement {
  host = h;
  bar = el("div", { class: "n-bar", hidden: "" }, el("i"));
  list = el("ul", { role: "listbox", "aria-label": "Maintenant" });
  root = el("div", { class: "t-now" }, bar, list);
  return root;
}

export async function show(): Promise<void> {
  now = await situation(host.tasks(), await host.plan().catch((): week.Plan => ({ type: [], weeks: {} })));
  render();
}

const minute = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

function head(): void {
  if (!now) return;
  const b = now.at, m = minute();
  bar.hidden = !b;
  if (b) (bar.firstElementChild as HTMLElement).style.scale = `${Math.min(1, (m - b.start) / (b.end - b.start))} 1`;
  host.title(b ? `${b.text || "(sans nom)"} · encore ${span(b.end - m)}` : now.next ? `libre jusqu'à ${week.clock(now.next.start)}` : "rien d'autre aujourd'hui");
}

function render(): void {
  if (!now || !root) return;
  const s = now, subject = s.subject, open = host.tasks().filter(t => !t.done), key = rows[at]?.key;
  const out: (Row | string)[] = [];
  if (subject) {
    out.push(s.at ? [subject, `jusqu'à ${week.clock(s.at.end)}`, s.room].filter(Boolean).join(" · ") : [subject, week.clock(s.next!.start), s.room].filter(Boolean).join(" · "));
    const home = homeOf(s.all, subject), to = s.all.find(f => f.dir && f.rel === home)?.to;
    if (home) out.push({ key: "folder", run: () => { host.close(); openFolder(home); }, cells: [el("span", {}, home.slice(home.lastIndexOf("/") + 1)), el("em", {}, to ? leads(to) : home.split("/").slice(1, -1).join(" / "))] });
  }
  const task = (t: Task): Row => {
    const text = el("span", {}); text.append(...host.tagged(t.text));
    const left = t.due ? daysLeft(t.due, new Date()) : 9;
    return { key: t.id, run: () => host.toggle(t.id), cells: [el("input", { type: "checkbox", tabindex: "-1", "aria-label": `Terminée : ${t.text}` }), text, ...(t.mins ? [el("em", {}, minsLabel(t.mins))] : []), ...(t.due ? [el("em", { class: left < 0 ? "late" : left < 2 ? "soon" : "" }, dueLabel(t.due, new Date()))] : [])] };
  };
  const mine = open.filter(t => subject && fold(subjectOf(t.text, s.subjects).subject) === fold(subject)), urgent = open.filter(t => !mine.includes(t) && t.due && daysLeft(t.due, new Date()) < 2);
  if (mine.length || urgent.length) out.push("à faire", ...mine.map(task), ...urgent.map(task));
  const m = minute(), rest = s.today.filter(b => b.start > m);
  if (rest.length) out.push("ensuite", ...rest.map((b): Row => {
    const text = el("span", {}); text.append(...host.tagged(b.text || "(sans nom)"));
    if (b.off) text.append(" annulé");
    return { key: b.id, cls: b.off ? "still done" : "still", cells: [el("span", { class: "k" }, week.clock(b.start)), text, el("em", {}, b.room || `${span(b.end - b.start)}`)] };
  }));
  const next = s.exams.slice(0, 6).filter(e => daysLeft(e.date, new Date()) <= 45);
  if (next.length) out.push("examens", ...next.map((e): Row => {
    const text = el("span", {}); text.append(...host.tagged(`${e.subject} ${e.kind}`));
    return { key: `ex ${e.subject}`, cls: "still", cells: [el("span", { class: "k" }, `J-${daysLeft(e.date, new Date())}`), text, el("em", {}, [`${week.DAYS[(new Date(`${e.date}T00:00`).getDay() + 6) % 7]!.toLowerCase()} ${+e.date.slice(8)} ${week.clock(e.start)}`, e.room].filter(Boolean).join(" · "))] };
  }));
  rows = out.filter((r): r is Row => typeof r !== "string");
  at = Math.max(0, rows.findIndex(r => r.key === key));
  list.replaceChildren(...out.map(r => (typeof r === "string" ? el("li", { class: "head", role: "presentation" }, r) : rowNode(r))));
  select(at);
  head();
}

function rowNode(r: Row): HTMLElement {
  const li = el("li", { role: "option", ...(r.cls ? { class: r.cls } : {}) }, ...r.cells);
  li.onclick = e => { e.preventDefault(); select(rows.indexOf(r)); r.run?.(); };
  return li;
}

function select(i: number): void {
  at = i;
  [...list.querySelectorAll<HTMLElement>("[role=option]")].forEach((li, n) => { li.setAttribute("aria-selected", String(n === i)); if (n === i) li.scrollIntoView({ block: "nearest" }); });
  settle(list);
}

export const atTop = (): boolean => at <= 0;
export const current = (): HTMLElement | null => list.querySelector<HTMLElement>('[aria-selected="true"]');
export function key(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (rows.length) select(Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))); return true; }
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) rows[at]?.run?.(); return true; }
  return false;
}
/** Tâches changées ailleurs : la liste suit. */
export const redraw = (): void => { if (now) render(); };

let block = "";
setInterval(() => {
  if (!now || !root?.isConnected || !root.offsetParent) return;
  const m = minute(), id = now.today.find(b => b.start <= m && m < b.end)?.id ?? "";
  if (block !== id) { block = id; void show(); } else head();
}, 20_000);
