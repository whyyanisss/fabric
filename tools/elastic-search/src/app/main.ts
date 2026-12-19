/** Fenêtre « Elastic Search » dans Fabric : cherche les offres d'un fichier `.jobs.json`, les note et suit les candidatures. */

import { fs, openDialog, openDocument, path, shell, ui, type DocumentSession } from "../../../../sdk/index.ts";
import { parseFile, writeFile, type JobFile } from "../core/file.ts";
import {
  contractOf, domainsOf, merge, parseOffers, REGION_NAMES, regionOf, safeUrl, STATUS_LABEL, STATUSES, today, toFollowUp, type Offer, type Status
} from "../core/offers.ts";
import { parsePasted } from "../core/paste.ts";
import { highlights, Index, sortHits, type Sort } from "../core/search.ts";
import {
  draftMessage, FOCUS_LABEL, matchOffer, mySkills, SKILLS, TRACKS, UES, uesOfTrack, type Focus, type Match, type Profile, type Track
} from "../core/sesi.ts";
import { fetchOffers } from "../core/sources.ts";
import { offersOf, published, watchedFor } from "../core/tracking.ts";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function button(label: string, run: () => void, attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el("button", attrs, label);
  b.onclick = run;
  return b;
}

const PRESETS: [string, string][] = [
  ["Stage FPGA", "contrat:stage competence:fpga"],
  ["ASIC / VLSI", "competence:asic"],
  ["SoC", "competence:soc"],
  ["Vérification", "competence:vérification"],
  ["Conception numérique RTL", "competence:rtl"],
  ["Circuits analogiques", "competence:analogique"],
  ["Noyau et drivers Linux", "competence:\"noyau linux\""],
  ["CDI embarqué", "contrat:cdi embarqué"]
];

/** Employeurs sans API exploitable et sites généralistes : liens. Seuls les mots cherchés partent dans l'adresse. */
const SITES: [string, (q: string) => string][] = [
  ["CEA", () => "https://www.emploi.cea.fr/"],
  ["Thales", () => "https://careers.thalesgroup.com/"],
  ["NXP", q => `https://nxp.wd3.myworkdayjobs.com/careers?q=${q}`],
  ["STMicroelectronics", () => "https://www.st.com/content/st_com/en/about/careers.html"],
  ["Infineon", () => "https://www.infineon.com/careers"],
  ["Renesas", () => "https://www.renesas.com/en/about/careers"],
  ["Texas Instruments", () => "https://careers.ti.com/"],
  ["Microchip", () => "https://careers.microchip.com/"],
  ["Analog Devices", q => `https://analogdevices.wd1.myworkdayjobs.com/External?q=${q}`],
  ["Nvidia", q => `https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite?q=${q}`],
  ["Synopsys", () => "https://careers.synopsys.com/"],
  ["Cadence", q => `https://cadence.wd1.myworkdayjobs.com/External_Careers?q=${q}`],
  ["LIP6 (stages de labo)", () => "https://largo.lip6.fr/offres-demploi/"],
  ["Indeed", q => `https://fr.indeed.com/jobs?q=${q}`],
  ["LinkedIn", q => `https://www.linkedin.com/jobs/search/?keywords=${q}`],
  ["Welcome to the Jungle", q => `https://www.welcometothejungle.com/fr/jobs?query=${q}`],
  ["APEC", q => `https://www.apec.fr/candidat/recherche-emploi.html/emploi?motsCles=${q}`]
];

let doc: DocumentSession;
let data: JobFile;
let index = new Index([]);
let matches = new Map<string, Match>();
let shown: Offer[] = [];
let selected: string | null = null;
let juniorOnly = true;
type View = "offres" | "candidatures" | "entreprises";
let view: View = "offres";
/** Profil des entreprises montrées ; "" : tous. */
let track: Track | "" = "";
let sort: Sort = "adequation";
let refreshing = false;
const chosen = new Map<string, Set<string>>();
/** Filtres dépliés : les plus utiles au départ, plus tout filtre déjà choisi. */
const opened = new Set(["contract"]);

const query = () => $<HTMLInputElement>("#q").value;
const current = () => data.offers.find(o => o.id === selected) ?? null;
const match = (o: Offer) => matches.get(o.id)!;
const isNew = (o: Offer) => o.addedAt === today() && o.status === "a-voir";

const FACETS: [id: string, label: string, values: (o: Offer) => string[]][] = [
  ["axis", "Axe", o => [match(o).axis]],
  ["flag", "Alertes", o => [...isNew(o) ? ["Nouveau aujourd'hui"] : [], ...toFollowUp(o) ? ["À relancer"] : []]],
  ["status", "Suivi", o => [STATUS_LABEL[o.status]]],
  ["contract", "Contrat", o => [contractOf(o)]],
  ["track", "Profil SESI", o => match(o).tracks.map(t => TRACKS[t])],
  ["domain", "Domaine", domainsOf],
  ["region", "Région", o => [regionOf(o.location)]],
  ["company", "Entreprise", o => [o.company || "Non précisée"]]
];
for (const [id] of FACETS) chosen.set(id, new Set());

/** Index et notes : à refaire dès qu'une offre ou le profil change. */
function analyse(): void {
  const mine = mySkills(data.profile);
  matches = new Map(data.offers.map(o => [o.id, matchOffer(o, data.profile, mine)]));
  index = new Index(data.offers);
}

/** Une modification est écrite tout de suite : un suivi de candidatures ne doit pas se perdre. */
function commit(): void {
  doc.setText(writeFile(data));
  void doc.save();
  analyse();
}

