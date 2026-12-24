import {
  listTools, openTool, byLastUse, toolForFile, recentFiles, removeRecent, setPin, isPinned, bus, openDialog, files, platform, shell, ui, path, fs, win, inNewWindow,
  type ToolManifest
} from "../sdk/index.ts";
import { alias, complete, fold, matches, parseCommand } from "./commands.ts";
import { byName, Contents, onlyNamed, scan as scanData, stem, trail, type Found } from "../sdk/find.ts";
import { parse as parseTasks } from "../sdk/tasks-list.ts";
import { situation, type Situation } from "../sdk/now-view.ts";
import { distinct, isPdf, load as loadPdf, missing, search as searchPdf } from "../sdk/pdf-index.ts";
import { quick } from "../sdk/quick.ts";
import { leads } from "../sdk/lead.ts";
import { filesOf, homeOf } from "../sdk/subject.ts";
import { page as subjectPage } from "../sdk/subject-view.ts";
import { toggle, type Task } from "../sdk/tasks-list.ts";
import * as taskStore from "../sdk/tasks-store.ts";
import { todayLine } from "../sdk/today.ts";
import { cascade, settle, shake } from "../sdk/motion.ts";
import { openVersions } from "../sdk/versions-view.ts";
import { clock, parse as parsePlan, type Plan } from "../sdk/week-plan.ts";
import * as folder from "./folder.ts";
import { splitName, TRASH } from "./library.ts";

/**
 * Lanceur de Fabric : les fichiers épinglés et les outils, parcourus aux flèches. Sur le bureau, un outil montre ses
 * fichiers dans la même liste (folder.ts) ; « + nouveau » en crée un (← → : modèle, texte tapé : son nom). Dans le
 * navigateur, l'outil crée directement un document, et les derniers restent listés : rien d'autre n'y mène. Les outils viennent de dist/tools.json.
 */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

interface Item {
  key: string;
  group: string;
  name: string;
  tool?: ToolManifest;
  /** Ligne d'un dossier affiché (retour, nouveau document, nouveau dossier, élément), ou celle des tâches à l'accueil. */
  row?: "up" | "new" | "mkdir" | "pointer" | "entry" | "tasks" | "trash" | "flush" | "more";
  entry?: folder.Entry;
  /** Résultat de recherche hors de la liste affichée ; `rel` est relatif à `data/`. */
  hit?: Found;
  /** Fichier récent, épinglé, ou trouvé par son contenu (`line` : la ligne trouvée). */
  file?: string;
  line?: string;
  /** Page d'un PDF où le texte a été trouvé. */
  page?: number;
  where?: string;
  at?: number;
  /** Ligne simple : ce qu'elle fait (Entrée ou →). */
  act?: () => unknown;
  opt?: string;
  urgent?: boolean;
}

/** Fichiers récents montrés à l'accueil, dans le navigateur seulement. */
const RECENTS = 3;

let tools: ToolManifest[] = [];
let shown: Item[] = [];
let index = 0;
/** Modèle choisi (← →) par outil. */
const chosen = new Map<string, number>();

const desktop = platform.kind !== "web";
/** Élément en cours de renommage (son nom est saisi dans la ligne). */
let editing: string | null = null;
const input = () => $<HTMLInputElement>("#cmd");
const inFolder = () => folder.at !== null;
/** Matière dont la page est affichée, à la place de l'accueil. */
const SUBJECT = "fabric.subject";
let subject: string | null = null;
let subjectRows: Item[] = [];
/** Ceux qu'on lance ; un lecteur (cours) s'ouvre par ses fichiers. */
const ready = () => tools.filter(t => !t.preview && !t.viewer);
const say = (text: string) => { $("#log").textContent = text; $("#screen").scrollTop = 0; };

function animate(kind: "busy" | "wave", ms = 900): void {
  // Les carpes accélèrent (sdk/look.ts).
  const m = document.documentElement;
  m.classList.add(kind);
  setTimeout(() => m.classList.remove(kind), ms);
}

/* ---------- Actions ---------- */

async function openFile(file: string, page?: number): Promise<void> {
  const tool = toolForFile(tools, file);
  if (!tool || tool.preview) { say(`Aucun outil installé n'ouvre « ${path.basename(file)} ».`); return; }
  if (!(await fs.exists(file))) {
    const r = await ui.choose({
      title: "Fichier introuvable",
      message: `${path.basename(file)}\n\nIl a peut-être été déplacé ou supprimé.`,
      buttons: [{ id: "forget", label: "Retirer de la liste" }, { id: "ok", label: "OK", primary: true }]
    });
    if (r === "forget") { removeRecent(file); render(); }
    return;
  }
  animate("busy");
  try { await openTool(tool, { file, ...(page ? { at: `p:${page}`, q: contentQuery() } : {}) }); }
  catch (e) { say(`Impossible d'ouvrir ${tool.name} : ${(e as Error).message}`); }
}

async function create(tool: ToolManifest, name = ""): Promise<void> {
  animate("busy");
  const template = tool.templates?.[chosen.get(tool.id) ?? 0]?.id;
  try { await openTool(tool, { action: "new", template, name }); }
  catch (e) { say(`Impossible d'ouvrir ${tool.name} : ${(e as Error).message}`); }
}

async function pickAndOpen(): Promise<void> {
  const filters = tools.filter(t => !t.preview).flatMap(t => t.fileTypes.map(f => ({
    name: `${f.label} (*${f.suffix})`,
    // Le sélecteur de fichiers ne connaît que la dernière extension (`.spec.json` → `json`).
    extensions: [f.suffix.split(".").pop()!]
  })));
  const picked = await openDialog({ multiple: true, filters, defaultPath: await files.dataDir() });
  for (const f of picked ?? []) await openFile(f);
}

async function openFolder(): Promise<void> {
  const dir = await files.dataDir();
  if (platform.kind === "web") { say("Version web : les documents restent dans le navigateur."); return; }
  await fs.mkdir(dir);
  say(dir);
  await shell.open(dir);
}

/** Panneau des tâches et des semaines (sdk/tasks.ts), chargé à part sur chaque page. */
const openTasks = () => dispatchEvent(new CustomEvent("fabric:tasks"));

