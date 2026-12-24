/**
 * Ctrl+K dans un outil : aller à un autre document sans repasser par le lanceur. On tape un nom ou des mots du
 * contenu, un titre ou une figure de n'importe quel cours, un calcul ou « tâche … » ; sans rien taper, les documents du même dossier, les derniers fichiers, les outils et quelques commandes. Le
 * dossier du document ouvert passe toujours en premier. À droite, l'aperçu du document choisi (thumbnail.ts). Chargé sur chaque page par
 * scripts/build.mjs : il ne connaît pas le document ouvert et passe par « fabric:go » (window.ts) pour naviguer.
 * Ne pas importer window.ts ni tools.ts ici : leurs raccourcis seraient posés une seconde fois, sans la garde du document.
 */

import { Contents, onlyNamed, pointersNamed, scan, splitNear, stem, trail, type Found } from "./find.ts";
import { carry } from "./handoff.ts";
import { settle } from "./motion.ts";
import { distinct, isPdf, type Hit, load as loadPdf, search as searchPdf } from "./pdf-index.ts";
import { tail } from "./lead.ts";
import { situation, type Situation } from "./now-view.ts";
import * as path from "./path.ts";
import { Places, type Place } from "./places.ts";
import { platform } from "./platform/index.ts";
import { quick } from "./quick.ts";
import { byLastUse, listTools, recentFiles, toolForFile, toolUrl, type ToolManifest } from "./registry.ts";
import { appRoot } from "./root.ts";
import { step, type Dir } from "./spatial.ts";
import * as taskStore from "./tasks-store.ts";
import { fold, matches } from "./text.ts";
import { preview, type Preview } from "./thumbnail.ts";
import { hop } from "./trail.ts";
import { dayLabel, openVersions } from "./versions-view.ts";
import { parse as parsePlan } from "./week-plan.ts";
import type { GoRequest } from "./window.ts";

