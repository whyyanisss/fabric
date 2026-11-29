import {
  listTools, openTool, toolForFile, recentFiles, removeRecent, openDialog, files, platform, ui, path, fs,
  type ToolManifest
} from "../sdk/index.ts";

/**
 * Lanceur de Fabric, disposé comme un éditeur : à gauche les outils installés (dist/tools.json) et leurs actions, au
 * centre les fichiers récents, à droite le fichier sélectionné. Chaque fichier ouvert (liste, bouton, glisser-déposer,
 * argument de lancement) est confié à l'outil qui le prend en charge. Tout se fait au clavier.
 */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

let tools: ToolManifest[] = [];
/** Actions numérotées (touches 1 à 9). */
let actions: (() => void)[] = [];
let selected: string | null = null;

async function openFile(file: string): Promise<void> {
  const tool = toolForFile(tools, file);
  if (!tool || tool.preview) {
    ui.toast(`Aucun outil installé n'ouvre « ${path.basename(file)} ».`, { kind: "warn" });
    return;
  }
  if (!(await fs.exists(file))) {
    const r = await ui.choose({
      title: "Fichier introuvable",
      message: `${path.basename(file)}\n\nIl a peut-être été déplacé ou supprimé.`,
      buttons: [{ id: "forget", label: "Retirer de la liste" }, { id: "ok", label: "OK", primary: true }]
    });
    if (r === "forget") forget(file);
    return;
  }
  try { await openTool(tool, { file }); }
  catch (e) { ui.toast(`Impossible d'ouvrir ${tool.name} : ${(e as Error).message}`, { kind: "error" }); }
}

async function pickAndOpen(): Promise<void> {
  const filters = tools.filter(t => !t.preview).flatMap(t => t.fileTypes.map(f => ({
    name: `${f.label} (*${f.suffix})`,
    // Le sélecteur de fichiers ne connaît que la dernière extension (`.spec.json` → `json`).
    extensions: [f.suffix.split(".").pop()!]
  })));
  const picked = await openDialog({ multiple: true, filters });
  for (const f of picked ?? []) await openFile(f);
}

function renderTools(): void {
  const nav = $("#panel");
  nav.innerHTML = "";
  actions = [];
  for (const t of tools) {
    const box = document.createElement("section");
    box.className = "tool-box";
    box.style.setProperty("--c", t.color);
    box.innerHTML = `<h3>${esc(t.name)}</h3><p>${esc(t.preview ? "En préparation." : t.summary ?? t.description)}</p><div class="acts"></div>
      <span class="types">${esc(t.fileTypes.map(f => f.suffix).join(" "))} · v${esc(t.version)}</span>`;
    for (const a of t.actions) {
      const b = document.createElement("button");
      b.className = "act";
      b.disabled = !!t.preview;
      const run = () => void openTool(t, { action: a.id }).catch(e => ui.toast(String(e), { kind: "error" }));
      let key = "";
      if (!t.preview && actions.length < 9) { actions.push(run); key = `<kbd>${actions.length}</kbd>`; }
      b.innerHTML = `<span>${esc(a.label)}</span>${key}`;
      b.onclick = run;
      box.querySelector(".acts")!.append(b);
    }
    nav.append(box);
  }
}

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const DAY_YEAR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const FULL = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

/** « à l'instant », « 12 min », « 3 h », « hier », « 4 nov. ». */
function when(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `${min} min`;
  const d = new Date(at), today = new Date(now);
  if (d.toDateString() === today.toDateString()) return `${Math.floor(min / 60)} h`;
  if (d.toDateString() === new Date(now - 86_400_000).toDateString()) return "hier";
  return (d.getFullYear() === today.getFullYear() ? DAY : DAY_YEAR).format(d);
}

const rows = () => [...document.querySelectorAll<HTMLButtonElement>("#recent .row")];

function forget(file: string): void {
  const list = rows(), i = list.findIndex(r => r.dataset.path === file);
  if (file === selected) selected = list[i + 1]?.dataset.path ?? list[i - 1]?.dataset.path ?? null;
  removeRecent(file);
  renderRecent();
}

