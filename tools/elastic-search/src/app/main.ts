/** Fenêtre « Elastic Search » dans Fabric : cherche les offres d'un fichier `.jobs.json`, les note et suit les candidatures. */

import { fs, openDialog, openDocument, ui } from "../../../../sdk/index.ts";
import { retitle } from "../../../../sdk/motion.ts";
import { webFetch } from "../../../../sdk/net.ts";
import { parseFile, writeFile } from "../core/file.ts";
import { suggestions } from "../core/help.ts";
import { fold, markGone, merge, parseOffers, today, toFollowUp } from "../core/offers.ts";
import { type Sort } from "../core/search.ts";
import { LEVELS, type Level } from "../core/sesi.ts";
import { DIRECTORY, fetchOffers, FILTER_VERSION, withWatched } from "../core/sources.ts";
import { editProfile, pasteAd, shortcuts } from "./modals.ts";
import { $, analyse, app, button, commit, commitPending, count, current, el, flush, menu, seg, setStatus, st, type View } from "./state.ts";
import { exportAs } from "./views/applications.ts";
import { companyKeys, renderCompanies, renderCompany } from "./views/companies.ts";
import { copyDraft, hide, renderDetail, renderList, renderMode, renderPresets, renderResults, undoHide } from "./views/offers.ts";

const VIEWS: [View, string][] = [["offres", "offres"], ["candidatures", "candidatures"], ["entreprises", "entreprises"]];

function buildShell(): void {
  $("#app").innerHTML = `
    <header id="top"><span class="logo" role="link" tabindex="0" aria-label="Retour au lanceur">fabric</span><nav id="views"></nav></header>
    <h1 id="title"></h1>
    <main id="box">
      <div id="prompt">
        <span id="qbox"><input type="text" id="q" placeholder="Chercher" spellcheck="false" aria-label="Rechercher"
          autocomplete="off" aria-autocomplete="list" aria-controls="qhelp"><div id="qhelp" class="ctxmenu" role="listbox" hidden></div></span>
        <span id="st-info" role="status"></span>
        <span id="list-head"></span>
        <button id="refresh" class="flat" title="Lire les nouvelles annonces des employeurs">↻ actualiser</button>
        <button id="menu" class="flat" aria-label="Plus d'actions" aria-haspopup="menu">⋯</button>
      </div>
      <div id="cols">
        <aside id="ws"><div id="active"></div><div id="app-head" hidden></div><ul id="results" class="rows"></ul></aside>
        <section id="props"></section>
        <div class="vsplit" title="Double-clic : cacher la liste (Ctrl+B)"></div>
      </div>
      <div id="panel" hidden></div>
    </main>
    <footer id="keys"></footer>`;
}

const KEYS: Record<View, string> = {
  offres: "↑↓ choisir · ↵ annonce · i intéressé · p postulé · x masquer · / chercher · ? aide",
  candidatures: "↑↓ choisir · ↵ annonce · c copier le message · / chercher · ? aide",
  entreprises: "↑↓ choisir · ↵ page emploi · / chercher · ? aide"
};

function renderViews(): void {
  const due = st.data.offers.filter(o => toFollowUp(o)).length;
  $("#views").replaceChildren(...VIEWS.map(([id, label], i) => {
    const b = button(label, () => go(id), { "aria-pressed": String(id === st.view), title: `Alt+${i + 1}` });
    if (id === "candidatures" && due) b.append(el("small", { class: "warn", title: "À relancer" }, ` ${due}`));
    return b;
  }));
  const only = [...st.chosen.get("contract")!], n = st.shown.length;
  retitle($("#title"), st.view === "offres" ? count(n, only.length === 1 && only[0] === "Stage" ? "stage" : "offre").replace(/^0 /, "aucun ").replace("aucun offre", "aucune offre")
    : st.view === "candidatures" ? due ? `${due} à relancer` : n ? count(n, "candidature") : "aucune candidature"
    : count(st.data.watched.length, "entreprise"));
  $("#keys").textContent = KEYS[st.view];
}

function go(view: View): void {
  st.view = view;
  $<HTMLInputElement>("#q").value = "";
  $("#panel").hidden = true;
  render();
  $("#results").scrollTop = $("#props").scrollTop = 0;
}