const CSS = `
.fx-palette{--t-bg:#fcfcfb;--t-fg:#17171a;--t-mut:#73737a;--t-dim:#8f8f96;--t-line:#e7e7e4;--t-grid:#efefed;--t-hover:#f0f0ee;--t-sel:#b4472f;--t-label:#9a6414;--t-op:#1a7a3c;--t-params:#2457b8;
  --t-title:"Inter","Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;
  width:min(940px,calc(100vw - 32px));height:min(560px,calc(100vh - 64px));margin:max(32px,calc((100vh - 640px)/2)) auto auto;padding:0;border:1px solid var(--t-line);border-radius:18px;
  background:var(--t-bg);color:var(--t-mut);box-shadow:0 14px 40px rgba(20,20,30,.24);font:13px/22px var(--mono,Consolas,monospace);overflow:hidden}
:root[data-theme=dark] .fx-palette{--t-bg:#111113;--t-fg:#e8e8e6;--t-mut:#8b8b92;--t-dim:#77777e;--t-line:#27272b;--t-grid:#19191c;--t-hover:#222225;--t-sel:#d97c66;--t-label:#e0a458;--t-op:#6cc986;--t-params:#7fa7f5}
.fx-palette[open]{display:grid;grid-template:51px minmax(0,1fr)/minmax(0,1fr) minmax(0,1fr)}
.fx-palette::backdrop{background:rgba(10,10,12,.32)}
.fx-palette input{grid-column:1/-1;font:400 16px var(--t-title);color:var(--t-fg);caret-color:var(--t-sel);background:none;border:0;border-bottom:1px solid var(--t-line);border-radius:0;outline:none;padding:0 20px;margin:0}
.fx-palette input::placeholder{color:var(--t-dim)}
.fx-palette ul{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));grid-auto-rows:max-content;align-content:start;list-style:none;margin:0;padding:8px 6px;overflow:hidden auto;min-height:0;scrollbar-width:thin}
.fx-palette ul>*{grid-column:1/-1}
.fx-palette .p-group{padding:12px 12px 2px;color:var(--t-dim);font-size:11px}
.fx-palette .p-group:first-child{padding-top:0}
.fx-palette .p-group b{font-weight:600;color:var(--t-fg)}
.fx-palette [role=option]{display:flex;gap:1ch;padding:2px 12px;border-radius:9px;cursor:pointer;white-space:nowrap}
.fx-palette [role=option]::before{content:"·";flex:none;color:var(--t-dim)}
.fx-palette [role=option] b{font-weight:400;color:var(--t-fg);flex:none;max-width:70%;overflow:hidden;text-overflow:ellipsis}
.fx-palette [role=option] span{flex:1;min-width:0;font-size:11px;text-align:right;overflow:hidden;text-overflow:ellipsis}
.fx-palette [aria-selected=true]::before{content:"❯"}
.fx-palette [aria-selected=true]::before,.fx-palette [aria-selected=true] b{color:var(--t-sel);font-weight:600}
.fx-palette ul>.p-tile{flex-direction:column;justify-content:center;gap:0;margin:3px;padding:8px 11px;min-height:46px;border:1px solid var(--t-line);line-height:18px}
.fx-palette .p-tile::before{content:none}
.fx-palette .p-tile b{max-width:100%;white-space:normal}
.fx-palette .p-tile span{flex:none;text-align:left}
.fx-palette .p-tile svg{display:block;width:20px;height:20px;margin-bottom:5px;stroke:currentColor}
.fx-palette .p-tile svg [fill="#fff"]{fill:var(--t-bg)}
.fx-palette .p-tile[aria-selected=true]{border-color:var(--t-sel)}
.fx-palette .p-tile[aria-selected=true] svg{color:var(--t-sel)}
.fx-palette .p-tile[aria-selected=true] svg [fill="#fff"]{fill:var(--t-hover)}
.fx-palette .p-3{grid-column:span 2}.fx-palette .p-2{grid-column:span 3}
.fx-palette [role=option].p-goes>b::after{content:" →";color:var(--t-sel);font-weight:400}
.fx-palette p{margin:0;padding:2px 12px}
.fx-palette .p-view{min-width:0;min-height:0;display:flex;flex-direction:column;border-left:1px solid var(--t-line);
  background:linear-gradient(var(--t-grid) 1px,transparent 1px) 0 -1px/13px 13px,linear-gradient(90deg,var(--t-grid) 1px,transparent 1px) -1px 0/13px 13px}
.fx-palette .p-sheet{flex:1;min-height:0;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;padding:20px 24px 12px}
.fx-palette .p-sheet>img{display:block;max-width:100%;max-height:100%;min-width:0;min-height:0;border-radius:3px;box-shadow:0 0 0 1px var(--t-line),0 8px 24px rgba(20,20,30,.16)}
.fx-palette .p-code{justify-self:stretch;max-height:100%;overflow:hidden;margin:0;padding:12px 14px;border-radius:9px;background:var(--t-bg);box-shadow:0 0 0 1px var(--t-line);font:11px/17px var(--mono,Consolas,monospace);color:var(--t-fg);white-space:pre;tab-size:4}
.fx-palette .k-label{color:var(--t-label)}.fx-palette .k-op{color:var(--t-op)}.fx-palette .k-params{color:var(--t-params)}.fx-palette .k-comment{color:var(--t-mut)}
.fx-palette .p-code mark{display:block;margin:0 -14px;padding:0 14px;background:color-mix(in srgb,var(--t-sel) 18%,transparent);color:inherit}
.fx-palette .p-act{font:500 24px/1.3 var(--t-title);letter-spacing:-.02em;color:var(--t-fg)}
.fx-palette .p-to{padding:0 24px;color:var(--t-fg);overflow-wrap:anywhere;text-align:center}
.fx-palette .p-app svg{display:block;width:72px;height:72px}
.fx-palette .p-note{flex:none;display:flex;justify-content:space-between;gap:12px;height:38px;padding:0 24px 16px;font-size:11px;white-space:nowrap}
@media (max-width:720px){.fx-palette[open]{grid-template-columns:minmax(0,1fr)}.fx-palette .p-view{display:none}}
`;

/**
 * `columns` : applications et commandes sont des cases, sur 2 ou 3 colonnes ; un document est une ligne. `detail` : court, à droite. `more` : le reste, en infobulle ; on peut aussi
 * le chercher. À droite de la liste : l'aperçu de `file`, ce que fera `tool` ou, pour une commande, le document ouvert.
 */