const help = () => [
  ...ready().map(t => `${`${alias(t)} [nom]`.padEnd(16)}nouveau document (${t.name})`),
  "chercher mots   seulement dans le contenu des documents",
  "ouvrir          choisir un fichier (Ctrl+O)",
  "dossier         ouvrir le dossier des documents",
  "tâche …         ajouter une tâche (« tâche rendre TD vendredi »)",
  "24/7*3          calculer (aussi « 0x3F en binaire »)",
  "taches          tâches et semaines (Ctrl+Espace)",
  "Maj+Entrée      ouvrir dans une nouvelle fenêtre",
  "Ctrl+Entrée     ouvrir dans VS Code (SPEC, fichiers)",
  "clic droit      épingler à l'accueil, versions précédentes, ranger",
  "Ctrl+K          dans un outil : aller à un autre document"
].join("\n");

/** VS Code sur un fichier, ou sur le dossier des documents de l'outil. */
async function openInCode(target: string): Promise<void> {
  animate("busy");
  try { await shell.vscode(target); }
  catch (e) { say(`Impossible d'ouvrir VS Code : ${(e as Error).message ?? e}`); }
}

async function folderOf(id: string): Promise<string> {
  const dir = path.join(await files.dataDir(), id);
  await fs.mkdir(dir);
  return dir;
}

/* ---------- Fichiers d'un outil ---------- */

const folderTool = () => ready().find(t => alias(t) === folder.app());

async function guard(action: () => Promise<unknown>): Promise<void> {
  try { await action(); }
  catch (e) { say(String((e as Error).message ?? e)); await folder.reload(); render(); }
}

/** Redessine en plaçant le curseur sur `target` (chemin ou clé de ligne). */
function renderAt(target?: string): void {
  render();
  const i = shown.findIndex(x => x.key === target);
  if (i >= 0) select(i);
}

async function go(to: string | null): Promise<void> {
  const from = folder.at;
  subject = null;
  sessionStorage.removeItem(SUBJECT);
  found = null;
  editing = null;
  input().value = "";
  say("");
  await folder.enter(to);
  // De retour à l'accueil, la ligne « bin » suit ce qui vient d'être supprimé ou repris.
  if (to === null) await readDay();
  shown = [];
  index = 0;
  const depth = (at: string | null) => at === null ? 0 : at.split("/").length;
  cascade($("#menu"), depth(to) < depth(from) ? -1 : 1);
  render();
  // En remontant, la ligne d'où l'on vient reste choisie ; sinon, le premier élément.
  const back = from && shown.findIndex(i => (to === null ? i.tool && alias(i.tool) === from : i.entry && folder.child(i.entry) === from));
  const first = shown.findIndex(i => i.row === "entry");
  select(typeof back === "number" && back >= 0 ? back : Math.max(0, first >= 0 ? first : shown.findIndex(i => i.row === "new")));
  input().focus();
}

/** Sort de la corbeille ; sans origine connue, dans le dossier de l'outil qui ouvre ce type de fichier. */
async function putBack(e: folder.Entry): Promise<void> {
  const tool = toolForFile(tools, e.name);
  const target = await folder.putBack(e, tool ? alias(tool) : "spec");
  render();
  say(`Remis à sa place : ${path.relative(await files.dataDir(), target)}`);
}

const showVersions = (file: string) => openVersions(file, (target, copy) => void guard(async () => {
  found = null;
  await folder.reload();
  if (copy) await openFile(target);
  else { render(); say(`« ${stem(target)} » est revenu à cette version. L'état d'avant est dans ses versions.`); }
}));

async function openEntry(e: folder.Entry): Promise<void> {
  if (folder.inTrash()) { await putBack(e); return; }
  if (e.dir) await go(folder.child(e));
  else await openAny(e.path, folder.outside());
}

/** Avec l'outil de ce type de fichier ; sinon VS Code, ou l'application de Windows derrière un pointer (PDF de cours, archives…). */
async function openAny(file: string, outside = false): Promise<void> {
  if (toolForFile(tools, file)) await openFile(file);
  else if (outside) await shell.open(file);
  else await openInCode(file);
}

/** Dernier endroit où un dossier a été choisi : les UE sont souvent côte à côte. */
const POINT_FROM = "fabric.pointer";

/** Fait pointer `into` (par défaut le dossier affiché) vers un dossier du disque. */
async function pointFolder(into?: folder.Entry): Promise<void> {
  const target = await openDialog({ directory: true, title: `Pointer de « ${into?.name ?? path.basename(folder.dir())} » vers…`, defaultPath: localStorage.getItem(POINT_FROM) ?? undefined });
  if (!target) return;
  if (!(await fs.exists(target))) throw new Error(`Dossier introuvable : ${target}`);
  localStorage.setItem(POINT_FROM, path.dirname(target));
  found = null;
  await folder.point(into?.path ?? folder.dir(), target);
  if (into) await go(folder.child(into));
  renderAt(target);
}

/** Retire le pointer de `dir` ; le dossier visé reste en place. */
async function unpoint(dir: string, target: string): Promise<void> {
  await folder.unpoint(dir);
  found = null;
  render();
  say(`Pointer retiré. Le dossier est toujours là : ${target}`);
}

async function createHere(name: string): Promise<void> {
  const tool = folderTool()!;
  animate("busy");
  const template = tool.templates?.[chosen.get(tool.id) ?? 0]?.id;
  await openTool(tool, { action: "new", template, name, dir: folder.dir() });
}

function startRename(e: folder.Entry): void {
  closeMenu();
  editing = e.path;
  draw();
}

/** Ligne dont on tape le nom avant de créer (clé), et ce qui est déjà tapé. */
let naming: string | null = null;
let namingText = "";

/** Nom d'un nouveau document, saisi dans sa ligne : Entrée crée (vide : nom proposé), Échap ou clic ailleurs abandonne. */
function nameField(item: Item, make: (name: string) => Promise<unknown>): HTMLInputElement {
  const field = document.createElement("input");
  field.className = "rename";
  field.value = namingText;
  field.placeholder = "nom du document (Entrée)";
  field.spellcheck = false;
  field.setAttribute("aria-label", "Nom du document");
  const stop = () => { naming = null; namingText = ""; draw(); };
  field.oninput = () => { namingText = field.value; };
  field.onkeydown = ev => {
    ev.stopPropagation();
    if (ev.key === "Escape") { ev.preventDefault(); stop(); input().focus(); return; }
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const name = field.value.trim(), go = () => guard(() => make(name));
    stop();
    void (ev.shiftKey ? inNewWindow(go) : go());
  };
  field.onblur = () => { if (naming === item.key && field.isConnected) stop(); };
  field.onclick = ev => ev.stopPropagation();
  setTimeout(() => field.focus());
  return field;
}

/** Montre le champ de nom sur cette ligne. */
function askName(item: Item): void {
  naming = item.key;
  namingText = "";
  draw();
}

