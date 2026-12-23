/**
 * Ctrl+K dans un outil : aller à un autre document sans repasser par le lanceur. On tape un nom ou des mots du
 * contenu ; sans rien taper, les derniers fichiers, les outils et quelques commandes. Chargé sur chaque page par
 * scripts/build.mjs : il ne connaît pas le document ouvert et passe par « fabric:go » (window.ts) pour naviguer.
 * Ne pas importer window.ts ni tools.ts ici : leurs raccourcis seraient posés une seconde fois, sans la garde du document.
 */

import { Contents, scan, stem, type Found } from "./find.ts";
import * as path from "./path.ts";
import { platform } from "./platform/index.ts";
import { byLastUse, listTools, recentFiles, toolForFile, toolUrl, type ToolManifest } from "./registry.ts";
import { appRoot } from "./root.ts";
import { matches } from "./text.ts";
import { openVersions } from "./versions-view.ts";
import type { GoRequest } from "./window.ts";

const CSS = `
.fx-palette{--t-bg:#fff;--t-fg:#17171a;--t-mut:#73737a;--t-line:#e7e7e4;--t-hover:#f0f0ee;--t-sel:#b4472f;
  width:min(620px,calc(100vw - 32px));max-height:min(520px,calc(100vh - 96px));margin:12vh auto auto;padding:0;border:0;border-radius:12px;
  background:var(--t-bg);color:var(--t-fg);box-shadow:0 12px 40px rgba(0,0,0,.28);font:13px/1.45 var(--mono,Consolas,monospace);overflow:hidden}
:root[data-theme=dark] .fx-palette{--t-bg:#161618;--t-fg:#e8e8e6;--t-mut:#8b8b92;--t-line:#27272b;--t-hover:#222225;--t-sel:#d97c66}
.fx-palette[open]{display:flex;flex-direction:column}
.fx-palette::backdrop{background:rgba(10,10,12,.32)}
.fx-palette input{font:inherit;color:inherit;background:none;border:0;border-bottom:1px solid var(--t-line);border-radius:0;outline:none;padding:14px 16px;margin:0}
.fx-palette ul{list-style:none;margin:0;padding:6px;overflow:auto;min-height:0}
.fx-palette .p-group{padding:8px 10px 2px;color:var(--t-mut);font-size:11px}
.fx-palette [role=option]{display:flex;gap:12px;align-items:baseline;padding:4px 10px;border-radius:8px;cursor:pointer;white-space:nowrap}
.fx-palette [role=option] b{font-weight:400;flex:none;max-width:60%;overflow:hidden;text-overflow:ellipsis}
.fx-palette [role=option] span{flex:1;min-width:0;color:var(--t-mut);font-size:11px;overflow:hidden;text-overflow:ellipsis}
.fx-palette [aria-selected=true]{background:var(--t-hover)}
.fx-palette [aria-selected=true] b{color:var(--t-sel);font-weight:600}
.fx-palette footer{padding:8px 16px;border-top:1px solid var(--t-line);color:var(--t-mut);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fx-palette p{margin:0;padding:10px;color:var(--t-mut)}
`;

interface Item { group: string; name: string; detail: string; run: (beside: boolean) => unknown }

let dialog: HTMLDialogElement | null = null;
let field: HTMLInputElement, listing: HTMLUListElement;
let tools: ToolManifest[] = [];
let found: Found[] = [];
let root = "";
let items: Item[] = [], index = 0;
let inside: Item[] = [], insideFor = "";
let listed: Promise<void> = Promise.resolve(), scanned = listed;
let timer: ReturnType<typeof setTimeout> | undefined;
const contents = new Contents(platform.fs);

const current = () => new URLSearchParams(location.search).get("file") ?? "";
const go = (detail: GoRequest) => dispatchEvent(new CustomEvent("fabric:go", { detail }));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function openFile(file: string, beside: boolean): void {
  const tool = toolForFile(tools, file);
  if (tool) go({ url: toolUrl(tool, { file }).href, size: tool.window, beside });
}

/** Outil à fichier unique : son fichier, créé la première fois. */
async function openSingle(t: ToolManifest, beside: boolean): Promise<void> {
  const file = path.join(root, t.id.split("-")[0]!, `${t.single}${t.fileTypes[0]!.suffix}`);
  const there = platform.kind === "desktop" && await platform.fs.exists(file);
  go({ url: toolUrl(t, there ? { file } : { action: "new", name: t.single }).href, size: t.window, beside });
}

const fileItem = (group: string, file: string, detail: string): Item => ({ group, name: stem(file), detail, run: beside => openFile(file, beside) });
/** Emplacement court : relatif à `data/` quand c'est possible. */
const place = (file: string) => {
  const dir = path.dirname(file);
  return root && dir.toLowerCase().startsWith(root.toLowerCase()) ? dir.slice(root.length + 1).replaceAll("\\", "/") : platform.files.location(file);
};

function commands(): Item[] {
  const file = current();
  return [
    ...(file && platform.kind === "desktop" ? [{ group: "commandes", name: "versions de ce document", detail: "comparer, restaurer", run: () => openVersions(file, (target, copy) => { if (copy) openFile(target, true); }) }] : []),
    { group: "commandes", name: "tâches et semaine", detail: "Ctrl+Espace", run: () => dispatchEvent(new CustomEvent("fabric:tasks")) },
    { group: "commandes", name: "retour au lanceur", detail: "Alt+Origine", run: beside => go({ url: appRoot().href, beside }) }
  ];
}