function render(): void {
  $("#list-head").hidden = st.view !== "offres";
  showList();
  if (st.view === "entreprises") { renderCompany(); return; }
  // Les candidatures montrent toujours l'une d'elles ; une offre ouverte le reste quand un filtre la sort de la liste.
  const known = (st.view === "candidatures" ? st.shown : st.data.offers).some(o => o.id === st.selected);
  if (!known) { st.selected = st.shown[0]?.id ?? null; renderResults(); }
  renderDetail();
}

/** La liste, et les compteurs des onglets avec elle. */
function showList(): void {
  if (st.view === "entreprises") renderCompanies(); else renderList();
  renderViews();
}

function select(id: string): void {
  st.selected = id;
  if (st.editing !== id) st.editing = null;
  renderResults();
  renderDetail();
  $("#props").scrollTop = 0;
  document.querySelector("#results [aria-selected=true]")?.scrollIntoView({ block: "nearest" });
}

/** Nouvelle recherche : la liste repart du haut, et la première offre est ouverte. */
function search(q: string): void {
  $<HTMLInputElement>("#q").value = q;
  st.selected = null;
  st.limit = 150;
  render();
  if (st.view !== "entreprises" && st.shown[0]) select(st.shown[0].id);
}

Object.assign(app, { render, renderList: showList, renderDetail, select, search });

function addOffer(): void {
  const o = { id: `manuel-${Date.now()}`, title: "Nouvelle offre", company: "", location: "", date: "", type: "", url: "", source: "ajout manuel", description: "", status: "interesse" as const, notes: "", addedAt: today(), appliedOn: "" };
  st.data.offers.push(o);
  for (const set of st.chosen.values()) set.clear();
  commit();
  st.view = "offres";
  search("");
  st.editing = o.id;
  select(o.id);
  const title = document.querySelector<HTMLInputElement>("#props .edit input");
  title?.focus();
  title?.select();
}