/** Champ de saisie à la place du nom : Entrée valide, Échap abandonne. */
function renameField(e: folder.Entry): HTMLInputElement {
  const field = document.createElement("input");
  field.className = "rename";
  field.value = e.dir ? e.name : splitName(e.name)[0];
  field.spellcheck = false;
  field.setAttribute("aria-label", "Nouveau nom");
  const finish = (keep: boolean) => {
    if (editing !== e.path || !field.isConnected) return;
    editing = null;
    void guard(async () => {
      renderAt(keep ? await folder.rename(e, field.value) : e.path);
      input().focus();
    });
  };
  field.onkeydown = ev => {
    ev.stopPropagation();
    if (ev.key === "Enter" || ev.key === "Escape") { ev.preventDefault(); finish(ev.key === "Enter"); }
  };
  field.onblur = () => finish(true);
  field.onclick = ev => ev.stopPropagation();
  setTimeout(() => { field.focus(); field.select(); });
  return field;
}

const removeEntry = (e: folder.Entry) => guard(async () => {
  if (e.pointer && !folder.outside()) { await unpoint(folder.dir(), e.path); return; }
  const next = Math.max(0, index - 1);
  await folder.remove(e);
  found = null;
  render();
  select(Math.min(next + 1, shown.length - 1));
  say(`« ${e.name} » est dans le bin. Ctrl+Z pour le reprendre.`);
});

/** Seule suppression définitive du lanceur : toujours confirmée. « Annuler » en premier : il reçoit le focus, donc Entrée annule. */
async function flushBin(): Promise<void> {
  const n = await folder.trashCount();
  if (!n) { say("Le bin est déjà vide."); return; }
  const r = await ui.choose({
    title: "Vider le bin ?",
    message: `${n > 1 ? `${n} éléments seront supprimés` : "1 élément sera supprimé"} définitivement, versions précédentes comprises. Impossible de revenir en arrière.`,
    buttons: [{ id: "cancel", label: "Annuler", primary: true }, { id: "flush", label: "Tout supprimer", danger: true }]
  });
  if (r !== "flush") return;
  try { await folder.flush(); }
  finally { if (folder.inTrash()) await go(null); else { await readDay(); render(); } }
  say("Le bin est vide.");
}

const closeMenu = (): boolean => { const m = document.querySelector(".menu"); m?.remove(); return !!m; };

function popup(x: number, y: number, lines: MenuLine[]): void {
  closeMenu();
  const box = document.createElement("div");
  box.className = "menu";
  box.setAttribute("role", "menu");
  for (const [label, key, run] of lines) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.append(span("", label), span("", key));
    b.onclick = () => { closeMenu(); void guard(async () => run()); };
    box.append(b);
  }
  document.body.append(box);
  box.style.left = `${Math.max(4, Math.min(x, innerWidth - box.offsetWidth - 4))}px`;
  box.style.top = `${Math.max(4, Math.min(y, innerHeight - box.offsetHeight - 4))}px`;
}

type MenuLine = [label: string, key: string, run: () => unknown];

/** Lignes communes à un fichier, qu'il soit dans un dossier, épinglé ou trouvé par son contenu. */
function fileLines(file: string): MenuLine[] {
  const tool = toolForFile(tools, file), pinned = isPinned(file);
  if (!tool) return [];
  return [
    [pinned ? "Détacher de l'accueil" : "Épingler à l'accueil", "", () => { setPin(file, tool.id, !pinned); render(); }],
    ...(desktop ? [["Versions…", "", () => showVersions(file)] as MenuLine] : [])
  ];
}

function recentMenu(x: number, y: number, item: Item): void {
  const file = item.file!;
  popup(x, y, [
    ["Ouvrir", "↵", () => openFile(file, item.page)],
    ["Ouvrir à côté", "⇧↵", () => inNewWindow(() => openFile(file, item.page))],
    ...fileLines(file),
    ...(item.group === "récents" ? [["Retirer des récents", "Suppr", () => { removeRecent(file); render(); }] as MenuLine] : [])
  ]);
}

function entryMenu(x: number, y: number, e: folder.Entry): void {
  if (folder.inTrash()) { popup(x, y, [["Remettre à sa place", "↵", () => putBack(e)]]); return; }
  const explorer: MenuLine[] = e.dir && (e.pointer || folder.outside()) ? [["Ouvrir dans l'Explorateur", "", () => shell.open(e.path)]] : [];
  if (folder.outside()) { popup(x, y, [["Ouvrir", "↵", () => openEntry(e)], ...explorer, ...(e.dir ? [] : fileLines(e.path))]); return; }
  popup(x, y, [
    ["Ouvrir", "↵", () => openEntry(e)],
    ...explorer,
    ...(e.dir ? [] : fileLines(e.path)),
    ...(!e.dir || e.pointer ? [] : [e.to ? ["Retirer le pointer", "", () => unpoint(e.path, e.to!)] as MenuLine : ["+ pointer…", "", () => pointFolder(e)] as MenuLine]),
    ["Renommer", "F2", () => startRename(e)],
    ["Mettre dans…", "", async () => popup(x, y, [
      ...(await folder.destinations(e)).map((d): [string, string, () => unknown] => [d.label, "", async () => { await folder.moveInto(e, d.path); render(); }]),
      ["+ nouveau dossier", "", async () => {
        const target = await folder.newFolder();
        await folder.moveInto(e, target);
        render();
        const made = folder.entries.find(f => f.path === target);
        if (made) { renderAt(target); startRename(made); }
      }]
    ])],
    ...(e.pointer ? [] : [["Dupliquer", "^D", async () => renderAt(await folder.copy(e))] as MenuLine]),
    [e.pointer ? "Retirer le pointer" : "Supprimer", "Suppr", () => removeEntry(e)]
  ]);
}

/** Glisser une ligne sur un dossier (ou sur « .. ») la range dedans. */
let dragged: folder.Entry | null = null;
function dragAndDrop(li: HTMLElement, item: Item): void {
  if (folder.outside()) return;
  const e = item.entry;
  if (e) {
    li.draggable = true;
    li.ondragstart = ev => { dragged = e; ev.dataTransfer!.setData("text/plain", e.name); };
    li.ondragend = () => { dragged = null; };
  }
  const target = item.row === "up" && folder.parent() !== null ? path.dirname(folder.dir()) : e?.dir && !e.pointer ? e.path : null;
  if (!target) return;
  li.ondragover = ev => { if (dragged && dragged.path !== target) { ev.preventDefault(); li.classList.add("over"); } };
  li.ondragleave = () => li.classList.remove("over");
  li.ondrop = ev => {
    ev.preventDefault();
    const what = dragged;
    dragged = null;
    if (what) void guard(async () => { await folder.moveInto(what, target); render(); });
  };
}