function setStatus(o: Offer, status: Status): void {
  if (status !== o.status) o.history = [...o.history ?? [], { on: today(), status }];
  o.status = status;
  if (status === "postule" && !o.appliedOn) o.appliedOn = today();
  commit();
  render();
}

/** Onglets au-dessus de la liste : un raccourci sur le filtre « Suivi ». */
const TABS: [label: string, status: Status | ""][] = [["Toutes", ""], ["Intéressé", "interesse"], ["Postulé", "postule"], ["Entretien", "entretien"], ["Masquées", "masque"]];

function renderTabs(): void {
  const set = chosen.get("status")!;
  $("#tabs").replaceChildren(...TABS.map(([label, status]) => {
    const name = status ? STATUS_LABEL[status] : "";
    const on = status ? set.size === 1 && set.has(name) : !set.size;
    const n = status ? data.offers.filter(o => o.status === status).length : 0;
    return button(n ? `${label} ${n}` : label, () => { set.clear(); if (name) set.add(name); selected = null; render(); }, { "aria-pressed": String(on) });
  }));
}

/** Panneaux flottants de la barre : filtres et « plus d'actions ». Un seul ouvert à la fois. */
function popup(id: "panel" | "more" | null): void {
  for (const name of ["panel", "more"]) $(`#${name}`).hidden = name !== id || !$(`#${name}`).hidden;
}

function buildShell(): void {
  $("#app").innerHTML = `
    <header id="top">
      <span class="logo"><i></i>ELASTIC SEARCH</span>
      <button id="side" class="icon" title="Afficher ou masquer la liste (Ctrl+B)" aria-label="Liste des offres">◧</button>
      <nav id="views"><button data-to="offres">Offres</button><button data-to="candidatures">Candidatures</button><button data-to="entreprises">Entreprises</button></nav>
      <input type="search" id="q" placeholder='Chercher : fpga "linux embarqué" -senior   ( / )' spellcheck="false" aria-label="Rechercher"
        title='Mots, "expression exacte", -exclu, entreprise: lieu: contrat: ue: competence:'>
      <button id="filters" aria-haspopup="true">Filtres</button>
      <span class="grow"></span>
      <button id="refresh" class="p" title="Récupérer les nouvelles annonces chez les employeurs">↻ Actualiser</button>
      <button id="menu" class="icon" title="Plus d'actions" aria-haspopup="true">⋯</button>
    </header>
    <div id="more" class="ctxmenu" hidden>
      <button id="profile">Mon profil SESI</button>
      <button id="paste" title="Copie toute la page d'une annonce, puis colle-la ici">Coller une annonce</button>
      <button id="add">Ajouter une offre à la main</button>
      <button id="import">Importer un fichier d'offres…</button>
      <button id="save-search">Enregistrer cette recherche</button>
    </div>
    <aside id="panel" hidden></aside>
    <main id="ws"><nav id="tabs"></nav><div id="active"></div><ul id="results"></ul></main>
    <aside id="props"></aside>
    <div class="vsplit" title="Glisser pour élargir ou réduire la liste ; double-clic : la masquer"></div>
    <section id="page" hidden></section>
    <footer id="status"><span id="st-count"></span><span id="st-info" class="grow"></span><span>↑ ↓ parcourir · i intéressé · p postulé · x masquer</span></footer>`;
}

/** Tête du panneau des filtres : tri, recherches prêtes et « junior ». */
function renderPresets(): void {
  const select = $<HTMLSelectElement>("#presets");
  const option = ([name, q]: [string, string]) => el("option", { value: q }, name);
  select.replaceChildren(el("option", { value: "" }, "Recherches prêtes…"),
    el("optgroup", { label: "SESI" }, ...PRESETS.map(option)),
    ...data.searches.length ? [el("optgroup", { label: "Mes recherches" }, ...data.searches.map(s => option([s.name, s.query])))] : []);
}

/** Offres qui passent les filtres, sauf celui de la facette `except` (pour compter ses valeurs). */
function passes(o: Offer, except = ""): boolean {
  // « Junior » ne cache jamais une offre qu'on suit déjà.
  if (juniorOnly && o.status === "a-voir" && !match(o).junior) return false;
  if (o.status === "masque" && !chosen.get("status")!.has(STATUS_LABEL.masque)) return false;
  return FACETS.every(([id, , values]) => {
    const set = chosen.get(id)!;
    return id === except || !set.size || values(o).some(v => set.has(v));
  });
}

function renderFacets(found: Offer[]): void {
  const panel = $("#facets");
  const top = $("#panel").scrollTop;
  panel.replaceChildren();
  const active = [...chosen.values()].reduce((n, set) => n + set.size, 0);
  $("#filters").textContent = active ? `Filtres · ${active}` : "Filtres";
  for (const [id, label, values] of FACETS) {
    const set = chosen.get(id)!;
    const counts = new Map<string, number>([...set].map(v => [v, 0]));
    for (const o of found) {
      // « Masqué » reste comptée : c'est le seul chemin pour revoir une offre masquée.
      if (!passes(o, id) && !(id === "status" && o.status === "masque")) continue;
      for (const v of values(o)) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    if (!counts.size) continue;
    const section = el("details", { class: "facet-group" }, el("summary", {}, label, ...set.size ? [el("em", {}, ` ${set.size}`)] : []));
    section.open = opened.has(id) || set.size > 0;
    section.ontoggle = () => { if (section.open) opened.add(id); else if (!set.size) opened.delete(id); };
    for (const [v, n] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, id === "company" ? 12 : 20)) {
      const b = button("", () => { if (!set.delete(v)) set.add(v); render(); }, { class: "facet", "aria-pressed": String(set.has(v)) });
      b.append(el("span", {}, v), el("small", {}, String(n)));
      section.append(b);
    }
    panel.append(section);
  }
  $("#panel").scrollTop = top;
}