function compute(): Item[] {
  const line = field.value.trim(), here = current();
  const recents = recentFiles().filter(r => !same(r.path, here) && toolForFile(tools, r.path));
  const toolItems = byLastUse(tools.filter(t => !t.preview)).map((t): Item => (t.single
    ? { group: "outils", name: t.name, detail: t.summary ?? "", run: beside => openSingle(t, beside) }
    : { group: "outils", name: `nouveau : ${t.name}`, detail: t.summary ?? "", run: beside => go({ url: toolUrl(t, { action: "new" }).href, size: t.window, beside }) }));
  if (!line) return [...recents.slice(0, 7).map(r => fileItem("récents", r.path, place(r.path))), ...commands(), ...toolItems];
  const seen = new Set<string>();
  const byName = [...recents.map(r => r.path), ...found.filter(f => !f.dir).map(f => f.path)].filter(p => {
    const k = p.toLowerCase();
    if (seen.has(k) || same(p, here) || !toolForFile(tools, p) || !matches(`${place(p)} ${stem(p)}`, line)) return false;
    seen.add(k);
    return true;
  });
  const extra = insideFor === line ? inside : [];
  return [
    ...byName.slice(0, 30).map(p => fileItem("documents", p, place(p))),
    ...commands().filter(c => matches(`${c.name} ${c.detail}`, line)),
    ...toolItems.filter(t => matches(t.name, line)),
    ...extra
  ];
}

function draw(): void {
  items = compute();
  index = Math.max(0, Math.min(index, items.length - 1));
  listing.replaceChildren();
  items.forEach((it, i) => {
    if (it.group !== items[i - 1]?.group) {
      const g = document.createElement("li");
      g.className = "p-group";
      g.setAttribute("role", "presentation");
      g.textContent = it.group;
      listing.append(g);
    }
    const li = document.createElement("li"), b = document.createElement("b"), s = document.createElement("span");
    li.id = `fx-p-${i}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === index));
    b.textContent = it.name;
    s.textContent = it.detail;
    s.title = it.detail;
    li.append(b, s);
    li.onclick = e => run(i, e.shiftKey);
    listing.append(li);
  });
  if (!items.length) { const p = document.createElement("p"); p.textContent = "Rien ne correspond."; listing.append(p); }
  field.setAttribute("aria-activedescendant", items.length ? `fx-p-${index}` : "");
  listing.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}

function run(i: number, beside: boolean): void {
  const it = items[i];
  if (!it) return;
  dialog!.close();
  void it.run(beside);
}

function typed(): void {
  index = 0;
  draw();
  clearTimeout(timer);
  const line = field.value.trim();
  if (line.length < 3 || platform.kind !== "desktop") return;
  timer = setTimeout(async () => {
    const hits = await contents.search(found.filter(f => !f.dir).map(f => f.path), line).catch(() => []);
    if (field.value.trim() !== line) return;
    inside = hits.map(h => fileItem("dans le texte", h.file, h.line));
    insideFor = line;
    draw();
  }, 150);
}

function build(): HTMLDialogElement {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const box = document.createElement("dialog");
  box.className = "fx-palette";
  box.setAttribute("aria-label", "Aller à un document");
  field = document.createElement("input");
  field.type = "text";
  field.placeholder = "Aller à… (nom ou mots du contenu)";
  field.spellcheck = false;
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-label", "Aller à un document");
  field.setAttribute("aria-controls", "fx-p-list");
  field.setAttribute("aria-expanded", "true");
  field.oninput = typed;
  listing = document.createElement("ul");
  listing.id = "fx-p-list";
  listing.setAttribute("role", "listbox");
  const foot = document.createElement("footer");
  foot.textContent = "↑↓ choisir · ↵ ouvrir · ⇧↵ dans une nouvelle fenêtre · échap fermer";
  box.append(field, listing, foot);
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel", "copy", "cut", "paste", "input"])
    box.addEventListener(type, e => e.stopPropagation());
  box.addEventListener("click", e => { if (e.target === box) box.close(); });
  document.body.append(box);
  return box;
}

async function open(): Promise<void> {
  if (!dialog?.isConnected) dialog = build();
  field.value = "";
  index = 0;
  // Le champ d'abord, les données ensuite : ce qu'on tape aussitôt ne doit pas partir dans le document.
  dialog.showModal();
  field.focus();
  if (tools.length) draw(); else listing.replaceChildren();
  listed = (async () => {
    tools = await listTools();
    root = await platform.files.dataDir().catch(() => "");
    if (dialog?.open) draw();
  })();
  scanned = listed.then(async () => {
    if (platform.kind !== "desktop") return;
    found = await scan(platform.fs, root).catch(() => found);
    if (dialog?.open) { if (field.value.trim()) typed(); else draw(); }
  });
  await scanned;
}

/** Entrée : attend la liste qui répond à ce qui est tapé (fichiers compris), au lieu d'ouvrir une ligne périmée. */
async function choose(beside: boolean): Promise<void> {
  const box = dialog!;
  await (field.value.trim() ? scanned : listed);
  if (box.open) run(index, beside);
}

if (location.pathname.includes("/tools/")) {
  addEventListener("keydown", e => {
    const shown = !!dialog?.open;
    const shortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
    // Une autre fenêtre modale (tâches, versions, question) garde le clavier.
    if (!shown && (!shortcut || document.querySelector("dialog[open],.fx-back"))) return;
    e.stopImmediatePropagation();
    if (shortcut) { e.preventDefault(); if (shown) dialog!.close(); else if (!e.repeat) void open(); return; }
    if (e.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); dialog!.close(); }
    else if (e.key === "Enter") { e.preventDefault(); void choose(e.shiftKey); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
      e.preventDefault();
      index = (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      draw();
    } else if ((e.ctrlKey || e.metaKey) && ["s", "o", "p", "n", "w"].includes(e.key.toLowerCase())) e.preventDefault();
  }, true);
  addEventListener("keyup", e => { if (dialog?.open) e.stopImmediatePropagation(); }, true);
}