/* ---------- Matière ---------- */

let tasks: Task[] = [], plan: Plan = { type: [], weeks: {} }, now: Situation | null = null, nowRead = 0;

/** Page d'une matière : ses documents, ce qui reste à faire, ses prochaines séances et les fichiers de son dossier de cours. */
async function goSubject(name: string): Promise<void> {
  if (inFolder()) await folder.enter(null);
  subject = name;
  sessionStorage.setItem(SUBJECT, name);
  input().value = "";
  say("");
  if (!now) await readDay();
  await fillSubject();
  shown = [];
  index = 0;
  cascade($("#menu"), 1);
  render();
  input().focus();
}
async function fillSubject(): Promise<void> {
  const s = now, name = subject;
  if (!s || !name) return;
  const known = fold(s.subject) === fold(name) ? s.files : filesOf(s.all, name), times = await fs.mtimes(known.map(f => f.path)).catch(() => []);
  const list = known.map((f, i) => ({ f, at: times[i] ?? 0 })).sort((a, b) => b.at - a.at).map(x => x.f);
  const done = async (id: string) => { tasks = await taskStore.change(l => toggle(l, id)); await fillSubject(); render(); };
  const lines = await subjectPage(s, name, list, tasks, plan, done);
  if (subject === name) subjectRows = lines.map((l): Item => ({ key: l.key, group: l.group, name: l.name, where: l.what ?? "", opt: l.opt, urgent: l.urgent, act: l.run ?? (() => {}) }));
}

/** Première ligne de l'accueil : le dossier du cours du moment, ou du prochain de la journée. */
function nowRow(): Item[] {
  const s = now, b = s?.at ?? s?.next;
  if (!s?.subject || !b) return [];
  const name = s.subject, home = homeOf(s.all, name);
  return [{ key: "now", group: "", name, act: () => home ? go(home) : goSubject(name),
    where: [s.kind, s.room].filter(Boolean).join(" · "), opt: s.at ? `jusqu'à ${clock(b.end)}` : clock(b.start) }];
}

/** Titre : « fabric / spec / projet », chaque partie ramène à son niveau. */
function drawHead(): void {
  const head = $("#head");
  const parts = folder.inTrash() ? ["bin"] : subject ? [subject] : folder.at?.split("/") ?? [];
  const mark = span("mark", "❯");
  mark.setAttribute("aria-hidden", "true");
  head.replaceChildren();
  ["fabric", ...parts].forEach((name, i) => {
    if (i) head.append(span("sep", " / "));
    const b = document.createElement("button");
    b.type = "button";
    b.append(...(i ? [name] : [mark, name])); // la flèche fait partie de « fabric », comme dans les outils
    b.onclick = () => { if (i && (subject || folder.inTrash())) return; void guard(() => go(i ? parts.slice(0, i).join("/") : null)); };
    head.append(b);
  });
  const tasks = document.createElement("button");
  tasks.type = "button";
  tasks.textContent = "^espace tâches";
  tasks.title = "Ouvrir les tâches et les semaines";
  tasks.onclick = openTasks;
  $("#keys").replaceChildren(tasks, " · " + (subject ? "↵ ouvrir · ← sortir" : folder.inTrash() ? "↵ remettre à sa place · ← sortir" : folder.outside() ? "→ entrer · ← sortir · ↵ ouvrir" : inFolder() ? "→ entrer · ← sortir · ⇥ modèle · F2 renommer · clic droit ranger · Suppr"
    : desktop ? "↑↓ choisir · → entrer · ↵ ouvrir · ⇧↵ à côté · ^↵ VS Code · esc annuler · aide" : "↑↓ choisir · ⇥ modèle · ↵ ouvrir · esc annuler · aide"));
}

