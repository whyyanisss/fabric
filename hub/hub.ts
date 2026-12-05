import {
  listTools, openTool, toolForFile, recentFiles, removeRecent, openDialog, files, platform, shell, ui, path, fs, win,
  type ToolManifest
} from "../sdk/index.ts";
import { alias, complete, matches, parseCommand } from "./commands.ts";

/**
 * Lanceur de Fabric : les outils puis les fichiers récents, parcourus aux flèches. ← → change le modèle sur la ligne,
 * Entrée ouvre : aucune question. Taper filtre la liste ; `spec réunion labo` crée le document sous ce nom. Les outils
 * viennent de dist/tools.json.
 */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

interface Item {
  key: string;
  group: string;
  name: string;
  tool?: ToolManifest;
  /** Fichier récent (absent : la ligne crée un document). */
  file?: string;
  where?: string;
  at?: number;
  /** Extension VS Code (ligne du groupe « vs code »). */
  ext?: Extension;
}

interface Extension { id: string; name: string; version: string }
const extActions = (e: Extension) => ["ouvrir VS Code", `installer ${e.version}`];

let tools: ToolManifest[] = [];
let extensions: Extension[] = [];
let shown: Item[] = [];
let index = 0;
/** Modèle choisi (← →) par outil. */
const chosen = new Map<string, number>();

const input = () => $<HTMLInputElement>("#cmd");
const ready = () => tools.filter(t => !t.preview);
const say = (text: string) => { $("#log").textContent = text; $("#screen").scrollTop = 0; };

function animate(kind: "busy" | "wave", ms = 900): void {
  const m = document.querySelector("#mascot")!;
  m.classList.add(kind);
  setTimeout(() => m.classList.remove(kind), ms);
}

/* ---------- Actions ---------- */

async function openFile(file: string): Promise<void> {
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
  try { await openTool(tool, { file }); }
  catch (e) { say(`Impossible d'ouvrir ${tool.name} : ${(e as Error).message}`); }
}

async function create(tool: ToolManifest, name = ""): Promise<void> {
  animate("busy");
  const template = tool.templates?.[chosen.get(tool.id) ?? 0]?.id;
  try { await openTool(tool, { action: "new", template, name }); }
  catch (e) { say(`Impossible d'ouvrir ${tool.name} : ${(e as Error).message}`); }
}

