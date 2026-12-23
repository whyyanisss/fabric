/** Fenêtre « Elastic Search » dans Fabric : cherche les offres d'un fichier `.jobs.json`, les note et suit les candidatures. */

import { fs, openDialog, openDocument, ui } from "../../../../sdk/index.ts";
import { webFetch } from "../../../../sdk/net.ts";
import { parseFile, writeFile } from "../core/file.ts";
import { suggestions } from "../core/help.ts";
import { fold, markGone, merge, parseOffers, today, toFollowUp } from "../core/offers.ts";
import { type Sort } from "../core/search.ts";
import { LEVELS, type Level } from "../core/sesi.ts";
import { DIRECTORY, employerCount, fetchOffers, FILTER_VERSION, withWatched } from "../core/sources.ts";
import { editProfile, pasteAd } from "./modals.ts";
import { $, analyse, app, commit, commitPending, current, el, flush, setStatus, st, type View } from "./state.ts";
import { renderApplications } from "./views/applications.ts";
import { renderCompanies } from "./views/companies.ts";
import { copyDraft, hide, renderDetail, renderList, renderMode, renderPresets, renderResults, undoHide } from "./views/offers.ts";

/** Panneaux flottants de la barre : filtres, « plus d'actions » et aide de recherche. Un seul ouvert à la fois. */
function popup(id: "panel" | "more" | null): void {
  for (const name of ["panel", "more"]) $(`#${name}`).hidden = name !== id || !$(`#${name}`).hidden;
  if (id) $("#qhelp").hidden = true;
}

function buildShell(): void {
  $("#app").innerHTML = `
    <header id="top">
      <span class="logo"><i></i>ELASTIC SEARCH</span>
      <button id="side" class="icon" title="Afficher ou masquer la liste (Ctrl+B)" aria-label="Liste des offres">◧</button>
      <nav id="views"><button data-to="offres">Offres</button><button data-to="candidatures">Candidatures</button><button data-to="entreprises">Entreprises</button></nav>
      <span id="qbox"><input type="search" id="q" placeholder='Chercher : fpga "linux embarqué" -senior   ( / )' spellcheck="false" aria-label="Rechercher"
        autocomplete="off" aria-autocomplete="list" aria-controls="qhelp"><div id="qhelp" class="ctxmenu" role="listbox" hidden></div></span>
      <button id="filters" aria-haspopup="true">Filtres</button>
      <span class="grow"></span>
      <button id="paste" title="Copie toute la page d'une annonce (LinkedIn, Workday, CEA…), puis colle-la ici">⎘ Coller</button>
      <button id="profile" title="Mon profil SESI : UE, compétences, contrats, signature et projet phare">Profil</button>
      <button id="refresh" class="p" title="Récupérer les nouvelles annonces chez les employeurs">↻ Actualiser</button>
      <button id="menu" class="icon" title="Plus d'actions" aria-haspopup="true">⋯</button>
    </header>
    <div id="more" class="ctxmenu" hidden>
      <button id="add">Ajouter une offre à la main</button>
      <button id="import">Importer un fichier d'offres…</button>
      <button id="save-search">Enregistrer cette recherche</button>
    </div>
    <aside id="panel" hidden></aside>
    <main id="ws"><div id="list-head"></div><nav id="tabs"></nav><div id="active"></div><ul id="results"></ul></main>
    <aside id="props"></aside>
    <div class="vsplit" title="Glisser pour élargir ou réduire la liste ; double-clic : la masquer"></div>
    <section id="page" hidden></section>
    <footer id="status"><span id="st-count"></span><span id="st-info" class="grow"></span><span>↑ ↓ parcourir · Entrée ouvrir · i intéressé · p postulé · x masquer · c copier le message</span></footer>`;
}

function render(): void {
  if (st.selected && !st.data.offers.some(o => o.id === st.selected)) st.selected = null;
  const offers = st.view === "offres";
  for (const b of document.querySelectorAll<HTMLElement>("#views button")) b.setAttribute("aria-pressed", String(b.dataset.to === st.view));
  // Relances dues : visibles depuis n'importe quelle vue.
  const due = st.data.offers.filter(o => toFollowUp(o)).length;
  const tab = $('#views button[data-to="candidatures"]');
  tab.replaceChildren("Candidatures", ...due ? [el("span", { class: "due", title: `${due} relance(s) à faire` }, String(due))] : []);
  for (const id of ["#ws", "#props", "#filters", "#side", ".vsplit"]) $(id).hidden = !offers;
  $("#page").hidden = offers;
  if (offers) { renderList(); renderDetail(); }
  else if (st.view === "candidatures") renderApplications();
  else renderCompanies();
}