/* ---------- Liste ---------- */

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
function when(at: number): string {
  const min = Math.floor((Date.now() - at) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  return min < 1440 ? `il y a ${Math.floor(min / 60)} h` : DAY.format(at);
}

function folderItems(): Item[] {
  if (folder.inTrash()) return [
    { key: "up", group: "", name: "..", row: "up" },
    ...(folder.entries.length ? [{ key: "flush", group: "", name: "flush bin", row: "flush" as const }] : []),
    ...[...folder.entries].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((e): Item => ({ key: e.path, group: "bin", name: e.name, row: "entry", entry: e }))
  ];
  const listed = folder.entries.map((e): Item => ({ key: e.path, group: e.pointer ? "pointer" : "fichiers", name: e.name, row: "entry", entry: e }));
  if (folder.outside()) return [{ key: "up", group: "", name: "..", row: "up" }, ...listed];
  return [
    { key: "up", group: "", name: "..", row: "up" },
    ...(folderTool() ? [{ key: "new", group: "", name: "+ nouveau", row: "new" as const, tool: folderTool() }] : []),
    { key: "mkdir", group: "", name: "+ dossier", row: "mkdir" },
    // Un seul par dossier : la ligne laisse la place au pointer.
    ...(folder.entries.some(e => e.pointer) ? [] : [{ key: "pointer", group: "", name: "+ pointer", row: "pointer" as const }]),
    ...listed
  ];
}

/** Ligne « tâches » : échéances et emploi du temps du jour. Relue au retour dans la fenêtre et toutes les minutes. */
let day = { text: "liste et semaines", urgent: false };
let trashed = 0;

async function readDay(fresh = true): Promise<void> {
  if (!desktop) return;
  const dir = await files.dataDir();
  const load = async <T>(name: string, parse: (s: string) => T, none: T): Promise<T> => {
    try { const p = path.join(dir, name); return (await fs.exists(p)) ? parse(await fs.readText(p)) : none; } catch { return none; }
  };
  const [readTasks, readPlan, count] = await Promise.all([load(".taches.json", parseTasks, []), load(".semaine.json", parsePlan, { type: [], weeks: {} }), folder.trashCount()]);
  tasks = readTasks;
  plan = readPlan;
  const next = todayLine(tasks, plan, new Date()), said = JSON.stringify(nowRow()), before = JSON.stringify(subjectRows);
  // Tout relire au retour dans la fenêtre, quand un bloc commence ou finit, et de temps en temps.
  const d = new Date(), min = d.getHours() * 60 + d.getMinutes(), at = now?.today.find(b => !b.off && b.start <= min && min < b.end)?.id;
  if (fresh || Date.now() - nowRead > 300_000 || at !== now?.at?.id) { now = await situation(tasks, plan).catch(() => now); nowRead = Date.now(); }
  if (subject) await fillSubject();
  if (next.text === day.text && next.urgent === day.urgent && count === trashed && said === JSON.stringify(nowRow()) && before === JSON.stringify(subjectRows)) return;
  day = next;
  trashed = count;
  if (editing || naming || document.querySelector(".menu")) return;
  render();
  // Arrivée après coup, la première ligne est quand même celle qu'Entrée ouvre.
  if (!moved && !subject && !inFolder() && !input().value && shown[0]?.key === "now") select(0);
}
/** La ligne a été choisie au clavier ou à la souris. */
let moved = false;

function items(): Item[] {
  if (inFolder()) return folderItems();
  if (subject) return subjectRows;
  const recents = recentFiles();
  const recent = (group: string) => (r: (typeof recents)[number]): Item => ({
    key: r.path, group, name: path.basename(r.path), file: r.path, at: r.at,
    where: r.where ?? path.dirname(r.path), tool: tools.find(t => t.id === r.tool)
  });
  const pins = recents.filter(r => r.pin).map(recent("épinglés")), group = pins.length ? "outils" : "";
  return [
    ...nowRow(),
    ...pins,
    ...byLastUse(ready()).map((t): Item => ({ key: t.id, group, name: alias(t), tool: t })),
    { key: "tasks", group, name: "tâches", row: "tasks", where: day.text },
    ...(trashed ? [{ key: "trash", group, name: "bin", row: "trash" as const, where: `${trashed} élément${trashed > 1 ? "s" : ""} à reprendre au besoin` }] : []),
    // Au repos, les derniers seulement ; dès qu'on tape, tous restent trouvables.
    ...(desktop ? [] : recents.filter(r => !r.pin).slice(0, input().value.trim() ? undefined : RECENTS).map(recent("récents")))
  ];
}

const span = (cls: string, ...content: (string | Node)[]) => {
  const s = document.createElement("span");
  s.className = cls;
  s.append(...content);
  return s;
};
const tag = (name: "i" | "b", text: string) => { const e = document.createElement(name); e.textContent = text; return e; };

/** Nom d'un dossier ; s'il mène ailleurs, où : « S1  → /M1/ARCHI ». */
const dirName = (name: string, to?: string): HTMLElement => {
  const s = span("name dir", name, to ? tag("i", `  ${leads(to)}`) : tag("i", "/"));
  if (to) s.title = to;
  return s;
};

function row(item: Item, n: number): HTMLLIElement {
  const li = document.createElement("li");
  li.id = `item-${n}`;
  li.dataset.key = item.key;
  li.setAttribute("role", "option");
  li.setAttribute("aria-selected", String(n === index));
  const mark = span("mark", n === index ? "❯" : "·");
  const e = item.entry;
  if (item.act) {
    const wide = !item.where;
    const name = span("name", item.name);
    name.style.gridColumn = wide ? "2 / 5" : "2 / 4";
    li.append(mark, name, ...(wide ? [] : [span("what", item.where!)]), span(item.urgent ? "opt urgent" : "opt", item.opt ?? ""));
    li.title = item.name;
  } else if (item.hit) {
    const { rel, dir, pointer, behind } = item.hit;
    // Le nom, et à droite les deux derniers dossiers ; le chemin entier au survol.
    const parts = rel.split("/"), last = parts.pop()!, [stem, ext] = splitName(last);
    // Un dossier montre où il est rangé, un pointer où il mène.
    const target = pointer ? item.hit.path : undefined, name = dir ? dirName(last, target) : span("name", stem, tag("i", ext));
    name.style.gridColumn = target ? "2 / 6" : "2 / 5";
    li.title = item.hit.path;
    if (target) li.append(mark, name);
    else li.append(mark, name, span("opt", behind ? trail(item.hit) : (parts.length > 1 ? parts.slice(1) : parts).slice(-2).join(" / ")));
  } else if (e) {
    const [stem, ext] = splitName(e.name);
    const target = e.path !== editing && (!e.pointer || e.at) ? e.pointer ? e.path : e.to : undefined;
    const name = e.path === editing ? span("name", renameField(e))
      : e.dir ? dirName(e.name, target) : span("name", stem, tag("i", ext));
    name.style.gridColumn = target ? "2 / 6" : "2 / 5";
    li.append(mark, name, ...(target ? [] : [span("opt", e.at ? when(e.at) : e.pointer ? "introuvable" : "")]));
    li.oncontextmenu = ev => { ev.preventDefault(); select(n); entryMenu(ev.clientX, ev.clientY, e); };
  } else if (item.row === "up" || item.row === "mkdir" || item.row === "pointer" || item.row === "flush" || item.row === "more") {
    const name = span("name", item.name);
    name.style.gridColumn = "2 / 5";
    li.append(mark, name, span("opt", item.row === "up" ? "retour" : item.row === "flush" ? "tout supprimer" : ""));
  } else if (item.row === "tasks") {
    li.append(mark, span("name", item.name), span("meter"), span(day.urgent ? "what urgent" : "what", item.where!), span("opt", "^espace"));
  } else if (item.row === "trash") {
    li.append(mark, span("name", item.name), span("meter"), span("what", item.where!), span("opt"));
    li.oncontextmenu = ev => { ev.preventDefault(); select(n); popup(ev.clientX, ev.clientY, [["Ouvrir", "↵", () => go(TRASH)], ["Flush bin…", "", flushBin]]); };
  } else if (item.line !== undefined) {
    const text = span("what", ...(item.page ? [tag("b", `p. ${item.page} `)] : []), item.line);
    text.style.gridColumn = "4 / 6";
    text.title = item.line;
    const name = span("name", item.name);
    name.style.gridColumn = "2 / 4";
    li.append(mark, name, text);
    li.oncontextmenu = ev => { ev.preventDefault(); select(n); recentMenu(ev.clientX, ev.clientY, item); };
  } else if (item.row === "new") {
    const t = item.tool!;
    const typed = input().value.trim();
    const template = t.templates?.[chosen.get(t.id) ?? 0];
    const name = span("name", naming === item.key ? nameField(item, createHere) : typed ? `+ nouveau « ${typed} »` : "+ nouveau");
    name.style.gridColumn = "2 / 5";
    const opt = span("opt");
    if (template) {
      if (n === index) opt.append(tag("b", "⇥ "), template.label);
      else opt.append(template.label);
    }
    li.append(mark, name, opt);
  } else if (item.file) {
    const name = span("name", item.name);
    name.style.gridColumn = "2 / 5";
    li.append(mark, name, span("opt", when(item.at!)));
    li.oncontextmenu = ev => { ev.preventDefault(); select(n); recentMenu(ev.clientX, ev.clientY, item); };
  } else {
    const t = item.tool!;
    // Activité : un carré par fichier récent de l'outil, cinq au plus.
    const used = Math.min(5, recentFiles().filter(r => r.tool === t.id).length);
    const opt = span("opt");
    const template = desktop ? undefined : t.templates?.[chosen.get(t.id) ?? 0];
    if (template) {
      if (n === index) opt.append(tag("b", "⇥ "), template.label);
      else opt.append(template.label);
    }
    if (naming === item.key) {
      const name = span("name", nameField(item, n => create(t, n)));
      name.style.gridColumn = "2 / 5";
      li.append(mark, name, opt);
    } else li.append(mark, span("name", item.name), span("meter", "■".repeat(used), tag("i", "■".repeat(5 - used))), span("what", t.name), opt);
  }
  li.onclick = () => { if (editing || naming) return; select(n); void run(); };
  dragAndDrop(li, item);
  return li;
}

/** Tous les fichiers et dossiers de `data/`, relevés à la première frappe puis gardés jusqu'au prochain changement. */
let found: Found[] | null = null;
let scanning = false;

async function scan(): Promise<void> {
  if (scanning || found || !desktop) return;
  scanning = true;
  try { found = await scanData(fs, await files.dataDir()); }
  finally { scanning = false; }
  render();
}

/** Ce qui correspond ailleurs que dans la liste déjà montrée. */
function elsewhere(line: string, listed: Item[]): Item[] {
  if (!found) return [];
  const seen = new Set(listed.flatMap(i => i.entry?.path ?? i.file ?? []).map(p => p.toLowerCase()));
  return byName(found, line).filter(f => !seen.has(f.path.toLowerCase()))
    .map((f): Item => ({ key: `all:${f.path}`, group: "partout", name: f.rel, hit: f }));
}

async function openHit(hit: Found): Promise<void> {
  if (hit.dir) await go(hit.rel);
  else await openAny(hit.path, hit.outside);
}

/** Résultats montrés par groupe ; « + n autres » donne la suite, jusqu'au prochain texte tapé. */
const FEW: Record<string, number> = { partout: 8, "dans le texte": 5, documents: 8, "fichiers du cours": 12, "dans les cours": 6 };
const expanded = new Set<string>();

function visible(): Item[] {
  const all = matching();
  for (const [group, few] of Object.entries(FEW)) {
    const rest = expanded.has(group) ? [] : all.filter(i => i.group === group).slice(few);
    // Une seule ligne cachée prendrait autant de place que « + 1 autre ».
    if (rest.length < 2) continue;
    all.splice(all.indexOf(rest[0]!), rest.length, { key: `more:${group}`, group, name: `+ ${rest.length} autres`, row: "more" });
  }
  return all;
}

/** Texte qui filtre : ce qui est tapé ; pour `spec réunion labo`, la ligne de l'outil puis les fichiers. */
function matching(): Item[] {
  const line = input().value.trim();
  const all = items();
  if (!line) return all;
  if (subject) return all.filter(i => matches(`${i.name} ${i.where ?? ""} ${i.opt ?? ""}`, line));
  const here = quick(line).map((q): Item => ({ key: q.key, group: q.group, name: q.name, opt: q.detail, act: async () => { input().value = ""; render(); await q.run(); } }));
  if (here.length) return here;
  // Dans un dossier, le texte filtre les noms ; il sert aussi de nom au « + nouveau ».
  if (inFolder()) {
    const local = all.filter(i => i.row === "new" || (i.row === "entry" && matches(i.name, line)));
    if (folder.inTrash()) return local;
    const near = [...local, ...elsewhere(line, local)];
    return [...near, ...inTexts(near)];
  }
  const cmd = parseCommand(line, ready());
  if (cmd.type === "search") return inTexts([]);
  const local = cmd.type === "tool" ? all.filter(i => !i.file && i.tool?.id === cmd.tool)
    : all.filter(i => matches(`${i.name} ${i.tool?.name ?? ""} ${i.where ?? ""}`, line));
  if (cmd.type !== "tool" && cmd.type !== "filter") return local;
  const topics = (now?.subjects ?? []).filter(s => fold(s).startsWith(fold(line)) && !local.some(i => i.key === "now" && i.name === s)).slice(0, 3).map((s): Item => ({ key: `subject:${s}`, group: "matière", name: s, act: () => goSubject(s) }));
  const near = [...local, ...elsewhere(line, local), ...topics];
  return [...near, ...inTexts(near)];
}

/** Documents dont le contenu correspond : une entrée par document (la première ligne trouvée). */
let hits: Item[] = [];
let hitsFor = "";
let searchTimer: ReturnType<typeof setTimeout> | undefined;
const contents = new Contents(fs);

/** Ce qu'il faut chercher dans le contenu : après `chercher`, ou dès trois lettres de texte libre. */
function contentQuery(): string {
  const line = input().value.trim(), cmd = parseCommand(line, ready());
  return !desktop || folder.inTrash() ? "" : cmd.type === "search" ? cmd.query : (cmd.type === "filter" || inFolder()) && line.length >= 3 ? line : "";
}

async function searchDocs(query: string): Promise<void> {
  // « chercher … » demande le texte : là, tout est lu.
  const asked = parseCommand(input().value.trim(), ready()).type === "search";
  const all = (await scanData(fs, await files.dataDir())).filter(f => !f.dir && (asked || !onlyNamed(f, query)));
  const list = await contents.search(all.map(f => f.path), query);
  if (contentQuery() !== query) return;
  // Les PDF des UE, page par page.
  const pages = distinct(searchPdf(await loadPdf().catch(() => ({})), all.filter(f => isPdf(f.path)).map(f => f.path), query, 80)).slice(0, 40);
  if (contentQuery() !== query) return;
  hits = list.map((h): Item => ({ key: `hit:${h.file}`, group: "dans le texte", name: stem(h.file), line: h.line, file: h.file, where: path.dirname(h.file), tool: toolForFile(tools, h.file) ?? undefined }));
  hits.push(...pages.map((h): Item => ({ key: `page:${h.file}:${h.page}`, group: "dans les cours", name: stem(h.file), line: h.line, page: h.page, file: h.file, where: path.dirname(h.file), tool: toolForFile(tools, h.file) ?? undefined })));
  hitsFor = query;
  render();
}

async function readCourses(): Promise<void> {
  const pdf = (await scanData(fs, await files.dataDir())).filter(f => f.outside && !f.dir && isPdf(f.path)).map(f => f.path);
  if (!(await missing(pdf)).length) return;
  const { update } = await import(new URL("tools/cours/indexer.js", location.href).href) as typeof import("../tools/cours/src/indexer.ts");
  await update(pdf);
}

/** Résultats de contenu, sans les documents que la liste montre déjà. */
function inTexts(listed: Item[]): Item[] {
  if (!hitsFor || hitsFor !== contentQuery()) return [];
  const seen = new Set(listed.flatMap(i => i.entry?.path ?? i.file ?? i.hit?.path ?? []).map(p => p.toLowerCase()));
  return hits.filter(h => h.page || !seen.has(h.file!.toLowerCase()));
}

function render(): void {
  const keep = shown[index]?.key;
  shown = visible();
  index = Math.max(0, shown.findIndex(i => i.key === keep));
  draw();
}

function draw(): void {
  drawHead();
  const list = $("#menu");
  list.textContent = "";
  shown.forEach((item, n) => {
    if (item.group && item.group !== shown[n - 1]?.group) {
      const head = document.createElement("li");
      head.className = "group";
      head.setAttribute("role", "presentation");
      head.textContent = item.group;
      list.append(head);
    }
    list.append(row(item, n));
  });
  const cmd = parseCommand(input().value, ready());
  if (!shown.length) {
    const li = document.createElement("li");
    li.className = "none";
    li.textContent = cmd.type === "filter" ? "Rien ne correspond." : "↵ pour exécuter";
    list.append(li);
  }
  if (shown.length) input().setAttribute("aria-activedescendant", `item-${index}`);
  else input().removeAttribute("aria-activedescendant");
  settle(list);
  document.querySelector(`#item-${index}`)?.scrollIntoView({ block: "nearest" });
  void drawInfo(shown[index], cmd.type === "tool" ? cmd.name : "");
}

/** Pied de page : le fichier choisi, ou où ira le nouveau document. */
async function drawInfo(item: Item | undefined, name: string): Promise<void> {
  const box = $("#info");
  const dir = await files.dataDir();
  // Dans `data/`, le début du chemin est toujours le même : seule la suite est montrée (le chemin entier au survol).
  const short = (p: string) => (p.toLowerCase().startsWith(dir.toLowerCase()) ? `data${p.slice(dir.length).replaceAll("\\", "/")}` : p);
  const column = (label: string, value: string) => { const d = document.createElement("div"); d.append(span("", label), span("", short(value))); d.title = value; return d; };
  if (inFolder()) {
    box.replaceChildren(
      item?.row === "new" ? column("Nouveau", input().value.trim() || "nom automatique") : column("Choisi", item?.entry?.name ?? item?.name ?? ""),
      item?.entry?.to || item?.hit?.to ? column("Pointe vers", (item.entry ?? item.hit)!.to!) : item?.entry?.pointer || item?.hit?.pointer ? column("Pointe vers", (item.entry ?? item.hit)!.path) : column("Dossier", folder.dir())
    );
    return;
  }
  if (subject || !item?.tool) { box.textContent = ""; return; }
  const place = platform.kind === "web" ? "dans ce navigateur" : path.join(dir, alias(item.tool));
  box.replaceChildren(
    item.file ? column(item.tool.viewer ? "Lire avec" : "Modifier avec", item.tool.name) : desktop && !name ? column("Ouvrir", `les fichiers ${item.tool.name}`) : column("Nouveau", name || "nom automatique"),
    column("Dossier", item.file ? item.where! : place)
  );
}

function select(n: number): void {
  index = n;
  draw();
}

/* ---------- Clavier ---------- */

async function run(): Promise<void> {
  const line = input().value.trim();
  const cmd = parseCommand(line, ready());
  const item = shown[index];
  const clear = () => { input().value = ""; render(); };
  say("");
  if (item?.row === "more") { const n = index; expanded.add(item.group); render(); select(n); return; }
  if (item?.act) { await guard(async () => item.act!()); return; }
  if (item?.hit) { await guard(() => openHit(item.hit!)); return; }
  if (inFolder()) {
    await guard(async () => {
      if (item?.entry) await openEntry(item.entry);
      else if (item?.file) await openFile(item.file, item.page);
      else if (item?.row === "up") await go(folder.parent());
      else if (item?.row === "flush") await flushBin();
      else if (item?.row === "new") { if (line) await createHere(line); else askName(item); }
      else if (item?.row === "pointer") await pointFolder();
      else if (item?.row === "mkdir") {
        const target = await folder.newFolder();
        renderAt(target);
        const made = folder.entries.find(e => e.path === target);
        if (made) startRename(made);
      }
    });
    return;
  }
  if (cmd.type === "help") { say(help()); clear(); animate("wave"); }
  else if (cmd.type === "open") { clear(); await pickAndOpen(); }
  else if (cmd.type === "folder") { clear(); await openFolder(); }
  else if (cmd.type === "tool" && (cmd.name || (!desktop && item?.tool?.id !== cmd.tool))) await create(tools.find(t => t.id === cmd.tool)!, cmd.name);
  else if (item?.row === "tasks") { clear(); openTasks(); }
  else if (item?.row === "trash") await guard(() => go(TRASH));
  else if (item?.file) await openFile(item.file, item.page);
  else if (item?.tool?.single && desktop) await guard(() => openSingle(item.tool!));
  else if (item?.tool) { if (desktop) await guard(() => go(alias(item.tool!))); else askName(item); }
  else if (line) shake($("#prompt"));
}

/** Outil à fichier unique (« single » dans tool.json) : s'ouvre directement dessus, créé au premier lancement, sans liste de fichiers. */
async function openSingle(tool: ToolManifest): Promise<void> {
  const file = path.join(await files.dataDir(), tool.id.split("-")[0]!, `${tool.single}${tool.fileTypes[0]!.suffix}`);
  if (await fs.exists(file)) await openFile(file);
  else await create(tool, tool.single);
}

function keyboard(e: KeyboardEvent): void {
  if (document.querySelector(".fx-back")) return; // une fenêtre modale est ouverte
  const field = input();
  const mod = e.ctrlKey || e.metaKey;
  const item = shown[index];
  if (e.key === "Escape" && closeMenu()) { e.preventDefault(); return; }
  if (subject && !field.value && (e.key === "Escape" || e.key === "Backspace" || (e.key === "ArrowLeft" && !mod && !e.altKey))) { e.preventDefault(); void guard(() => go(null)); return; }
  if (inFolder() && !field.value) {
    const entry = item?.entry, key = e.key.toLowerCase();
    const act = (action: () => unknown) => { e.preventDefault(); void guard(async () => action()); };
    if (e.key === "Escape" || e.key === "Backspace") { act(() => go(folder.parent())); return; }
    if (folder.inTrash() && (e.key === "F2" || e.key === "Delete" || (mod && (key === "d" || key === "z")))) { e.preventDefault(); return; }
    if (e.key === "F2" && entry) { act(() => startRename(entry)); return; }
    if (e.key === "Delete" && entry) { act(() => removeEntry(entry)); return; }
    if (mod && key === "d" && entry) { act(async () => renderAt(await folder.copy(entry))); return; }
    if (mod && key === "z") { act(async () => { const back = await folder.restore(); if (back) { renderAt(back); say("Repris du bin."); } }); return; }
  }
  if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); field.focus(); field.select(); return; }
  if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); void pickAndOpen(); return; }
  // Maj+Entrée : la même chose, dans une nouvelle fenêtre (le lanceur reste ouvert).
  if (e.shiftKey && !mod && !e.altKey && e.key === "Enter") { e.preventDefault(); void inNewWindow(run); return; }
  // Ctrl+Entrée : la même chose, dans VS Code.
  if (mod && e.key === "Enter" && item) {
    e.preventDefault();
    if (inFolder()) { void openInCode(item.entry?.path ?? folder.dir()); return; }
    if (item.file) void openInCode(item.file);
    else if (item.tool?.id === "spec") void folderOf(alias(item.tool)).then(openInCode);
    return;
  }
  if (mod || e.altKey) return;
  const templates = item && !item.file && (item.row === "new" || !desktop) ? item.tool?.templates : undefined;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    // Au bout de la liste, la flèche est laissée à sdk/arrows.ts : elle monte vers « fabric », descend vers les tâches.
    const next = index + (e.key === "ArrowDown" ? 1 : -1);
    if (shown[next]) { e.preventDefault(); moved = true; select(next); }
  } else if (e.key === "ArrowRight" && item?.act && field.selectionStart === field.value.length) {
    e.preventDefault();
    void guard(async () => item.act!());
  } else if (e.key === "ArrowRight" && field.selectionStart === field.value.length && item && (item.hit || item.entry || item.file || item.tool || item.row === "up" || item.row === "tasks" || item.row === "trash") && item.row !== "new") {
    e.preventDefault();
    void run();
  } else if (e.key === "ArrowLeft" && field.selectionStart === 0 && field.selectionEnd === 0 && inFolder()) {
    e.preventDefault();
    void guard(() => go(folder.parent()));
  } else if (e.key === "Enter") { e.preventDefault(); void run(); }
  else if (e.key === "Tab" && field.value && !e.shiftKey && complete(field.value, ready()) !== field.value) { e.preventDefault(); field.value = complete(field.value, ready()); render(); }
  else if (e.key === "Tab" && templates) {
    e.preventDefault();
    const id = item!.tool!.id;
    chosen.set(id, ((chosen.get(id) ?? 0) + (e.shiftKey ? -1 : 1) + templates.length) % templates.length);
    draw();
  }
  else if (e.key === "Escape") { e.preventDefault(); field.value = ""; say(""); render(); }
  else if (e.key === "Delete" && !field.value && item?.file && item.group === "récents") { e.preventDefault(); removeRecent(item.file); render(); }
  else if (e.target !== field && e.key.length === 1) field.focus();
}