interface Item { columns?: 2 | 3; group: string; name: string; detail: string; more?: string; file?: string; tool?: ToolManifest; /** Dossier visé, pour un pointer. */ to?: string; /** Ce qu'on cherche dans l'aperçu, si ce n'est pas le texte tapé. */ look?: string; /** Page à montrer. */ page?: number; run: (beside: boolean) => unknown }

let dialog: HTMLDialogElement | null = null;
let field: HTMLInputElement, listing: HTMLUListElement, view: HTMLElement;
let tools: ToolManifest[] = [];
let found: Found[] = [];
let known = new Set<string>();
/** Fichiers derrière un pointer. */
let behind = new Map<string, Found>();
/** Fichiers du dossier du document ouvert, par nom ; il peut être hors de `data/`. */
let siblings: string[] = [];
let root = "";
let items: Item[] = [], index = 0;
let inside: Item[] = [], insideFor = "";
let listed: Promise<void> = Promise.resolve(), scanned = listed;
/** Titres et légendes de tous les cours. */
let spots = new Map<string, Place[]>();
const places = new Places(platform.fs);
/** Matières, pour leur page. */
let day: Situation | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const contents = new Contents(platform.fs);
/** Aperçu affiché ou en cours, et ceux déjà faits depuis l'ouverture. */
let viewing = "", viewTimer: ReturnType<typeof setTimeout> | undefined;
const previews = new Map<string, Promise<{ preview: Preview | null; at: number | null }>>();

const current = () => new URLSearchParams(location.search).get("file") ?? "";
const go = (detail: GoRequest) => dispatchEvent(new CustomEvent("fabric:go", { detail }));
/** Un même fichier peut être noté « C:/a » ou « C:\a » : une seule clé. */
const key = (p: string) => path.normalize(p).toLowerCase();
const same = (a: string, b: string) => key(a) === key(b);
const unique = (files: string[]) => [...new Map(files.map(f => [key(f), f])).values()];

function openFile(file: string, beside: boolean, at?: string, q?: string): void {
  const tool = toolForFile(tools, file);
  if (tool) go({ url: toolUrl(tool, { file, at, q }).href, size: tool.window, beside });
}

/** Outil à fichier unique : son fichier, créé la première fois. */
async function openSingle(t: ToolManifest, beside: boolean): Promise<void> {
  const file = path.join(root, t.id.split("-")[0]!, `${t.single}${t.fileTypes[0]!.suffix}`);
  const there = platform.kind === "desktop" && await platform.fs.exists(file);
  go({ url: toolUrl(t, there ? { file } : { action: "new", name: t.single }).href, size: t.window, beside });
}

const inData = (file: string) => !!root && key(file).startsWith(key(path.join(root, "x")).slice(0, -1));
/** Document à proposer : le fichier d'un outil à fichier unique (Tracfin, Elastic Search) s'ouvre déjà par l'application. */
const isDocument = (file: string) => { const t = toolForFile(tools, file); return !!t && !t.single && !gone(file); };
/** Fichier de `data/` disparu depuis (déplacé, supprimé) : les récents s'en souviennent encore. */
const gone = (file: string) => known.size > 0 && inData(file) && !known.has(key(file));
/** Dossier en clair, sans celui de l'outil : « spec/S1 » → « S1 ». */
const folder = (file: string) => {
  const f = behind.get(key(file));
  return f ? trail(f) : inData(file) ? place(file).split("/").slice(1).join(" / ") : path.basename(path.dirname(file));
};
/** À droite d'un document : son outil s'il n'est pas celui qui est ouvert, et son dossier. */
const about = (file: string, dir = folder(file)) => {
  const tool = toolForFile(tools, file);
  return [tool?.id === toolForFile(tools, current())?.id ? "" : tool?.name, dir].filter(Boolean).join(" · ");
};
const fileItem = (group: string, file: string, detail = about(file)): Item => ({ group, name: stem(file), detail, more: place(file), file, run: beside => openFile(file, beside) });
/** Une page d'un PDF de cours où le texte tapé a été trouvé. */
const pageItem = ({ file, page, line }: Hit, look: string): Item => ({ group: "dans les cours", name: line, detail: `p. ${page} · ${stem(file)}`, more: place(file), file, look, page, run: beside => openFile(file, beside, `p:${page}`, look) });
/** Emplacement court : relatif à `data/` quand c'est possible. */
const place = (file: string) => {
  const dir = path.dirname(path.normalize(file));
  return inData(file) ? dir.slice(path.normalize(root).length + 1).replaceAll("\\", "/") : platform.files.location(file);
};