/** Filtres choisis, retirables un par un, au-dessus des résultats. */
function renderActive(): void {
  const bar = $("#active");
  const chips: HTMLElement[] = [];
  for (const [id, label] of FACETS) {
    for (const v of chosen.get(id)!) {
      chips.push(button(`${label} : ${v}  ✕`, () => { chosen.get(id)!.delete(v); render(); }, { class: "tag-btn", title: "Retirer ce filtre" }));
    }
  }
  if (chips.length) chips.push(button("Tout effacer", () => { for (const s of chosen.values()) s.clear(); render(); }, { class: "tag-btn clear" }));
  bar.replaceChildren(...chips);
}

const grade = (score: number) => score >= 65 ? "good" : score >= 40 ? "fair" : "low";

function renderResults(): void {
  const list = $("#results");
  list.replaceChildren(...shown.slice(0, 300).map(o => {
    const m = match(o);
    const flags = [isNew(o) ? "nouveau" : "", toFollowUp(o) ? "à relancer" : "", isApplication(o) || o.status === "a-voir" ? "" : STATUS_LABEL[o.status], o.description ? "" : "texte absent"].filter(Boolean);
    const li = el("li", { class: `card st-${o.status}${o.id === selected ? " sel" : ""}` },
      el("div", { class: "what" },
        el("b", {}, o.title || "(sans titre)"),
        el("small", {}, [o.company, o.location, contractOf(o)].filter(Boolean).join(" · ")),
        el("small", { class: "date", title: o.date }, o.date ? `Publiée ${published(o.date, today())}` : "Date de publication inconnue"),
        ...flags.length ? [el("em", {}, flags.join(" · "))] : [],
        ...isApplication(o) ? [badge(o)] : []),
      el("span", { class: `score ${grade(m.score)}`, title: "Adéquation à mon profil, sur 100" }, String(m.score)));
    li.onclick = () => select(o.id);
    return li;
  }));
  if (!shown.length) {
    list.append(el("li", { class: "empty" }, data.offers.length
      ? "Aucune offre ne correspond. Retire un filtre ou décoche « Accessible junior »."
      : "Liste vide : « ↻ Actualiser » récupère les annonces."));
  }
}

/** Texte de l'annonce, avec les mots cherchés et les compétences surlignés. Uniquement des nœuds texte. */
function adText(o: Offer): HTMLElement {
  const box = el("div", { class: "ad" });
  let at = 0;
  const m = match(o);
  for (const [from, to] of highlights(o.description, query(), m.have.concat(m.missing).map(s => s.re))) {
    box.append(o.description.slice(at, from), el("mark", {}, o.description.slice(from, to)));
    at = to;
  }
  box.append(o.description.slice(at));
  return box;
}

type Editable = "title" | "company" | "location" | "date" | "type" | "url" | "description" | "notes";

function field(o: Offer, key: Editable, label: string): HTMLElement {
  const long = key === "description" || key === "notes";
  const input = long ? el("textarea", { rows: key === "notes" ? "3" : "8" }) : el("input", { type: key === "date" ? "date" : "text" });
  input.value = o[key];
  input.onchange = () => {
    o[key] = key === "url" ? safeUrl(input.value.trim()) : input.value;
    commit();
    // Le détail n'est pas reconstruit : le champ où l'on vient de passer garde le curseur.
    renderList();
  };
  return el("label", { class: "field" }, el("span", {}, label), input);
}

function chips(m: Match, mine: boolean): HTMLElement {
  const list = mine ? m.have : m.missing;
  return el("p", { class: "chips" }, ...list.map(s => {
    const taken = s.ues.filter(u => data.profile.ues.includes(u));
    const where = mine ? taken.join(", ") || "acquis hors UE" : s.ues.length ? `UE ${s.ues.join(", ")}` : "hors programme";
    return el("span", { class: mine ? "chip have" : "chip miss" }, s.label, el("small", {}, ` ${where}`));
  }), ...list.length ? [] : [el("small", {}, mine ? "aucune reconnue" : "rien")]);
}

function sites(o: Offer | null): HTMLElement {
  const q = encodeURIComponent(o?.title || "stage systèmes embarqués FPGA");
  return el("details", { class: "more-sites" }, el("summary", {}, "Chercher aussi chez d'autres employeurs"),
    el("p", { class: "sites" }, ...SITES.map(([name, url]) => el("a", { href: url(q), target: "_blank", rel: "noreferrer" }, name))));
}

async function copyDraft(o: Offer): Promise<void> {
  try {
    await navigator.clipboard.writeText(draftMessage(o, match(o), data.profile));
    ui.toast("Brouillon copié. Complète les crochets avant de l'envoyer.", { kind: "ok" });
  } catch {
    ui.toast("Copie refusée par le navigateur.", { kind: "error" });
  }
}