function renderRecent(): void {
  const list = $("#recent");
  const hadFocus = list.contains(document.activeElement);
  const q = $<HTMLInputElement>("#filter").value.trim().toLowerCase();
  const all = recentFiles();
  const items = all.filter(r => !q || `${r.where ?? ""} ${r.path}`.toLowerCase().includes(q));
  if (!items.some(r => r.path === selected)) selected = items[0]?.path ?? null;
  list.innerHTML = items.length ? "" : `<li class="empty">${all.length
    ? "Aucun fichier récent ne correspond à ce filtre."
    : "Aucun fichier pour l'instant. Crée un document dans la colonne de gauche, ouvre un fichier avec Ctrl+O, ou glisse-le dans cette fenêtre."}</li>`;
  for (const r of items) {
    const tool = tools.find(t => t.id === r.tool);
    const where = r.where ?? path.dirname(r.path);
    const li = document.createElement("li");
    li.innerHTML = `<button class="row" title="${esc(r.path.startsWith("web:") ? `${where} — ${path.basename(r.path)}` : r.path)}">
        <span class="name">${esc(path.basename(r.path))}</span>
        <span class="dir"><bdi>${esc(where)}</bdi></span>
        <span class="app">${esc(tool?.name ?? r.tool)}</span>
        <span class="when">${when(r.at)}</span>
      </button>`;
    const row = li.querySelector<HTMLButtonElement>(".row")!;
    row.style.setProperty("--c", tool?.color ?? "#9CA3AF");
    row.dataset.path = r.path;
    row.setAttribute("aria-selected", String(r.path === selected));
    row.onfocus = () => select(r.path);
    row.onclick = e => { select(r.path); if (e.detail === 0) void openFile(r.path); };
    row.ondblclick = () => void openFile(r.path);
    list.append(li);
  }
  $("#count").textContent = q ? `Fichiers récents · ${items.length} sur ${all.length}` : `Fichiers récents · ${all.length}`;
  if (hadFocus) rows().find(r => r.dataset.path === selected)?.focus();
  renderDetails();
}

function select(file: string): void {
  if (file === selected) return;
  selected = file;
  for (const r of rows()) r.setAttribute("aria-selected", String(r.dataset.path === file));
  renderDetails();
}

function renderDetails(): void {
  const box = $("#props");
  const r = recentFiles().find(x => x.path === selected);
  if (!r) {
    box.innerHTML = `<section><h3>Fichier</h3><p class="none">Aucun fichier sélectionné.</p></section>`;
    return;
  }
  const tool = tools.find(t => t.id === r.tool);
  box.innerHTML = `<section><h3>Fichier</h3>
      <dl><dt>Nom</dt><dd>${esc(path.basename(r.path))}</dd><dt>Dossier</dt><dd>${esc(r.where ?? path.dirname(r.path))}</dd>
      <dt>Outil</dt><dd>${esc(tool?.name ?? r.tool)}</dd><dt>Ouvert</dt><dd>${FULL.format(r.at)}</dd></dl>
      <div class="acts"><button class="p" data-do="open">Ouvrir</button><button data-do="forget">Retirer de la liste</button></div></section>`;
  box.querySelector<HTMLButtonElement>("[data-do=open]")!.onclick = () => void openFile(r.path);
  box.querySelector<HTMLButtonElement>("[data-do=forget]")!.onclick = () => forget(r.path);
}

function keyboard(e: KeyboardEvent): void {
  if (document.querySelector(".fx-back")) return; // une fenêtre modale est ouverte
  const input = $<HTMLInputElement>("#filter");
  const typing = e.target === input;
  const mod = e.ctrlKey || e.metaKey;
  const list = rows(), i = list.findIndex(r => r.dataset.path === selected);
  const focused = list.includes(document.activeElement as HTMLButtonElement);
  if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); void pickAndOpen(); }
  else if ((mod && e.key.toLowerCase() === "k") || (!typing && e.key === "/")) { e.preventDefault(); input.select(); input.focus(); }
  else if (mod || e.altKey) return;
  else if (e.key === "ArrowDown") { e.preventDefault(); list[focused ? Math.min(i + 1, list.length - 1) : Math.max(i, 0)]?.focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); if (i <= 0) input.focus(); else list[i - 1]!.focus(); }
  else if (typing && e.key === "Enter") { if (selected) void openFile(selected); }
  else if (typing && e.key === "Escape") { input.value = ""; renderRecent(); }
  else if (!typing && e.key === "Delete" && selected) forget(selected);
  else if (!typing && /^[1-9]$/.test(e.key)) actions[Number(e.key) - 1]?.();
}

async function main(): Promise<void> {
  tools = await listTools();
  renderTools();
  renderRecent();
  rows()[0]?.focus();
  $("#where").textContent = platform.kind === "web" ? "version web" : "application";
  $("#open").onclick = () => void pickAndOpen();
  $("#filter").addEventListener("input", renderRecent);
  addEventListener("keydown", keyboard);
  // Les fenêtres d'outils ajoutent leurs fichiers aux récents (même localStorage) : le lanceur suit.
  addEventListener("storage", e => { if (e.key === "fabric.recent") renderRecent(); });
  addEventListener("focus", renderRecent);

  files.onDrop(
    dropped => void (async () => { for (const p of dropped) await openFile(p); })(),
    on => document.body.classList.toggle("drop", on)
  );
  if (platform.notice) {
    const note = $("#notice");
    note.textContent = platform.notice;
    note.hidden = false;
  }

  for (const f of await files.startup()) await openFile(f);
}

main().catch(e => {
  console.error(e);
  ui.alertBox("Fabric n'a pas pu démarrer", String((e as Error).message ?? e));
});