/** Un pointer s'ouvre dans le lanceur, à l'intérieur du dossier visé. */
function pointerItem(f: Found): Item {
  const url = new URL(appRoot().href), parts = f.rel.split("/");
  url.searchParams.set("folder", f.rel);
  return { group: "pointer", name: parts.at(-1)!, detail: tail(f.path, parts.at(-1)!), more: f.path, to: f.path, run: beside => go({ url: url.href, beside }) };
}

function commands(): Item[] {
  const file = current();
  return [
    ...(file && platform.kind === "desktop" ? [{ columns: 3 as const, group: "commandes", name: "versions", detail: "", more: "comparer, restaurer ce document", run: () => openVersions(file, (target, copy) => { if (copy) openFile(target, true); }) }] : []),
    { columns: 3 as const, group: "commandes", name: "tâches", detail: "Ctrl Espace", more: "semaine", run: () => dispatchEvent(new CustomEvent("fabric:tasks")) },
    { columns: 3 as const, group: "commandes", name: "fabric", detail: "Alt Origine", more: "retour au lanceur", run: beside => go({ url: appRoot().href, beside }) }
  ];
}

/** Commandes de l'outil ouvert : il répond à « fabric:commands » en ajoutant les siennes. Demandées seulement quand on tape. */
function toolCommands(): Item[] {
  const list: { name: string; detail: string; run: () => void }[] = [];
  dispatchEvent(new CustomEvent("fabric:commands", { detail: list }));
  return list.map(c => ({ columns: 2, group: "actions sur ce document", ...c, detail: /^(Ctrl|Maj|Alt|Suppr|F\d|\?)/.test(c.detail) ? c.detail.replaceAll("+", " ") : "", more: c.detail }));
}

/** Fichiers du dossier du document ouvert. */
async function listSiblings(): Promise<string[]> {
  const here = current();
  if (!here || platform.kind !== "desktop") return [];
  const dir = path.dirname(here), list = await platform.fs.listDir(dir).catch(() => []);
  return list.filter(e => !e.dir && !e.name.startsWith(".")).map(e => path.join(dir, e.name))
    .sort((a, b) => stem(a).localeCompare(stem(b), "fr", { numeric: true, sensitivity: "base" }));
}

/** Un titre, une figure ou une page (« archi p12 ») ; dans le document ouvert, on y va sans le recharger. */
function spotItems(line: string): Item[] {
  const here = current(), words = fold(line).split(/\s+/).filter(Boolean), page = /^(.*?)\s*\bp(?:age|\.)?\s*(\d+)$/i.exec(line);
  const item = (file: string, name: string, n: number, at: string, look?: string): Item => ({ group: "endroits", name, detail: `${same(file, here) ? "ici" : stem(file)} · p. ${n}`, more: place(file), file, look, page: n,
    run: beside => { if (beside || !same(file, here)) openFile(file, beside, at); else { hop(); dispatchEvent(new CustomEvent("fabric:place", { detail: at })); } } });
  const files = [...spots.keys()].sort((a, b) => Number(same(b, here)) - Number(same(a, here)));
  if (page) {
    const n = +page[2]!, docs = page[1] ? files.filter(f => matches(`${place(f)} ${stem(f)}`, page[1]!)) : files.filter(f => same(f, here));
    if (n && docs.length) return docs.slice(0, 5).map(f => item(f, `page ${n}`, n, `p:${n}`, ""));
  }
  if (line.length < 2) return [];
  const out: Item[] = [];
  for (const f of files) for (const p of spots.get(f)!) {
    const text = fold(p.text);
    // Le nom du cours peut compléter la recherche, pas la remplir à lui seul.
    if (words.some(w => text.includes(w)) && matches(`${stem(f)} ${folder(f)} ${p.text}`, line)) out.push(item(f, p.text, p.page, p.at, p.text.replace(/^\S+ \d+( · |$)/, "")));
  }
  const exact = (i: Item) => Number(fold(i.name).startsWith(words[0]!));
  return out.sort((a, b) => exact(b) - exact(a)).slice(0, 12);
}