async function pickAndOpen(): Promise<void> {
  const filters = ready().flatMap(t => t.fileTypes.map(f => ({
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

const help = () => [
  ...ready().map(t => `${`${alias(t)} [nom]`.padEnd(16)}nouveau document (${t.name})`),
  "ouvrir          choisir un fichier (Ctrl+O)",
  "dossier         ouvrir le dossier des documents",
  "Ctrl+Entrée     ouvrir dans VS Code (SPEC, fichiers récents)",
  "Suppr           retirer un fichier des récents"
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

async function runExtension(ext: Extension): Promise<void> {
  if (!chosen.get(`code:${ext.id}`)) { await openInCode(await folderOf(ext.id)); return; }
  animate("busy", 4000);
  say(`Installation de ${ext.name}…`);
  try { say(`Installé dans VS Code : ${await shell.installExtension(ext.id)}. Recharge la fenêtre de VS Code.`); }
  catch (e) { say(`Installation impossible : ${(e as Error).message ?? e}`); }
}

/* ---------- Liste ---------- */

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
function when(at: number): string {
  const min = Math.floor((Date.now() - at) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  return min < 1440 ? `il y a ${Math.floor(min / 60)} h` : DAY.format(at);
}

function items(): Item[] {
  return [
    ...ready().map((t): Item => ({ key: t.id, group: "", name: alias(t), tool: t })),
    ...(platform.kind === "web" ? [] : extensions).map((e): Item => ({ key: `code:${e.id}`, group: "vs code", name: e.id, ext: e })),
    ...recentFiles().map((r): Item => ({
      key: r.path, group: "récents", name: path.basename(r.path), file: r.path, at: r.at,
      where: r.where ?? path.dirname(r.path), tool: tools.find(t => t.id === r.tool)
    }))
  ];
}

const span = (cls: string, ...content: (string | Node)[]) => {
  const s = document.createElement("span");
  s.className = cls;
  s.append(...content);
  return s;
};
const tag = (name: "i" | "b", text: string) => { const e = document.createElement(name); e.textContent = text; return e; };

function row(item: Item, n: number): HTMLLIElement {
  const li = document.createElement("li");
  li.id = `item-${n}`;
  li.setAttribute("role", "option");
  li.setAttribute("aria-selected", String(n === index));
  const mark = span("mark", n === index ? "❯" : "·");
  if (item.file) {
    const name = span("name", item.name);
    name.style.gridColumn = "2 / 5";
    li.append(mark, name, span("opt", when(item.at!)));
  } else if (item.ext) {
    const opt = span("opt");
    const label = extActions(item.ext)[chosen.get(item.key) ?? 0]!;
    if (n === index) opt.append(tag("b", "← "), label, tag("b", " →"));
    else opt.append(label);
    li.append(mark, span("name", item.name), span("meter"), span("what", `extension ${item.ext.name}`), opt);
  } else {
    const t = item.tool!;
    // Activité : un carré par fichier récent de l'outil, cinq au plus.
    const used = Math.min(5, recentFiles().filter(r => r.tool === t.id).length);
    const opt = span("opt");
    const template = t.templates?.[chosen.get(t.id) ?? 0];
    if (template) {
      if (n === index) opt.append(tag("b", "← "), template.label, tag("b", " →"));
      else opt.append(template.label);
    }
    li.append(mark, span("name", item.name), span("meter", "■".repeat(used), tag("i", "■".repeat(5 - used))), span("what", t.name), opt);
  }
  li.onclick = () => { select(n); void run(); };
  return li;
}

/** Texte qui filtre : ce qui est tapé ; pour `spec réunion labo`, seulement la ligne de l'outil. */
function visible(): Item[] {
  const line = input().value.trim();
  const all = items();
  if (!line) return all;
  const cmd = parseCommand(line, ready());
  if (cmd.type === "tool") return all.filter(i => !i.file && i.tool?.id === cmd.tool);
  return all.filter(i => matches(`${i.name} ${i.tool?.name ?? ""} ${i.where ?? ""}`, line));
}

function render(): void {
  const keep = shown[index]?.key;
  shown = visible();
  index = Math.max(0, shown.findIndex(i => i.key === keep));
  draw();
}

function draw(): void {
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
  document.querySelector(`#item-${index}`)?.scrollIntoView({ block: "nearest" });
  void drawInfo(shown[index], cmd.type === "tool" ? cmd.name : "");
}

/** Pied de page : le fichier choisi, ou où ira le nouveau document. */
async function drawInfo(item: Item | undefined, name: string): Promise<void> {
  const box = $("#info");
  const dir = await files.dataDir();
  const column = (label: string, value: string) => { const d = document.createElement("div"); d.append(span("", label), span("", value)); d.title = value; return d; };
  if (item?.ext) {
    box.replaceChildren(
      column("Extension", `${item.ext.name} ${item.ext.version}`),
      column("Dossier", path.join(dir, item.ext.id))
    );
    return;
  }
  if (!item?.tool) { box.textContent = ""; return; }
  const folder = platform.kind === "web" ? "dans ce navigateur" : path.join(dir, alias(item.tool));
  box.replaceChildren(
    item.file ? column("Modifier avec", item.tool.name) : column("Nouveau", name || "nom automatique"),
    column("Dossier", item.file ? item.where! : folder)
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
  if (cmd.type === "help") { say(help()); clear(); animate("wave"); }
  else if (cmd.type === "open") { clear(); await pickAndOpen(); }
  else if (cmd.type === "folder") { clear(); await openFolder(); }
  else if (cmd.type === "tool") await create(tools.find(t => t.id === cmd.tool)!, cmd.name);
  else if (item?.ext) await runExtension(item.ext);
  else if (item?.file) await openFile(item.file);
  else if (item?.tool) await create(item.tool);
}

function keyboard(e: KeyboardEvent): void {
  if (document.querySelector(".fx-back")) return; // une fenêtre modale est ouverte
  const field = input();
  const mod = e.ctrlKey || e.metaKey;
  const item = shown[index];
  if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); void pickAndOpen(); return; }
  // Ctrl+Entrée : la même chose, dans VS Code.
  if (mod && e.key === "Enter" && item) {
    e.preventDefault();
    const id = item.ext?.id ?? (item.tool && alias(item.tool));
    if (item.file) void openInCode(item.file);
    else if (id && extensions.some(x => x.id === id)) void folderOf(id).then(openInCode);
    return;
  }
  if (mod || e.altKey) return;
  const templates = item?.ext ? extActions(item.ext) : item && !item.file ? item.tool?.templates : undefined;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (shown.length) select((index + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
  } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && templates && field.selectionStart === field.value.length) {
    e.preventDefault();
    const id = item!.ext ? item!.key : item!.tool!.id;
    chosen.set(id, ((chosen.get(id) ?? 0) + (e.key === "ArrowRight" ? 1 : -1) + templates.length) % templates.length);
    draw();
  } else if (e.key === "Enter") { e.preventDefault(); void run(); }
  else if (e.key === "Tab" && field.value && !e.shiftKey) { e.preventDefault(); field.value = complete(field.value, ready()); render(); }
  else if (e.key === "Escape") { e.preventDefault(); field.value = ""; say(""); render(); }
  else if (e.key === "Delete" && !field.value && item?.file) { e.preventDefault(); removeRecent(item.file); render(); }
  else if (e.target !== field && e.key.length === 1) field.focus();
}

async function main(): Promise<void> {
  void win.fit(640, 560);
  tools = await listTools();
  extensions = await fetch("extensions.json").then(r => (r.ok ? r.json() : [])).catch(() => []);
  render();
  input().focus();
  input().addEventListener("input", () => { index = 0; shown = []; say(""); render(); });
  addEventListener("keydown", keyboard);
  $("#mascot").addEventListener("click", e => { e.preventDefault(); animate("wave", 1500); });
  addEventListener("storage", e => { if (e.key === "fabric.recent") render(); });
  addEventListener("focus", () => { render(); input().focus(); });

  files.onDrop(
    dropped => void (async () => { for (const p of dropped) await openFile(p); })(),
    on => document.body.classList.toggle("drop", on)
  );
  if (platform.notice) {
    const note = $("#notice");
    note.textContent = platform.notice;
    note.hidden = false;
  }

  // Une seule fois : le lanceur est rechargé à chaque retour d'un outil.
  if (sessionStorage.getItem("fabric.started")) return;
  sessionStorage.setItem("fabric.started", "1");
  for (const f of await files.startup()) await openFile(f);
}

main().catch(e => {
  console.error(e);
  ui.alertBox("Fabric n'a pas pu démarrer", String((e as Error).message ?? e));
});