async function removeOffer(o: Offer): Promise<void> {
  const r = await ui.choose({ title: "Supprimer l'offre", message: `${o.title}\n\nSes notes sont perdues. « Masquer » la cache sans la supprimer.`, buttons: [{ id: "cancel", label: "Annuler" }, { id: "ok", label: "Supprimer", danger: true }] });
  if (r !== "ok") return;
  data.offers = data.offers.filter(x => x !== o);
  selected = null;
  commit();
  render();
}

function renderDetail(): void {
  const o = current();
  const props = $("#props");
  if (!o) {
    props.replaceChildren(el("article", {}, el("p", { class: "hint" }, "Choisis une offre pour lire l'annonce. La note sur 100 compare ses compétences à tes UE (menu ⋯ ▸ Mon profil SESI)."), sites(null)));
    return;
  }
  const m = match(o);
  const status = el("select", { "aria-label": "Suivi" }, ...STATUSES.map(s => el("option", { value: s }, STATUS_LABEL[s])));
  status.value = o.status;
  status.onchange = () => setStatus(o, status.value as Status);
  const actions = el("p", { class: "actions" });
  if (o.url) actions.append(el("a", { class: "open", id: "open", href: o.url, target: "_blank", rel: "noreferrer" }, "Voir sur le site ↗"));
  actions.append(status, button("Copier un message", () => void copyDraft(o)));
  const facts = [contractOf(o), m.years === null ? "" : `${m.years} an(s) d'expérience demandés`, m.junior ? "" : "plutôt senior", o.date && `publiée le ${o.date}`, o.source].filter(Boolean);
  const edit = el("details", { class: "edit" }, el("summary", {}, "Modifier l'offre"),
    field(o, "title", "Titre"), field(o, "company", "Entreprise"), field(o, "location", "Lieu (avec département)"), field(o, "type", "Contrat annoncé"),
    field(o, "date", "Publiée le"), field(o, "url", "Lien"), field(o, "description", "Texte de l'annonce"), button("Supprimer l'offre", () => void removeOffer(o)));
  const names = (list: Match["have"]) => list.map(x => x.label).join(", ");
  props.replaceChildren(el("article", {},
    el("h2", {}, o.title), el("p", { class: "where" }, [o.company, o.location].filter(Boolean).join(" · ")),
    el("p", { class: "hint" }, facts.join(" · ")), actions, followBlock(o),
    el("details", { class: "match" },
      el("summary", {}, el("b", { class: grade(m.score) }, `${m.score} / 100`), m.have.length ? ` · tu as : ${names(m.have)}` : "", m.missing.length ? ` · il manque : ${names(m.missing)}` : ""),
      el("p", { class: "hint" }, "Demandé, et tu l'as"), chips(m, true), el("p", { class: "hint" }, "Demandé, pas encore dans ton profil"), chips(m, false)),
    o.description ? adText(o)
      : el("p", { class: "hint" }, "Texte non récupéré pour cette offre. Ouvre-la sur le site, puis colle son texte dans « Modifier l'offre » pour la lire et la noter ici."),
    field(o, "notes", "Mes notes"), edit, sites(o)));
}

/** Filtres, résultats et compteur. */
function renderList(): void {
  const hits = index.search(query());
  shown = sortHits(hits.filter(h => passes(h.offer)), sort, o => match(o).score).map(h => h.offer);
  renderFacets(hits.map(h => h.offer));
  renderTabs();
  renderActive();
  renderResults();
  $("#st-count").textContent = `${shown.length} offre(s) sur ${data.offers.length}`;
}

/* ---------- Candidatures ---------- */

/** Étapes d'une candidature, dans l'ordre. « Intéressé » : pas encore envoyée. */
const STAGES: [Status, string][] = [["interesse", "À postuler"], ["postule", "Postulées"], ["entretien", "Entretien"], ["accepte", "Acceptées"], ["refuse", "Refusées"]];
const STAGE_NAME: Partial<Record<Status, string>> = { interesse: "À postuler", postule: "Envoyée", entretien: "Entretien", accepte: "Acceptée", refuse: "Refusée" };
const isApplication = (o: Offer) => STAGES.some(([s]) => s === o.status);
/** Filtre de la vue Candidatures. */
let stage: Status | "relance" | "" = "";

/** Où en est la candidature : envoyée, entretien, réponse. */
function progress(o: Offer): HTMLElement {
  const reached = ({ postule: 1, entretien: 2, accepte: 3, refuse: 3 } as Partial<Record<Status, number>>)[o.status] ?? 0;
  const interviewed = o.status !== "refuse" || !!o.history?.some(h => h.status === "entretien");
  return el("span", { class: "steps", title: STAGE_NAME[o.status] ?? "" },
    ...["Envoyée", "Entretien", "Réponse"].map((name, i) => el("i", { class: i < reached && (i !== 1 || interviewed) ? "done" : "" }, name)));
}

const badge = (o: Offer): HTMLElement => el("span", { class: `badge st-${o.status}` }, STAGE_NAME[o.status] ?? STATUS_LABEL[o.status]);

function showApplication(id: string): void {
  view = "candidatures";
  stage = "";
  $<HTMLInputElement>("#q").value = "";
  render();
  const row = document.querySelector<HTMLElement>(`#page tr[data-id="${CSS.escape(id)}"]`);
  row?.classList.add("focus");
  row?.scrollIntoView({ block: "nearest" });
}