/** La page d'une matière, dès qu'on tape son nom. */
function subjectItems(line: string): Item[] {
  return (day?.subjects ?? []).filter(n => fold(n).startsWith(fold(line))).slice(0, 3).map((name): Item => {
    const url = new URL(appRoot().href);
    url.searchParams.set("subject", name);
    return { group: "matière", name, detail: "", run: beside => go({ url: url.href, beside }) };
  });
}

async function readDay(): Promise<void> {
  if (platform.kind !== "desktop") return;
  const plan = path.join(root, ".semaine.json");
  day = await situation(await taskStore.read().catch(() => []), (await platform.fs.exists(plan)) ? parsePlan(await platform.fs.readText(plan)) : { type: [], weeks: {} });
}

const hidden = (file: string, line: string) => { const f = behind.get(key(file)); return !!f && onlyNamed(f, line); };

function compute(): Item[] {
  const line = field.value.trim(), here = current();
  // Chaque document une fois : les derniers ouverts d'abord, puis ceux du dossier, puis le reste de `data/`.
  const seen = new Set<string>();
  const usable = (p: string) => {
    const k = key(p);
    if (seen.has(k) || same(p, here) || !isDocument(p)) return false;
    seen.add(k);
    return true;
  };
  const recents = recentFiles().map(r => r.path);
  const open = toolForFile(tools, here), nearby = `ce dossier${here && folder(here) ? `\n${folder(here)}` : ""}`;
  /* L'outil déjà ouvert n'est proposé que s'il peut créer un autre document. */
  const toolItems = byLastUse(tools.filter(t => !t.preview && !t.viewer && !(t.single && t.id === open?.id))).map((t): Item => (t.single
    ? { columns: 3, group: "applications", name: t.name, detail: "", more: t.summary, tool: t, run: beside => openSingle(t, beside) }
    : { columns: 3, group: "applications", name: t.name, detail: t.actions?.find(a => a.id === "new")?.label.toLowerCase() ?? "nouveau", more: t.summary, tool: t, run: beside => go({ url: toolUrl(t, { action: "new" }).href, size: t.window, beside }) }));
  if (!line) {
    const near = splitNear([...recents, ...siblings].filter(usable), here).near, far = splitNear(unique(recents).filter(isDocument), here).far;
    return [...near.slice(0, 8).map(p => fileItem(nearby, p, about(p, ""))), ...far.slice(0, near.length ? 5 : 7).map(p => fileItem("récents", p)), ...toolItems, ...commands()];
  }
  // Nommer un pointer le montre lui, pas ce qu'il contient.
  const all = [...recents, ...siblings, ...found.filter(f => !f.dir).map(f => f.path)].filter(p => !hidden(p, line) && usable(p));
  const { near, far } = splitNear(all.filter(p => matches(`${inData(p) ? place(p) : folder(p)} ${stem(p)}`, line)), here);
  // Déjà trouvé par son nom : pas une seconde fois pour son texte, l'aperçu montre l'endroit.
  const named = new Set([...near.slice(0, 30), ...far.slice(0, 30)].map(key));
  const extra = insideFor === line ? inside.filter(i => i.page || !named.has(key(i.file!))) : [];
  const now = quick(line).map((q): Item => ({ group: q.group, name: q.name, detail: q.detail, run: q.run }));
  return [
    ...now,
    ...pointersNamed(found, line).slice(0, 5).map(pointerItem),
    ...near.slice(0, 30).map(p => fileItem(nearby, p, about(p, ""))),
    ...far.slice(0, 30).map(p => fileItem("documents", p)),
    ...subjectItems(line),
    ...spotItems(line),
    ...toolCommands().filter(c => matches(`${c.name} ${c.detail} ${c.more ?? ""}`, line)),
    ...toolItems.filter(t => matches(`${t.name} ${t.detail} ${t.more ?? ""}`, line)),
    ...commands().filter(c => matches(`${c.name} ${c.detail} ${c.more ?? ""}`, line)),
    ...extra
  ];
}