function select(id: string): void {
  st.selected = id;
  renderResults();
  renderDetail();
  $("#props").scrollTop = 0;
  document.querySelector(".card.sel")?.scrollIntoView({ block: "nearest" });
}

/** Nouvelle recherche : la liste repart du haut, et la première offre est ouverte. */
function search(q: string): void {
  $<HTMLInputElement>("#q").value = q;
  st.selected = null;
  st.limit = 150;
  render();
  if (st.view === "offres" && st.shown[0]) select(st.shown[0].id);
}

Object.assign(app, { render, renderList, renderDetail, select, search });

function addOffer(): void {
  const o = { id: `manuel-${Date.now()}`, title: "Nouvelle offre", company: "", location: "", date: "", type: "", url: "", source: "ajout manuel", description: "", status: "interesse" as const, notes: "", addedAt: today(), appliedOn: "" };
  st.data.offers.push(o);
  for (const set of st.chosen.values()) set.clear();
  commit();
  st.view = "offres";
  search("");
  select(o.id);
  document.querySelector<HTMLDetailsElement>("#props .edit")!.open = true;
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
    ui.toast(`${r.added} offre(s) ajoutée(s)${r.enriched ? `, ${r.enriched} complétée(s)` : ""}.`, { kind: "ok" });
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
  b.textContent = "■ Arrêter";
  b.title = "Arrêter l'actualisation ; les offres déjà lues sont gardées";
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
    renderList();
    // D'où vient le volume : les trois employeurs qui apportent le plus.
    const top = found.report.filter(l => l.kept).sort((a, b) => b.kept - a.kept).slice(0, 3).map(l => `${l.name} ${l.kept}`).join(", ");
    const summary = [`${r.added} nouvelle(s) offre(s) chez ${employerCount(directory)} employeurs${r.added && top ? ` (dont ${top})` : ""}.`,
      r.enriched ? `${r.enriched} complétée(s).` : "", gone ? `${gone} plus en ligne (filtre Alertes).` : ""].filter(Boolean).join(" ");
    ui.toast(`${summary}${found.errors.length ? `\n${found.errors.join("\n")}` : ""}`, { kind: found.errors.length ? "warn" : "ok" });
  } catch (e) {
    ui.toast(`Actualisation impossible : ${(e as Error).message}`, { kind: "error" });
  } finally {
    st.refreshing = false;
    stop = null;
    b.textContent = "↻ Actualiser";
    b.title = "Récupérer les nouvelles annonces chez les employeurs";
    $("#st-info").textContent = "";
  }
}

async function saveSearch(): Promise<void> {
  const q = $<HTMLInputElement>("#q").value.trim();
  if (!q) { ui.toast("Tape d'abord une recherche."); return; }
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
  } else if (e.key === "Enter" && st.view === "offres") {
    // Entrée valide la recherche : la première offre s'ouvre dans la fiche, la liste prend le clavier.
    e.preventDefault();
    e.stopPropagation();
    $("#qhelp").hidden = true;
    if (st.shown[0]) { select(st.shown[0].id); $<HTMLInputElement>("#q").blur(); }
  }
}

/* ---------- Liste latérale : largeur et affichage ---------- */

const SIDE_WIDTH = "fabric.elastic.side.width", SIDE_HIDDEN = "fabric.elastic.side.hidden";

function applySide(): void {
  const root = $("#app"), off = localStorage.getItem(SIDE_HIDDEN) === "oui", width = Number(localStorage.getItem(SIDE_WIDTH));
  root.classList.toggle("no-side", off);
  if (off) root.style.setProperty("--list-w", "0px");
  else if (width) root.style.setProperty("--list-w", `${Math.min(width, innerWidth * .6)}px`);
  else root.style.removeProperty("--list-w");
  $("#side").setAttribute("aria-pressed", String(!off));
}

function toggleSide(): void {
  localStorage.setItem(SIDE_HIDDEN, localStorage.getItem(SIDE_HIDDEN) === "oui" ? "non" : "oui");
  applySide();
}