/** Sur la fiche d'une offre : sa candidature, ou de quoi l'ajouter au suivi. */
function followBlock(o: Offer): HTMLElement {
  if (!isApplication(o)) return el("div", { class: "follow" }, el("span", { class: "hint" }, "Pas dans tes candidatures"),
    button("+ À postuler", () => setStatus(o, "interesse")), button("J'ai postulé", () => setStatus(o, "postule")));
  return el("div", { class: `follow st-${o.status}` }, badge(o), progress(o),
    el("span", { class: "hint" }, [o.appliedOn && `envoyée le ${o.appliedOn}`, o.cv && `CV : ${path.basename(o.cv)}`].filter(Boolean).join(" · ")),
    button("Voir dans Candidatures →", () => showApplication(o.id)));
}

async function pickCv(o: Offer): Promise<void> {
  const picked = await openDialog({ filters: [{ name: "CV", extensions: ["pdf", "docx", "doc", "odt"] }] });
  const file = Array.isArray(picked) ? picked[0] : picked;
  if (!file) return;
  o.cv = file;
  commit();
  render();
}

/** CV envoyé : un de ceux déjà utilisés, ou un fichier à choisir ; puis « ouvrir ». */
function cvCell(o: Offer): HTMLElement {
  const known = [...new Set(data.offers.map(x => x.cv).filter((x): x is string => !!x))];
  const select = el("select", { "aria-label": "CV envoyé", title: o.cv ?? "" },
    el("option", { value: "" }, "Aucun CV"), ...known.map(f => el("option", { value: f }, path.basename(f))), el("option", { value: "+" }, "Choisir un fichier…"));
  select.value = o.cv ?? "";
  select.onchange = () => {
    if (select.value === "+") { select.value = o.cv ?? ""; void pickCv(o); return; }
    o.cv = select.value;
    commit();
    render();
  };
  const box = el("span", { class: "cv" }, select);
  if (o.cv) box.append(button("Ouvrir", () => void shell.open(o.cv!).catch(e => ui.toast(`Impossible d'ouvrir le CV : ${(e as Error).message ?? e}`, { kind: "error" }))));
  return box;
}

function input(o: Offer, key: "appliedOn" | "nextOn" | "url" | "contact", type: string, label: string): HTMLInputElement {
  const i = el("input", { type, "aria-label": label, placeholder: label });
  i.value = o[key] ?? "";
  i.onchange = () => { o[key] = key === "url" ? safeUrl(i.value.trim()) : i.value; commit(); render(); };
  return i;
}

function statusSelect(o: Offer): HTMLSelectElement {
  const s = el("select", { "aria-label": "État", class: `st-${o.status}` }, ...STATUSES.map(x => el("option", { value: x }, STATUS_LABEL[x])));
  s.value = o.status;
  s.onchange = () => setStatus(o, s.value as Status);
  return s;
}

function addApplication(): void {
  const title = el("input", { type: "text", placeholder: "Poste" }), company = el("input", { type: "text", placeholder: "Entreprise" }), url = el("input", { type: "url", placeholder: "Lien de l'annonce" });
  const back = el("div", { class: "sheet-back" });
  const close = () => back.remove();
  const add = (): void => {
    if (!title.value.trim() && !company.value.trim()) { close(); return; }
    data.offers.push({ id: `manuel-${Date.now()}`, title: title.value.trim() || "Candidature", company: company.value.trim(), location: "", date: "", type: "", url: safeUrl(url.value.trim()), source: "ajout manuel", description: "", status: "postule", notes: "", addedAt: today(), appliedOn: today(), history: [{ on: today(), status: "postule" }] });
    commit();
    close();
    render();
  };
  back.append(el("div", { class: "profile paste", role: "dialog", "aria-modal": "true" }, el("h2", {}, "Nouvelle candidature"),
    el("label", { class: "field" }, title), el("label", { class: "field" }, company), el("label", { class: "field" }, url),
    el("p", { class: "actions" }, button("Ajouter", add, { class: "p" }), button("Annuler", close))));
  back.onkeydown = e => { if (e.key === "Escape") close(); if (e.key === "Enter" && (e.target as Element).tagName === "INPUT") add(); e.stopPropagation(); };
  document.body.append(back);
  title.focus();
}

function renderApplications(): void {
  const words = query().trim() ? new Set(index.search(query()).map(h => h.offer.id)) : null;
  const list = data.offers.filter(o => isApplication(o) && (!words || words.has(o.id))).sort((a, b) => STAGES.findIndex(([x]) => x === a.status) - STAGES.findIndex(([x]) => x === b.status) || b.appliedOn.localeCompare(a.appliedOn));
  const inStage = (o: Offer, s: typeof stage) => !s || (s === "relance" ? toFollowUp(o) : o.status === s);
  const filters: [typeof stage, string][] = [["", "Toutes"], ...STAGES, ["relance", "À relancer"]];
  const tiles = el("nav", { class: "stages" }, ...filters.map(([id, label]) => {
    const n = list.filter(o => inStage(o, id)).length;
    const tile = button("", () => { stage = id; render(); }, { class: `st-${id || "all"}${n ? "" : " empty"}`, "aria-pressed": String(stage === id) });
    tile.append(el("b", {}, String(n)), el("span", {}, label));
    return tile;
  }));
  const visible = list.filter(o => inStage(o, stage));
  const rows = visible.map(o => {
    const link = o.url ? el("a", { href: o.url, target: "_blank", rel: "noreferrer", title: o.url }, "Annonce ↗") : input(o, "url", "url", "Lien");
    return el("tr", { class: `st-${o.status}${toFollowUp(o) ? " due" : ""}`, "data-id": o.id },
      el("td", {}, button(o.title || "(sans titre)", () => { view = "offres"; chosen.get("status")!.clear(); render(); select(o.id); }, { class: "open-offer", title: "Voir l'annonce et les notes" }),
        el("small", {}, o.company || "Entreprise non précisée"), link),
      el("td", { class: "state" }, badge(o), progress(o), statusSelect(o)),
      el("td", {}, o.status === "interesse" ? button("J'ai postulé", () => setStatus(o, "postule"), { class: "p" }) : input(o, "appliedOn", "date", "Envoyée le")),
      el("td", {}, input(o, "nextOn", "date", "Relancer le"), ...toFollowUp(o) ? [el("em", {}, "à relancer")] : []),
      el("td", { class: "stack" }, cvCell(o), input(o, "contact", "text", "Contact")));
  });
  $("#page").replaceChildren(
    el("div", { class: "page-head" }, el("h2", {}, "Mes candidatures"),
      el("span", { class: "grow" }), button("+ Candidature", addApplication, { class: "p" })),
    tiles,
    visible.length ? el("table", {}, el("thead", {}, el("tr", {}, ...["Poste", "Où elle en est", "Envoyée le", "Relance", "CV et contact"].map(h => el("th", {}, h)))), el("tbody", {}, ...rows))
      : el("p", { class: "hint" }, list.length ? "Aucune candidature dans cette catégorie." : "Aucune candidature. Depuis une offre : « + À postuler » (touche i) ou « J'ai postulé » (touche p)."));
}

