import {
  listTools, openTool, toolForFile, recentFiles, removeRecent, openDialog, files, platform, ui, path, fs,
  type ToolManifest
} from "../sdk/index.ts";

/**
 * Hub de Fabric : à gauche l'index des outils installés (dist/tools.json) et leurs actions, à droite les fichiers
 * récents. Chaque fichier ouvert (liste, bouton, glisser-déposer, argument de lancement) est confié à l'outil qui le
 * prend en charge. Tout se fait au clavier.
 */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

let tools: ToolManifest[] = [];
/** Actions numérotées (touches 1 à 9). */
let actions: (() => void)[] = [];

async function openFile(file: string): Promise<void> {
  const tool = toolForFile(tools, file);
  if (!tool || tool.preview) {
    ui.toast(`Aucun outil installé n'ouvre « ${path.basename(file)} ».`, { kind: "warn" });
    return;
  }
  if (!(await fs.exists(file))) {
    const r = await ui.choose({
      title: "Fichier introuvable",
      message: `${file}\n\nIl a peut-être été déplacé ou supprimé.`,
      buttons: [{ id: "forget", label: "Retirer de la liste" }, { id: "ok", label: "OK", primary: true }]
    });
    if (r === "forget") { removeRecent(file); renderRecent(); }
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
  const nav = $("#tools");
  nav.innerHTML = "";
  actions = [];
  for (const t of tools) {
    const box = document.createElement("section");
    box.className = "tool";
    box.style.setProperty("--c", t.color);
    box.innerHTML = `<header><h2>${esc(t.name)}</h2><small>${esc(t.fileTypes.map(f => f.suffix).join(" "))}</small></header>
      <p>${esc(t.preview ? "En préparation." : t.summary ?? t.description)}</p>`;
    for (const a of t.actions) {
      const b = document.createElement("button");
      b.className = "act";
      b.disabled = !!t.preview;
      const run = () => void openTool(t, { action: a.id }).catch(e => ui.toast(String(e), { kind: "error" }));
      let key = "";
      if (!t.preview && actions.length < 9) { actions.push(run); key = `<kbd>${actions.length}</kbd>`; }
      b.innerHTML = `<span>${esc(a.label)}</span>${key}`;
      b.onclick = run;
      box.append(b);
    }
    nav.append(box);
  }
}

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const DAY_YEAR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });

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

const rows = () => [...document.querySelectorAll<HTMLButtonElement>("#recent .go")];

function renderRecent(): void {
  const list = $("#recent");
  const focused = rows().indexOf(document.activeElement as HTMLButtonElement);
  const q = $<HTMLInputElement>("#filter").value.trim().toLowerCase();
  const all = recentFiles();
  const items = all.filter(r => !q || `${r.where ?? ""} ${r.path}`.toLowerCase().includes(q));
  list.innerHTML = "";
  if (!items.length) {
    list.innerHTML = `<li class="empty">${all.length
      ? "Aucun fichier récent ne correspond à ce filtre."
      : "Aucun fichier pour l'instant. Crée un document dans la colonne de gauche, ouvre un fichier avec Ctrl+O, ou glisse-le dans cette fenêtre."}</li>`;
  }
  for (const r of items) {
    const tool = tools.find(t => t.id === r.tool);
    const li = document.createElement("li");
    li.className = "row";
    li.style.setProperty("--c", tool?.color ?? "#9CA3AF");
    const where = r.where ?? path.dirname(r.path);
    const full = r.path.startsWith("web:") ? `${where} — ${path.basename(r.path)}` : r.path;
    li.innerHTML = `<button class="go" title="${esc(full)}">
        <span class="name">${esc(path.basename(r.path))}</span>
        <span class="dir"><bdi>${esc(where)}</bdi></span>
        <span class="app">${esc(tool?.name ?? r.tool)}</span>
        <span class="when">${when(r.at)}</span>
      </button><button class="x" title="Retirer de la liste (Suppr)" aria-label="Retirer de la liste" tabindex="-1">✕</button>`;
    const go = li.querySelector<HTMLButtonElement>(".go")!;
    go.onclick = () => void openFile(r.path);
    go.dataset.path = r.path;
    li.querySelector<HTMLButtonElement>(".x")!.onclick = () => { removeRecent(r.path); renderRecent(); };
    list.append(li);
  }
  $("#count").textContent = q ? `${items.length} / ${all.length}` : `${all.length} fichier${all.length > 1 ? "s" : ""}`;
  if (focused >= 0) rows()[Math.min(focused, rows().length - 1)]?.focus();
}

function keyboard(e: KeyboardEvent): void {
  if (document.querySelector(".fx-back")) return; // une fenêtre modale est ouverte
  const input = $<HTMLInputElement>("#filter");
  const typing = e.target === input;
  const mod = e.ctrlKey || e.metaKey;
  const list = rows(), i = list.indexOf(document.activeElement as HTMLButtonElement);
  if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); void pickAndOpen(); }
  else if ((mod && e.key.toLowerCase() === "k") || (!typing && e.key === "/")) { e.preventDefault(); input.select(); input.focus(); }
  else if (mod || e.altKey) return;
  else if (e.key === "ArrowDown") { e.preventDefault(); list[Math.min(i + 1, list.length - 1)]?.focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); if (i <= 0) input.focus(); else list[i - 1]!.focus(); }
  else if (typing && e.key === "Enter") list[0]?.click();
  else if (typing && e.key === "Escape") { input.value = ""; renderRecent(); }
  else if (!typing && e.key === "Delete" && i >= 0) { removeRecent(list[i]!.dataset.path!); renderRecent(); }
  else if (!typing && /^[1-9]$/.test(e.key)) actions[Number(e.key) - 1]?.();
}

async function main(): Promise<void> {
  tools = await listTools();
  renderTools();
  renderRecent();
  rows()[0]?.focus();
  $("#open").onclick = () => void pickAndOpen();
  $("#filter").addEventListener("input", renderRecent);
  addEventListener("keydown", keyboard);
  // Les fenêtres d'outils ajoutent leurs fichiers aux récents (même localStorage) : le hub suit.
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