function setupSide(): void {
  const handle = $(".vsplit");
  $("#side").onclick = toggleSide;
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
  if (document.querySelector(".sheet-back, .fx-back")) return;
  const target = e.target as HTMLElement;
  const typing = /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "b" && st.view === "offres") { e.preventDefault(); toggleSide(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z" && !typing) { if (undoHide()) e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/" && !typing) { e.preventDefault(); $("#q").focus(); return; }
  const inSearch = target.id === "q";
  if ((typing && !inSearch) || st.view !== "offres") return;
  // Depuis la recherche, les flèches parcourent déjà la liste (l'aide ouverte les prend d'abord).
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const i = st.shown.findIndex(o => o.id === st.selected) + (e.key === "ArrowDown" ? 1 : -1);
    const next = st.shown[Math.max(0, Math.min(st.shown.length - 1, i))];
    if (next) select(next.id);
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
  const level = el("select", { id: "level", "aria-label": "Expérience demandée", title: "Offres pas encore suivies : jusqu'à quelle expérience demandée. Un stage passe toujours, un intitulé senior seulement avec « Tout niveau »." },
    ...LEVELS.map(([v, label]) => el("option", { value: v }, label)));
  level.value = st.level;
  level.onchange = () => { st.level = level.value as Level; st.limit = 150; render(); };
  const mode = el("span", { id: "mode", class: "seg", role: "group", "aria-label": "Contrat" });
  for (const [v, label] of [["Stage", "Stage"], ["CDI", "CDI"], ["", "Tout"]]) {
    const b = el("button", { "data-mode": v! }, label!);
    b.onclick = () => { const set = st.chosen.get("contract")!; set.clear(); if (v) set.add(v); st.limit = 150; st.selected = null; render(); if (st.shown[0]) select(st.shown[0].id); };
    mode.append(b);
  }
  const sort = el("select", { id: "sort", "aria-label": "Tri" },
    el("option", { value: "adequation" }, "Adéquation"), el("option", { value: "pertinence" }, "Pertinence"), el("option", { value: "date" }, "Plus récentes"));
  sort.value = st.sort;
  sort.onchange = () => { st.sort = sort.value as Sort; st.limit = 150; render(); };
  $("#list-head").replaceChildren(mode, el("label", { class: "sort" }, el("span", {}, "Trier"), sort), level);
  renderMode();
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
  $("#panel").append(el("select", { id: "presets", "aria-label": "Recherches prêtes" }), el("div", { id: "facets" }));
  renderPresets();
  $("#filters").onclick = () => popup("panel");
  $("#menu").onclick = () => popup("more");
  $("#more").addEventListener("click", () => popup(null));
  addEventListener("pointerdown", e => { if (!(e.target as Element).closest("#panel,#more,#filters,#menu")) popup(null); }, true);
  addEventListener("keydown", e => { if (e.key === "Escape") popup(null); });
  st.doc.onReload(text => {
    try { load(text); renderPresets(); render(); }
    catch (e) { ui.toast(`Fichier modifié mais illisible : ${(e as Error).message}`, { kind: "error" }); }
  });
  // Fermeture de la fenêtre pendant une frappe : le texte est gardé.
  addEventListener("pagehide", commitPending);
  setupSide();
  const q = $<HTMLInputElement>("#q");
  q.oninput = () => {
    st.selected = null;
    st.limit = 150;
    render();
    // La fiche suit la recherche : la meilleure offre s'affiche pendant la frappe.
    if (st.view === "offres" && st.shown[0]) { st.selected = st.shown[0].id; renderResults(); renderDetail(); }
    renderHelp();
  };
  q.onfocus = renderHelp;
  q.onblur = () => { $("#qhelp").hidden = true; helpAt = -1; };
  q.addEventListener("keydown", searchKeys);
  for (const b of document.querySelectorAll<HTMLElement>("#views button")) b.onclick = () => { st.view = b.dataset.to as View; q.value = ""; popup(null); render(); };
  const presets = $<HTMLSelectElement>("#presets");
  presets.onchange = () => { search(presets.value); presets.value = ""; presets.blur(); };
  $("#save-search").onclick = () => void saveSearch();
  $("#refresh").onclick = () => void refresh();
  $("#profile").onclick = editProfile;
  $("#add").onclick = addOffer;
  $("#paste").onclick = pasteAd;
  $("#import").onclick = () => void importFile();
  addEventListener("keydown", keys);
  render();
  if (st.shown[0]) select(st.shown[0].id);
}

void main();