function draw(): void {
  items = compute();
  index = Math.max(0, Math.min(index, items.length - 1));
  listing.replaceChildren();
  items.forEach((it, i) => {
    if (it.group !== items[i - 1]?.group) {
      const g = document.createElement("li"), [label, name] = it.group.split("\n");
      g.className = "p-group";
      g.setAttribute("role", "presentation");
      g.textContent = label!;
      if (name) { const strong = document.createElement("b"); strong.textContent = name; g.append(" · ", strong); }
      listing.append(g);
    }
    const li = document.createElement("li"), b = document.createElement("b"), s = document.createElement("span");
    li.id = `fx-p-${i}`;
    if (it.columns) li.className = `p-tile p-${it.columns}`;
    if (it.tool?.icon) li.innerHTML = it.tool.icon;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === index));
    b.textContent = it.name;
    s.textContent = it.detail;
    li.title = it.more ?? it.detail;
    li.append(b);
    if (it.to) li.classList.add("p-goes");
    // Une application : son icône et son nom ; ce qu'elle fera se lit à droite.
    if (it.detail && !it.tool) li.append(s);
    li.onclick = e => run(i, e.shiftKey);
    // Seul un vrai mouvement choisit : une liste qui défile sous la souris ne change rien.
    li.onpointermove = e => { if (i !== index && (e.movementX || e.movementY)) select(i); };
    listing.append(li);
  });
  if (!items.length) { const p = document.createElement("p"); p.textContent = "Aucun résultat"; listing.append(p); }
  field.setAttribute("aria-activedescendant", items.length ? `fx-p-${index}` : "");
  settle(listing);
  listing.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  look();
}

const ARROWS: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/** Change de ligne sans refaire la liste. */
function select(i: number): void {
  index = i;
  listing.querySelectorAll("[role=option]").forEach((li, n) => li.setAttribute("aria-selected", String(n === i)));
  field.setAttribute("aria-activedescendant", `fx-p-${i}`);
  settle(listing);
  look();
}

function el(tag: string, cls = "", ...content: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...content);
  return e;
}
const HOUR = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** Aperçu de la ligne choisie. L'ancien reste jusqu'à ce que le nouveau soit prêt : rien ne clignote en parcourant la liste. */
function look(): void {
  const it = items[index], line = field.value.trim(), here = current();
  const file = it?.file ?? (it && !it.tool && !it.to && it.columns ? here : ""), tool = file ? toolForFile(tools, file) : it?.tool;
  const query = it?.look ?? (it?.file && line.length >= 3 ? line : "");
  const page = it?.page ?? 0;
  const id = it ? [file, page, query, tool?.id, it.to, file ? "" : it.name].join("\n") : "";
  if (id === viewing) return;
  viewing = id;
  clearTimeout(viewTimer);
  const icon = () => { const app = el("div", "p-app"); app.innerHTML = tool?.icon ?? ""; return el("div", "p-sheet", app); };
  if (it?.to) {
    view.replaceChildren(el("div", "p-sheet", el("div", "p-to", it.to)));
    return;
  }
  if (!file || !tool) {
    const act = it?.tool ? it.detail || "ouvrir" : it?.group === "calcul" ? it.name : "";
    view.replaceChildren(el("div", "p-sheet", el("div", "p-act", act.charAt(0).toUpperCase() + act.slice(1))));
    return;
  }
  viewTimer = setTimeout(async () => {
    const k = `${key(file)}\n${page}\n${query}`;
    let ready = previews.get(k);
    if (!ready) {
      const mark = getComputedStyle(dialog!).getPropertyValue("--t-sel").trim();
      ready = Promise.all([preview(tool, file, query, mark, page).catch(() => null), platform.fs.mtimes([file]).catch(() => [null])])
        .then(([p, times]) => ({ preview: p, at: times[0] ?? null }));
      previews.set(k, ready);
    }
    const { preview: p, at } = await ready;
    if (viewing !== id || !dialog?.open) return;
    let sheet = el("div", "p-sheet");
    if (p?.kind === "image") {
      const img = document.createElement("img");
      img.alt = "";
      img.src = p.url;
      await img.decode().catch(() => {});
      if (viewing !== id) return;
      sheet.append(img);
    } else if (p) sheet.append(el("div", "p-code", ...p.lines.map(l => el(l.hit ? "mark" : "div", "", ...l.parts.map(s => el("span", s.kind && `k-${s.kind}`, s.text)), "\n"))));
    else sheet = icon();
    view.replaceChildren(sheet, el("div", "p-note", el("span", "", p?.note ?? ""), el("span", "", at ? `${dayLabel(at)} ${HOUR.format(at)}` : "")));
  }, 60);
}