async function main(): Promise<void> {
  void win.fit(820, 660);
  tools = await listTools();
  // Au retour d'un outil, on retrouve le dossier d'où il a été ouvert.
  if (desktop) await folder.init();
  // Une matière demandée par Ctrl+K, ou celle qu'on regardait avant d'ouvrir un document.
  const asked = new URLSearchParams(location.search).get("subject") ?? (inFolder() ? null : sessionStorage.getItem(SUBJECT));
  if (location.search.includes("subject=")) history.replaceState(history.state, "", location.pathname);
  if (asked && desktop) { await readDay(); await goSubject(asked); }
  cascade($("#menu"), 0);
  render();
  // …avec le curseur sur le fichier qu'on vient de quitter.
  if (inFolder()) {
    const last = recentFiles().map(r => shown.findIndex(i => i.entry?.path === r.path)).find(i => i >= 0) ?? shown.findIndex(i => i.row === "entry");
    if (last >= 0) select(last);
  }
  input().focus();
  input().addEventListener("input", () => {
    index = 0;
    shown = [];
    expanded.clear();
    say("");
    const query = contentQuery();
    clearTimeout(searchTimer);
    if (query) searchTimer = setTimeout(() => void guard(() => searchDocs(query)), 200);
    void scan();
    render();
    const first = shown.findIndex(i => i.row === "entry" || i.hit);
    if (inFolder() && first >= 0) select(first);
  });
  addEventListener("pointerdown", e => { if (!(e.target as HTMLElement).closest(".menu")) closeMenu(); }, true);
  addEventListener("keydown", keyboard);
  $("#send").addEventListener("click", e => { e.preventDefault(); void run(); });
  addEventListener("storage", e => { if (e.key === "fabric.recent") render(); });
  // Des fichiers ont pu changer dans Windows ou VS Code pendant que la fenêtre était en arrière-plan.
  addEventListener("focus", () => { found = null; void readDay(); if (!editing) void guard(async () => { await folder.reload(); render(); input().focus(); }); });

  void readDay();
  setInterval(() => void readDay(false), 60_000);
  for (const name of ["tasks", "week", "courses"]) void bus.listen(name, () => void readDay());

  files.onDrop(
    dropped => void (async () => { for (const p of dropped) await openFile(p); })(),
    on => document.body.classList.toggle("drop", on)
  );
  if (platform.notice) {
    const note = $("#notice");
    note.textContent = platform.notice;
    note.hidden = false;
  }

  // Le texte des PDF de cours, lu en fond : seulement les nouveaux et ceux qui ont changé.
  if (desktop) setTimeout(() => void readCourses().catch(e => console.warn("[cours]", e)), 1500);

  // Une seule fois : le lanceur est rechargé à chaque retour d'un outil.
  if (sessionStorage.getItem("fabric.started")) return;
  sessionStorage.setItem("fabric.started", "1");
  for (const f of await files.startup()) await openFile(f);
}

main().catch(e => {
  console.error(e);
  ui.alertBox("Fabric n'a pas pu démarrer", String((e as Error).message ?? e));
});