/* ---------- Entreprises à surveiller ---------- */

function renderCompanies(): void {
  const name = el("input", { type: "text", placeholder: "Entreprise" }), url = el("input", { type: "url", placeholder: "Lien de sa page carrières" });
  const add = (): void => {
    const n = name.value.trim();
    if (!n) return;
    data.watched = [...data.watched.filter(x => x.name.toLowerCase() !== n.toLowerCase()), { name: n, url: safeUrl(url.value.trim()), tracks: track || "ASC" }];
    commit();
    render();
  };
  for (const i of [name, url]) i.onkeydown = e => { if (e.key === "Enter") add(); };
  const q = query().trim().toLowerCase();
  const list = watchedFor(data.watched, track).filter(x => x.name.toLowerCase().includes(q))
    .map(x => ({ ...x, offers: offersOf(x.name, data.offers) })).sort((a, b) => b.offers.length - a.offers.length || a.name.localeCompare(b.name));
  const tabs: [Track | "", string][] = [["", "Tous les profils"], ...(Object.keys(TRACKS) as Track[]).map(t => [t, TRACKS[t]] as [Track, string])];
  $("#page").replaceChildren(
    el("div", { class: "page-head" }, el("h2", {}, "Entreprises à surveiller")),
    el("nav", { class: "tracks" }, ...tabs.map(([t, label]) => button(label, () => { track = t; render(); }, { "aria-pressed": String(track === t) }))),
    el("ul", { class: "companies" }, ...list.map(c => {
      const fresh = c.offers.filter(isNew).length;
      const li = el("li", {}, el("b", {}, c.name), el("small", {}, c.tracks.split("").join(" · ")),
        c.offers.length ? button(`${c.offers.length} offre(s)${fresh ? ` · ${fresh} nouvelle(s)` : ""}`, () => { view = "offres"; search(`entreprise:"${c.name}"`); }) : el("small", {}, "aucune offre chargée"));
      if (c.url) li.append(el("a", { href: c.url, target: "_blank", rel: "noreferrer" }, "Carrières ↗"));
      li.append(button("✕", () => { data.watched = data.watched.filter(x => x.name !== c.name); commit(); render(); }, { class: "icon remove", title: `Ne plus surveiller ${c.name}` }));
      return li;
    })),
    el("div", { class: "add-company" }, name, url, button("Ajouter", add)));
}

function render(): void {
  if (selected && !data.offers.some(o => o.id === selected)) selected = null;
  const offers = view === "offres";
  for (const b of document.querySelectorAll<HTMLElement>("#views button")) b.setAttribute("aria-pressed", String(b.dataset.to === view));
  for (const id of ["#ws", "#props", "#filters", "#side", ".vsplit"]) $(id).hidden = !offers;
  $("#page").hidden = offers;
  if (offers) { renderList(); renderDetail(); }
  else if (view === "candidatures") renderApplications();
  else renderCompanies();
}

function select(id: string): void {
  selected = id;
  renderResults();
  renderDetail();
  $("#props").scrollTop = 0;
  document.querySelector(".card.sel")?.scrollIntoView({ block: "nearest" });
}

function search(q: string): void {
  $<HTMLInputElement>("#q").value = q;
  selected = null;
  render();
  if (shown[0]) select(shown[0].id);
}

function addOffer(): void {
  const o: Offer = { id: `manuel-${Date.now()}`, title: "Nouvelle offre", company: "", location: "", date: "", type: "", url: "", source: "ajout manuel", description: "", status: "interesse", notes: "", addedAt: today(), appliedOn: "" };
  data.offers.push(o);
  for (const set of chosen.values()) set.clear();
  commit();
  search("");
  select(o.id);
  document.querySelector<HTMLDetailsElement>("#props .edit")!.open = true;
  const title = document.querySelector<HTMLInputElement>("#props .edit input");
  title?.focus();
  title?.select();
}