/** À la fermeture : les documents peuvent changer d'ici la prochaine ouverture. */
function forget(): void {
  clearTimeout(viewTimer);
  viewing = "";
  view.replaceChildren();
  for (const r of previews.values()) void r.then(({ preview: p }) => { if (p?.kind === "image") URL.revokeObjectURL(p.url); });
  previews.clear();
}

function run(i: number, beside: boolean): void {
  const it = items[i];
  if (!it) return;
  // L'aperçu affiché est celui de cette ligne : il part avec elle.
  const img = !beside && it.file?.toLowerCase().endsWith(".spec.json") && !same(it.file, current()) && viewing.startsWith(`${it.file}\n`) ? view.querySelector("img") : null;
  const gone = img ? carry(img) : Promise.resolve();
  dialog!.close();
  void gone.then(() => it.run(beside));
}

function typed(): void {
  index = 0;
  draw();
  clearTimeout(timer);
  const line = field.value.trim();
  if (line.length < 3 || platform.kind !== "desktop") return;
  timer = setTimeout(async () => {
    const { near, far } = splitNear(unique([...siblings, ...found.filter(f => !f.dir).map(f => f.path)]).filter(p => !hidden(p, line) && isDocument(p)), current());
    const hits = await contents.search([...near, ...far], line).catch(() => []);
    if (field.value.trim() !== line) return;
    const pages = searchPdf(await loadPdf().catch(() => ({})), [...near, ...far].filter(isPdf), line, 60);
    if (field.value.trim() !== line) return;
    inside = [...hits.map(h => fileItem("dans le texte", h.file, h.line)), ...distinct(pages).slice(0, 12).map(h => pageItem(h, line))];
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
  field.placeholder = "Aller à…";
  field.spellcheck = false;
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-label", "Aller à un document");
  field.setAttribute("aria-controls", "fx-p-list");
  field.setAttribute("aria-expanded", "true");
  field.oninput = typed;
  listing = document.createElement("ul");
  listing.id = "fx-p-list";
  listing.setAttribute("role", "listbox");
  field.title = "Maj+Entrée : dans une nouvelle fenêtre";
  view = el("div", "p-view");
  view.setAttribute("aria-hidden", "true");
  box.append(field, listing, view);
  box.addEventListener("close", forget);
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
    [root, siblings] = await Promise.all([platform.files.dataDir().catch(() => ""), listSiblings()]);
    if (dialog?.open) draw();
  })();
  scanned = listed.then(async () => {
    if (platform.kind !== "desktop") return;
    found = await scan(platform.fs, root).catch(() => found);
    behind = new Map(found.filter(f => f.behind).map(f => [key(f.path), f]));
    known = new Set(found.map(f => key(f.path)));
    if (dialog?.open) { if (field.value.trim()) typed(); else draw(); }
  });
  void scanned.then(async () => {
    spots = await places.of(found.filter(f => !f.dir && !f.outside).map(f => f.path)).catch(() => spots);
    if (dialog?.open && field.value.trim()) draw();
  });
  void listed.then(readDay).then(() => { if (dialog?.open && field.value.trim()) draw(); }, () => {});
  await scanned;
}

/** Entrée : attend la liste qui répond à ce qui est tapé (fichiers compris), au lieu d'ouvrir une ligne périmée. */
async function choose(beside: boolean): Promise<void> {
  const box = dialog!;
  // Un calcul ou une tâche n'attend rien.
  const line = field.value.trim();
  await (!line ? listed : quick(line).length ? undefined : scanned);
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
    else if (ARROWS[e.key] && items.length && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
      const dir = ARROWS[e.key]!, options = [...listing.querySelectorAll<HTMLElement>("[role=option]")];
      // Sur une ligne, gauche et droite restent au texte tapé.
      if ((dir === "left" || dir === "right") && !items[index]?.columns) return;
      e.preventDefault();
      select(step(options.map(o => ({ top: o.offsetTop, left: o.offsetLeft })), index, dir));
      options[index]?.scrollIntoView({ block: "nearest" });
    } else if ((e.ctrlKey || e.metaKey) && ["s", "o", "p", "n", "w"].includes(e.key.toLowerCase())) e.preventDefault();
  }, true);
  addEventListener("keyup", e => { if (dialog?.open) e.stopImmediatePropagation(); }, true);
}