async function importFile(): Promise<void> {
  const file = await openDialog({ defaultPath: st.doc.dir, filters: [{ name: "Offres (JSON)", extensions: ["json"] }] });
  if (!file) return;
  try {
    const r = merge(st.data.offers, parseOffers(await fs.readText(file)).map(o => ({ ...o, addedAt: today() })));
    st.data.offers = r.offers;
    commit();
    render();
    ui.toast(`+ ${count(r.added, "offre")}${r.enriched ? ` · ${count(r.enriched, "complétée")}` : ""}`, { kind: "ok" });
  } catch (e) {
    ui.toast(`Import impossible : ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

let stop: AbortController | null = null;

/** Scan des employeurs. Le bouton devient « Arrêter » pendant le scan : ce qui est déjà lu est gardé. */
async function refresh(): Promise<void> {
  if (st.refreshing) { stop?.abort(); return; }
  st.refreshing = true;
  stop = new AbortController();
  const b = $<HTMLButtonElement>("#refresh");
  b.textContent = "■ arrêter";
  b.title = "Les offres déjà lues sont gardées";
  const directory = withWatched(DIRECTORY, st.data.watched);
  // Annonces déjà lues et écartées par les règles en vigueur : pas relues.
  const checked = st.data.checked.filter === FILTER_VERSION ? st.data.checked.ids : [];
  try {
    const found = await fetchOffers(webFetch, new Set(st.data.offers.map(o => o.id)), m => { $("#st-info").textContent = m; },
      { signal: stop.signal, directory, skip: new Set(checked) });
    // Une annonce écartée est oubliée quand sa source, listée en entier, ne la montre plus.
    const online = (id: string) => found.seen.has(id) || !found.complete.some(prefix => id.startsWith(prefix));
    st.data.checked = { filter: FILTER_VERSION, ids: [...new Set([...checked.filter(online), ...found.rejected])] };
    // Fusion à la fin : ce qui a été modifié pendant le chargement est gardé.
    // Entreprises écartées : leurs nouvelles offres arrivent masquées.
    const blocked = new Set(st.data.blocked.map(fold));
    const r = merge(st.data.offers, found.offers.map(o => ({ ...o, addedAt: today(), ...blocked.has(fold(o.company)) ? { status: "masque" as const } : {} })));
    st.data.offers = r.offers;
    const gone = markGone(st.data.offers, found.seen, found.complete);
    commit();
    showList();
    // D'où vient le volume : les trois employeurs qui apportent le plus.
    const top = found.report.filter(l => l.kept).sort((a, b) => b.kept - a.kept).slice(0, 3).map(l => `${l.name} ${l.kept}`).join(", ");
    const errors = found.errors;
    ui.toast([r.added ? `+ ${count(r.added, "offre")}${top ? ` · ${top}` : ""}` : "Rien de nouveau", gone ? count(gone, "retirée") : "", errors.length ? `${count(errors.length, "source")} en erreur` : ""].filter(Boolean).join("\n"),
      { kind: errors.length ? "warn" : "ok", ...errors.length ? { actions: [{ label: "Détail", run: () => void ui.alertBox("Sources en erreur", errors.join("\n")) }] } : {} });
  } catch (e) {
    ui.toast(`Actualisation impossible : ${(e as Error).message}`, { kind: "error" });
  } finally {
    st.refreshing = false;
    stop = null;
    b.textContent = "↻ actualiser";
    b.title = "Lire les nouvelles annonces des employeurs";
    $("#st-info").textContent = "";
  }
}

async function saveSearch(): Promise<void> {
  const q = $<HTMLInputElement>("#q").value.trim();
  if (!q) return;
  const name = (await ui.ask({ title: "Enregistrer la recherche", value: q }))?.trim();
  if (!name) return;
  st.data.searches = [...st.data.searches.filter(s => s.name !== name), { name, query: q }];
  commit();
  renderPresets();
}

/* ---------- Aide de recherche ---------- */

let helpAt = -1;

function renderHelp(): void {
  const q = $<HTMLInputElement>("#q"), box = $("#qhelp");
  const list = document.activeElement === q ? suggestions(q.value) : [];
  box.hidden = !list.length;
  helpAt = Math.min(helpAt, list.length - 1);
  box.replaceChildren(...list.map((s, i) => {
    const b = el("button", { role: "option", "aria-selected": String(i === helpAt), tabindex: "-1" }, el("span", {}, s.label), ...s.hint ? [el("small", {}, s.hint)] : []);
    // mousedown : le champ ne perd pas le focus.
    b.onmousedown = e => { e.preventDefault(); take(s.query); };
    return b;
  }));
}

function take(value: string): void {
  const q = $<HTMLInputElement>("#q");
  q.value = value;
  helpAt = -1;
  q.dispatchEvent(new Event("input"));
}

/** Flèches et Entrée dans l'aide ; sinon, Entrée ouvre le premier résultat. */
function searchKeys(e: KeyboardEvent): void {
  const items = [...$("#qhelp").querySelectorAll<HTMLButtonElement>("button")];
  const open = !$("#qhelp").hidden && items.length;
  if (open && (e.key === "ArrowDown" || e.key === "ArrowUp") && (helpAt >= 0 || e.key === "ArrowDown") && !(e.key === "ArrowUp" && helpAt === 0)) {
    e.preventDefault();
    e.stopPropagation();
    helpAt = Math.max(0, Math.min(items.length - 1, helpAt + (e.key === "ArrowDown" ? 1 : -1)));
    renderHelp();
  } else if (open && helpAt >= 0 && (e.key === "Enter" || e.key === "Tab")) {
    e.preventDefault();
    e.stopPropagation();
    items[helpAt]!.dispatchEvent(new MouseEvent("mousedown"));
  } else if (open && helpAt >= 0 && e.key === "ArrowUp") {
    helpAt = -1;
    renderHelp();
  } else if (e.key === "Escape" && !$("#qhelp").hidden) {
    e.preventDefault();
    e.stopPropagation();
    $("#qhelp").hidden = true;
  } else if (e.key === "Enter" && st.view !== "entreprises") {
    // Entrée valide la recherche : la première offre s'ouvre dans la fiche, la liste prend le clavier.
    e.preventDefault();
    e.stopPropagation();
    $("#qhelp").hidden = true;
    if (st.shown[0]) { select(st.shown[0].id); $<HTMLInputElement>("#q").blur(); }
  }
}

/* ---------- Liste latérale : largeur et affichage ---------- */

const SIDE_WIDTH = "fabric.elastic.list.width", SIDE_HIDDEN = "fabric.elastic.side.hidden";

function applySide(): void {
  const root = $("#app"), off = localStorage.getItem(SIDE_HIDDEN) === "oui", width = Number(localStorage.getItem(SIDE_WIDTH));
  root.classList.toggle("no-side", off);
  if (off) root.style.setProperty("--list", "0px");
  else if (width) root.style.setProperty("--list", `${Math.min(width, innerWidth * .7)}px`);
  else root.style.removeProperty("--list");
}

function toggleSide(): void {
  localStorage.setItem(SIDE_HIDDEN, localStorage.getItem(SIDE_HIDDEN) === "oui" ? "non" : "oui");
  applySide();
}

function setupSide(): void {
  const handle = $(".vsplit");
  handle.ondblclick = toggleSide;
  handle.onpointerdown = e => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const from = e.clientX, width = $("#ws").offsetWidth;
    handle.onpointermove = m => {
      localStorage.setItem(SIDE_WIDTH, String(Math.round(Math.max(200, width + m.clientX - from))));
      applySide();
    };
    handle.onpointerup = handle.onpointercancel = () => { handle.onpointermove = null; };
  };
  addEventListener("resize", applySide);
  applySide();
}

function keys(e: KeyboardEvent): void {
  if (document.querySelector(".sheet-back, .fx-back, .ctxmenu[role=menu]")) return;
  const target = e.target as HTMLElement;
  const typing = /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "b") { e.preventDefault(); toggleSide(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z" && !typing) { if (undoHide()) e.preventDefault(); return; }
  if (e.altKey && !e.ctrlKey && VIEWS[+e.key - 1]) { e.preventDefault(); go(VIEWS[+e.key - 1]![0]); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/" && !typing) { e.preventDefault(); $("#q").focus(); return; }
  if (e.key === "?" && !typing) { e.preventDefault(); shortcuts(); return; }
  const inSearch = target.id === "q";
  if (typing && !inSearch) return;
  if (st.view === "entreprises") { companyKeys(e, inSearch); return; }
  // Depuis la recherche, les flèches parcourent déjà la liste (l'aide ouverte les prend d'abord).
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    // Au bout de la liste, la flèche continue vers les autres commandes (sdk/arrows.ts).
    const i = st.shown.findIndex(o => o.id === st.selected) + (e.key === "ArrowDown" ? 1 : -1);
    const next = st.shown[i];
    if (next) { e.preventDefault(); select(next.id); }
    return;
  }
  if (inSearch) return;
  // Entrée sur un bouton, un lien ou un titre repliable garde son effet ; ailleurs (liste, fiche) elle ouvre l'annonce.
  if (e.key === "Enter") {
    if (!target.closest("button, a, summary, details > summary, label")) document.querySelector<HTMLAnchorElement>("#open")?.click();
    return;
  }
  const o = current();
  if (!o) return;
  if (e.key === "x") { e.preventDefault(); hide(o); }
  else if (e.key === "c") { e.preventDefault(); void copyDraft(o); }
  else {
    const status = ({ i: "interesse", p: "postule" } as const)[e.key as "i" | "p"];
    if (status) { e.preventDefault(); setStatus(o, status); }
  }
}

function load(text: string): void {
  st.data = parseFile(text);
  analyse();
}

function buildListHead(): void {
  const only = [...st.chosen.get("contract")!];
  const mode = seg([["Stage", "stage"], ["CDI", "cdi"], ["", "tout"]], only.length === 1 ? only[0]! : "", v => {
    const set = st.chosen.get("contract")!;
    set.clear();
    if (v) set.add(v);
    st.limit = 150;
    st.selected = null;
    render();
    if (st.shown[0]) select(st.shown[0].id);
  }, "Contrat");
  mode.id = "mode";
  const sort = el("select", { "aria-label": "Trier par", title: "Trier par" },
    el("option", { value: "adequation" }, "par adéquation"), el("option", { value: "pertinence" }, "par pertinence"), el("option", { value: "date" }, "par date"));
  sort.value = st.sort;
  sort.onchange = () => { st.sort = sort.value as Sort; st.limit = 150; render(); };
  const filters = button("filtres", () => { $("#panel").hidden = !$("#panel").hidden; }, { id: "filters", class: "flat", "aria-haspopup": "true" });
  $("#list-head").replaceChildren(mode, sort, filters);

  const level = el("select", { "aria-label": "Expérience demandée", title: "Expérience demandée. Les stages passent toujours." }, ...LEVELS.map(([v, label]) => el("option", { value: v }, label)));
  level.value = st.level;
  level.onchange = () => { st.level = level.value as Level; st.limit = 150; render(); };
  const presets = el("select", { id: "presets", "aria-label": "Recherches prêtes" });
  presets.onchange = () => { search(presets.value); presets.value = ""; presets.blur(); };
  $("#panel").replaceChildren(presets, level, el("div", { id: "facets" }));
  renderPresets();
  renderMode();
}

function openMenu(): void {
  const off = localStorage.getItem(SIDE_HIDDEN) === "oui";
  menu($("#menu"), [
    { label: "Coller une annonce", key: "Ctrl V", run: () => pasteAd() },
    { label: "Saisir une offre", run: addOffer },
    { label: "Importer un fichier…", run: () => void importFile() },
    null,
    { label: "Exporter les candidatures (CSV)…", run: () => void exportAs("csv") },
    { label: "Exporter les candidatures (Markdown)…", run: () => void exportAs("md") },
    null,
    ...$<HTMLInputElement>("#q").value.trim() ? [{ label: "Enregistrer cette recherche", run: () => void saveSearch() }] : [],
    { label: off ? "Afficher la liste" : "Cacher la liste", key: "Ctrl B", run: toggleSide },
    { label: "Profil", run: editProfile },
    { label: "Raccourcis", key: "?", run: shortcuts }
  ]);
}

async function main(): Promise<void> {
  const session = await openDocument({
    tool: "elastic-search", suffix: ".jobs.json", label: "Offres d'emploi",
    create: async () => ({ text: writeFile(parseFile("")), name: "offres" }),
    // Une note en cours de frappe est écrite avant l'enregistrement ou la fermeture.
    flush: () => { if (st.data) flush(); }
  });
  if (!session) return;
  st.doc = session;
  // Fichier illisible : on s'arrête avant toute écriture, pour ne pas l'écraser.
  try { load(st.doc.text); }
  catch (e) { await ui.alertBox("Fichier illisible", (e as Error).message); return; }
  buildShell();
  // Une seule sorte de contrat cherchée (ex. « Stage ») : la liste s'ouvre dessus.
  const [only] = st.data.profile.contracts;
  if (st.data.profile.contracts.length === 1 && (only === "Stage" || only === "CDI")) st.chosen.get("contract")!.add(only);
  buildListHead();
  const shut = () => { $("#panel").hidden = true; };
  addEventListener("pointerdown", e => { if (!(e.target as Element).closest("#panel,#filters")) shut(); }, true);
  addEventListener("keydown", e => { if (e.key === "Escape") shut(); });
  st.doc.onReload(text => {
    try { load(text); renderPresets(); render(); }
    catch (e) { ui.toast(`Fichier modifié mais illisible : ${(e as Error).message}`, { kind: "error" }); }
  });
  // Fermeture de la fenêtre pendant une frappe : le texte est gardé.
  addEventListener("pagehide", commitPending);
  // Coller hors d'un champ : la page copiée devient une offre.
  addEventListener("paste", e => {
    const text = e.clipboardData?.getData("text/plain") ?? "", target = e.target as HTMLElement;
    if (/INPUT|TEXTAREA/.test(target.tagName) || document.querySelector(".sheet-back, .fx-back") || text.trim().length < 80) return;
    e.preventDefault();
    pasteAd(text);
  });
  setupSide();
  const q = $<HTMLInputElement>("#q");
  q.oninput = () => {
    st.limit = 150;
    if (st.view !== "entreprises") st.selected = null;
    // La fiche suit la recherche : la meilleure offre s'affiche pendant la frappe.
    render();
    renderHelp();
  };
  q.onfocus = renderHelp;
  q.onblur = () => { $("#qhelp").hidden = true; helpAt = -1; };
  q.addEventListener("keydown", searchKeys);
  $("#refresh").onclick = () => void refresh();
  $("#menu").onclick = openMenu;
  addEventListener("keydown", keys);
  render();
}

void main();