/** Fenêtre « Coller une annonce » : le texte d'une page entière devient une offre, notée comme les autres. */
function pasteAd(): void {
  const back = el("div", { class: "sheet-back" });
  const box = el("div", { class: "profile paste", role: "dialog", "aria-modal": "true", "aria-label": "Coller une annonce" });
  back.append(box);
  const area = el("textarea", { rows: "16", placeholder: "Sélectionne toute la page de l'annonce (Ctrl+A), copie (Ctrl+C), colle ici (Ctrl+V).", spellcheck: "false" });
  const close = () => back.remove();
  const add = (): void => {
    if (!area.value.trim()) { close(); return; }
    const o = parsePasted(area.value);
    const known = data.offers.find(x => x.title === o.title && x.company === o.company);
    if (!known) { data.offers.push(o); for (const set of chosen.values()) set.clear(); commit(); }
    close();
    search("");
    select((known ?? o).id);
    if (!known && !o.company) {
      document.querySelector<HTMLDetailsElement>("#props .edit")!.open = true;
      ui.toast("Offre ajoutée. Vérifie l'entreprise et le lieu.", { kind: "ok" });
    } else ui.toast(known ? "Cette offre était déjà dans la liste." : "Offre ajoutée.", { kind: "ok" });
  };
  box.append(el("h2", {}, "Coller une annonce"),
    el("p", { class: "hint" }, "Le titre, le lieu, le contrat, le lien et le texte sont reconnus automatiquement ; tu corriges ensuite si besoin."),
    area, el("p", { class: "actions" }, button("Ajouter à ma liste", add, { class: "p" }), button("Annuler", close)));
  back.onkeydown = e => { if (e.key === "Escape") close(); e.stopPropagation(); };
  document.body.append(back);
  area.focus();
}

async function importFile(): Promise<void> {
  const file = await openDialog({ defaultPath: doc.dir, filters: [{ name: "Offres (JSON)", extensions: ["json"] }] });
  if (!file) return;
  try {
    const r = merge(data.offers, parseOffers(await fs.readText(file)).map(o => ({ ...o, addedAt: today() })));
    data.offers = r.offers;
    commit();
    render();
    ui.toast(`${r.added} offre(s) ajoutée(s).`, { kind: "ok" });
  } catch (e) {
    ui.toast(`Import impossible : ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

async function refresh(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  const b = $<HTMLButtonElement>("#refresh");
  b.disabled = true;
  try {
    const found = await fetchOffers(url => fetch(url), new Set(data.offers.map(o => o.id)), m => { $("#st-info").textContent = m; });
    // Fusion à la fin : ce qui a été modifié pendant le chargement est gardé.
    const r = merge(data.offers, found.offers.map(o => ({ ...o, addedAt: today() })));
    data.offers = r.offers;
    commit();
    renderList();
    ui.toast(`${r.added} nouvelle(s) offre(s).${found.errors.length ? `\n${found.errors.join("\n")}` : ""}`, { kind: found.errors.length ? "warn" : "ok" });
  } catch (e) {
    ui.toast(`Actualisation impossible : ${(e as Error).message}`, { kind: "error" });
  } finally {
    refreshing = false;
    b.disabled = false;
    $("#st-info").textContent = "";
  }
}

/** Panneau « Mon profil SESI » : UE suivies, compétences en plus, régions et contrats cherchés. */
function editProfile(): void {
  const draft: Profile = structuredClone(data.profile);
  const back = el("div", { class: "sheet-back" });
  const box = el("div", { class: "profile", role: "dialog", "aria-modal": "true", "aria-label": "Mon profil SESI" });
  back.append(box);
  const toggles = (title: string, items: [value: string, label: string][], list: string[]) =>
    el("fieldset", {}, el("legend", {}, title), ...items.map(([value, label]) => {
      const c = el("input", { type: "checkbox" });
      c.checked = list.includes(value);
      c.onchange = () => { const i = list.indexOf(value); if (c.checked && i < 0) list.push(value); else if (!c.checked && i >= 0) list.splice(i, 1); };
      return el("label", { class: "check" }, c, label);
    }));
  const close = () => back.remove();
  const focus = el("select", { "aria-label": "Cœur de cible" }, ...(Object.keys(FOCUS_LABEL) as Focus[]).map(f => el("option", { value: f }, FOCUS_LABEL[f])));
  focus.value = draft.focus;
  focus.onchange = () => { draft.focus = focus.value as Focus; };
  const paint = (): void => box.replaceChildren(
    el("h2", {}, "Mon profil SESI"),
    el("p", { class: "actions" }, el("span", { class: "hint" }, "Cocher les UE d'un profil :"),
      ...(Object.keys(TRACKS) as Track[]).map(t => button(TRACKS[t], () => { draft.ues = [...new Set([...draft.ues, ...uesOfTrack(t)])]; paint(); })),
      button("Tout décocher", () => { draft.ues = []; paint(); })),
    el("p", { class: "actions" }, el("span", { class: "hint" }, "Je cherche d'abord :"), focus),
    el("div", { class: "cols" }, ...(["S1", "S2", "S3"] as const).map(s =>
      toggles(s === "S3" ? "M2 · S3" : `M1 · ${s}`, UES.filter(u => u.semester === s).map(u => [u.code, `${u.code} — ${u.name}`]), draft.ues))),
    toggles("Compétences acquises ailleurs (projets, licence, stages)", SKILLS.map(s => [s.label, s.label]), draft.skills),
    el("div", { class: "cols" },
      toggles("Régions préférées (aucune cochée : mobile partout)", REGION_NAMES.map(r => [r, r]), draft.regions),
      toggles("Contrats cherchés", ["Stage", "CDI", "CDD / intérim", "Alternance"].map(c => [c, c]), draft.contracts)),
    el("p", { class: "actions" }, button("Enregistrer", () => { data.profile = draft; commit(); render(); close(); }, { class: "p" }), button("Annuler", close)));
  paint();
  back.onkeydown = e => { if (e.key === "Escape") close(); e.stopPropagation(); };
  document.body.append(back);
  box.querySelector<HTMLElement>("button")?.focus();
}

async function saveSearch(): Promise<void> {
  const q = query().trim();
  if (!q) { ui.toast("Tape d'abord une recherche."); return; }
  const name = (await ui.ask({ title: "Enregistrer la recherche", value: q }))?.trim();
  if (!name) return;
  data.searches = [...data.searches.filter(s => s.name !== name), { name, query: q }];
  commit();
  renderPresets();
}

/* ---------- Liste latérale : largeur et affichage ---------- */

const SIDE_WIDTH = "fabric.elastic.side.width", SIDE_HIDDEN = "fabric.elastic.side.hidden";

function applySide(): void {
  const app = $("#app"), off = localStorage.getItem(SIDE_HIDDEN) === "oui", width = Number(localStorage.getItem(SIDE_WIDTH));
  app.classList.toggle("no-side", off);
  if (off) app.style.setProperty("--list-w", "0px");
  else if (width) app.style.setProperty("--list-w", `${Math.min(width, innerWidth * .6)}px`);
  else app.style.removeProperty("--list-w");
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
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "b" && view === "offres") { e.preventDefault(); toggleSide(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector(".sheet-back, .fx-back")) return;
  const target = e.target as HTMLElement;
  const inSearch = target.id === "q";
  const typing = /INPUT|TEXTAREA|SELECT/.test(target.tagName);
  if (e.key === "/" && !typing) { e.preventDefault(); $("#q").focus(); return; }
  if (!inSearch && typing) return;
  if (view !== "offres") return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const i = shown.findIndex(o => o.id === selected) + (e.key === "ArrowDown" ? 1 : -1);
    const next = shown[Math.max(0, Math.min(shown.length - 1, i))];
    if (next) select(next.id);
  } else if (e.key === "Enter" && target.tagName !== "BUTTON" && target.tagName !== "A") document.querySelector<HTMLAnchorElement>("#open")?.click();
  else if (e.key === "Escape" && inSearch) target.blur();
  else if (!inSearch) {
    const o = current();
    const status = ({ i: "interesse", p: "postule", x: "masque" } as const)[e.key as "i" | "p" | "x"];
    if (o && status) { e.preventDefault(); setStatus(o, status); }
  }
}

function load(text: string): void {
  data = parseFile(text);
  analyse();
}

async function main(): Promise<void> {
  const session = await openDocument({
    tool: "elastic-search", toolName: "Elastic Search", suffix: ".jobs.json", label: "Offres d'emploi",
    create: async () => ({ text: writeFile(parseFile("")), name: "offres" })
  });
  if (!session) return;
  doc = session;
  // Fichier illisible : on s'arrête avant toute écriture, pour ne pas l'écraser.
  try { load(doc.text); }
  catch (e) { await ui.alertBox("Fichier illisible", (e as Error).message); return; }
  buildShell();
  const junior = el("input", { type: "checkbox" });
  junior.checked = juniorOnly;
  junior.onchange = () => { juniorOnly = junior.checked; render(); };
  $("#panel").append(
    el("select", { id: "presets", "aria-label": "Recherches prêtes" }),
    el("select", { id: "sort", "aria-label": "Tri" }, el("option", { value: "adequation" }, "Trier par adéquation"), el("option", { value: "pertinence" }, "Trier par pertinence"), el("option", { value: "date" }, "Les plus récentes d'abord")),
    el("label", { class: "check", title: "Cache les intitulés senior et les annonces qui demandent 3 ans ou plus" }, junior, "Accessible junior"),
    el("div", { id: "facets" }));
  renderPresets();
  $("#filters").onclick = () => popup("panel");
  $("#menu").onclick = () => popup("more");
  $("#more").addEventListener("click", () => popup(null));
  addEventListener("pointerdown", e => { if (!(e.target as Element).closest("#panel,#more,#filters,#menu")) popup(null); }, true);
  addEventListener("keydown", e => { if (e.key === "Escape") popup(null); });
  doc.onReload(text => {
    try { load(text); renderPresets(); render(); }
    catch (e) { ui.toast(`Fichier modifié mais illisible : ${(e as Error).message}`, { kind: "error" }); }
  });
  setupSide();
  $("#q").oninput = () => { selected = null; render(); };
  for (const b of document.querySelectorAll<HTMLElement>("#views button")) b.onclick = () => { view = b.dataset.to as View; $<HTMLInputElement>("#q").value = ""; popup(null); render(); };
  const presets = $<HTMLSelectElement>("#presets");
  presets.onchange = () => { search(presets.value); presets.value = ""; presets.blur(); };
  $<HTMLSelectElement>("#sort").onchange = e => { sort = (e.target as HTMLSelectElement).value as Sort; render(); };
  $("#save-search").onclick = () => void saveSearch();
  $("#refresh").onclick = () => void refresh();
  $("#profile").onclick = editProfile;
  $("#add").onclick = addOffer;
  $("#paste").onclick = pasteAd;
  $("#import").onclick = () => void importFile();
  addEventListener("keydown", keys);
  render();
  if (shown[0]) select(shown[0].id);
}

void main();
