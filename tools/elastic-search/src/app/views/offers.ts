/** Vue « Offres » : liste filtrée et triée, fiche de l'offre sélectionnée. */

import { fs, path, saveDialog, shell, ui } from "../../../../../sdk/index.ts";
import { employerType, factsOf } from "../../core/employers.ts";
import { subjectSheet } from "../../core/export.ts";
import { contractOf, domainsOf, fold, freshnessOf, isOld, regionOf, safeUrl, similarKey, STATUS_LABEL, STATUSES, today, toFollowUp, type Offer, type Status } from "../../core/offers.ts";
import { highlights, sortHits } from "../../core/search.ts";
import { levelOk, TRACKS, type Match, type Skill } from "../../core/sesi.ts";
import { published } from "../../core/tracking.ts";
import { completeByPaste, copyDraft, editDraft } from "../modals.ts";
import { $, app, badge, button, commit, commitSoon, current, el, isApplication, isNew, match, query, setStatus, st } from "../state.ts";
import { followBlock } from "./applications.ts";

export const PRESETS: [string, string][] = [
  ["Stage FPGA", "contrat:stage competence:fpga"],
  ["ASIC / VLSI", "competence:asic"],
  ["SoC", "competence:soc"],
  ["Vérification", "competence:vérification"],
  ["Conception numérique RTL", "competence:rtl"],
  ["Circuits analogiques", "competence:analogique"],
  ["Noyau et drivers Linux", "competence:\"noyau linux\""],
  ["CDI embarqué", "contrat:cdi embarqué"],
  ["VIE ou thèse", "contrat:vie|thèse"]
];

/** Employeurs sans API exploitable et sites généralistes : liens. Seuls les mots cherchés partent dans l'adresse. */
const SITES: [string, (q: string) => string][] = [
  ["Safran", () => "https://www.safran-group.com/fr/offres"],
  ["Renesas", () => "https://www.renesas.com/en/about/careers"],
  ["Microchip", () => "https://careers.microchip.com/"],
  ["CNRS (stages, thèses)", () => "https://emploi.cnrs.fr/"],
  ["Inria", () => "https://jobs.inria.fr/public/classic/fr/offres"],
  ["Nvidia", q => `https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite?q=${q}`],
  ["Synopsys", () => "https://careers.synopsys.com/"],
  ["Cadence", q => `https://cadence.wd1.myworkdayjobs.com/External_Careers?q=${q}`],
  ["LIP6 (stages de labo)", () => "https://largo.lip6.fr/offres-demploi/"],
  ["Indeed", q => `https://fr.indeed.com/jobs?q=${q}`],
  ["LinkedIn", q => `https://www.linkedin.com/jobs/search/?keywords=${q}`],
  ["Welcome to the Jungle", q => `https://www.welcometothejungle.com/fr/jobs?query=${q}`],
  ["APEC", q => `https://www.apec.fr/candidat/recherche-emploi.html/emploi?motsCles=${q}`]
];

export const FACETS: [id: string, label: string, values: (o: Offer) => string[]][] = [
  ["axis", "Axe", o => [match(o).axis]],
  ["flag", "Alertes", o => [...isNew(o) ? ["Nouveau aujourd'hui"] : [], ...toFollowUp(o) ? ["À relancer"] : [], ...o.gone ? ["Plus en ligne"] : []]],
  ["status", "Suivi", o => [STATUS_LABEL[o.status]]],
  ["contract", "Contrat", o => [contractOf(o)]],
  ["employer", "Type d'employeur", o => [employerType(o.company)]],
  ["fresh", "Fraîcheur", o => [freshnessOf(o.date)]],
  ["track", "Profil SESI", o => match(o).tracks.map(t => TRACKS[t])],
  ["domain", "Domaine", domainsOf],
  ["region", "Région", o => [regionOf(o.location)]],
  ["company", "Entreprise", o => [o.company || "Non précisée"]]
];
for (const [id] of FACETS) st.chosen.set(id, new Set());

/* ---------- Masquer, avec retour en arrière ---------- */

let undo: (() => void) | null = null;

/** Masque des offres pas encore suivies, passe à la suivante et propose d'annuler (bouton du message, ou Ctrl+Z). */
function hideAll(list: Offer[], message: string, after?: { undo: () => void }): void {
  const first = list[0];
  if (!first) return;
  const saved = list.map(o => ({ o, status: o.status, history: o.history }));
  const at = st.shown.findIndex(x => x.id === first.id);
  for (const o of list) {
    if (o.status !== "masque") o.history = [...o.history ?? [], { on: today(), status: "masque" }];
    o.status = "masque";
  }
  commit();
  app.render();
  const next = st.shown[Math.min(Math.max(at, 0), st.shown.length - 1)];
  if (next) app.select(next.id);
  const toast = ui.toast(message, { actions: [{ label: "Annuler (Ctrl+Z)", run: () => undo?.() }], ms: 8000 });
  undo = () => {
    undo = null;
    toast.close();
    for (const s of saved) { s.o.status = s.status; s.o.history = s.history; }
    after?.undo();
    commit();
    app.render();
    app.select(first.id);
  };
}

/** Masque l'offre et ses doublons (même poste, autres villes) pas encore suivis. */
export function hide(o: Offer): void {
  const key = similarKey(o);
  const twins = st.data.offers.filter(x => x !== o && x.status === "a-voir" && similarKey(x) === key);
  hideAll([o, ...twins], `Offre masquée${twins.length ? ` avec ${twins.length} doublon(s)` : ""} : ${o.title}`);
}

/** Écarte une entreprise : ses offres pas encore suivies sont masquées, ses prochaines arriveront masquées. */
function hideCompany(o: Offer): void {
  const name = o.company.trim();
  if (!name) return;
  const list = st.data.offers.filter(x => fold(x.company) === fold(name) && (x.status === "a-voir" || x === o));
  const blocked = [...st.data.blocked];
  st.data.blocked = [...new Set([...st.data.blocked, name])];
  hideAll(list, `${name} écartée : ${list.length} offre(s) masquée(s). Ses nouvelles offres arriveront masquées (Entreprises pour revenir).`,
    { undo: () => { st.data.blocked = blocked; } });
}

export const undoHide = (): boolean => { if (!undo) return false; undo(); return true; };

/* ---------- Liste ---------- */

/** Onglets au-dessus de la liste : un raccourci sur le filtre « Suivi ». */
const TABS: [label: string, status: Status | ""][] = [["Toutes", ""], ["Intéressé", "interesse"], ["Postulé", "postule"], ["Entretien", "entretien"], ["Masquées", "masque"]];

function renderTabs(): void {
  const set = st.chosen.get("status")!;
  $("#tabs").replaceChildren(...TABS.map(([label, status]) => {
    const name = status ? STATUS_LABEL[status] : "";
    const on = status ? set.size === 1 && set.has(name) : !set.size;
    const n = status ? st.data.offers.filter(o => o.status === status).length : 0;
    return button(n ? `${label} ${n}` : label, () => { set.clear(); if (name) set.add(name); st.selected = null; app.render(); }, { "aria-pressed": String(on) });
  }));
}

export function renderPresets(): void {
  const select = $<HTMLSelectElement>("#presets");
  const option = ([name, q]: [string, string]) => el("option", { value: q }, name);
  select.replaceChildren(el("option", { value: "" }, "Recherches prêtes…"),
    el("optgroup", { label: "SESI" }, ...PRESETS.map(option)),
    ...st.data.searches.length ? [el("optgroup", { label: "Mes recherches" }, ...st.data.searches.map(s => option([s.name, s.query])))] : []);
}

/** Offres qui passent les filtres, sauf celui de la facette `except` (pour compter ses valeurs). */
export function passes(o: Offer, except = ""): boolean {
  // « Junior » ne cache jamais une offre qu'on suit déjà.
  if (o.status === "a-voir" && !levelOk(o, match(o).years, st.level)) return false;
  if (o.status === "masque" && !st.chosen.get("status")!.has(STATUS_LABEL.masque)) return false;
  return FACETS.every(([id, , values]) => {
    const set = st.chosen.get(id)!;
    return id === except || !set.size || values(o).some(v => set.has(v));
  });
}

function renderFacets(found: Offer[]): void {
  const panel = $("#facets");
  const top = $("#panel").scrollTop;
  panel.replaceChildren();
  const active = [...st.chosen.values()].reduce((n, set) => n + set.size, 0);
  $("#filters").textContent = active ? `Filtres · ${active}` : "Filtres";
  for (const [id, label, values] of FACETS) {
    const set = st.chosen.get(id)!;
    const counts = new Map<string, number>([...set].map(v => [v, 0]));
    for (const o of found) {
      // « Masqué » reste comptée : c'est le seul chemin pour revoir une offre masquée.
      if (!passes(o, id) && !(id === "status" && o.status === "masque")) continue;
      for (const v of values(o)) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    if (!counts.size) continue;
    const section = el("details", { class: "facet-group" }, el("summary", {}, label, ...set.size ? [el("em", {}, ` ${set.size}`)] : []));
    section.open = st.opened.has(id) || set.size > 0;
    section.ontoggle = () => { if (section.open) st.opened.add(id); else if (!set.size) st.opened.delete(id); };
    for (const [v, n] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, id === "company" ? 12 : 20)) {
      const b = button("", () => { if (!set.delete(v)) set.add(v); app.render(); }, { class: "facet", "aria-pressed": String(set.has(v)) });
      b.append(el("span", {}, v), el("small", {}, String(n)));
      section.append(b);
    }
    panel.append(section);
  }
  $("#panel").scrollTop = top;
}

/** Filtres choisis, retirables un par un, au-dessus des résultats. */
function renderActive(): void {
  const chips: HTMLElement[] = [];
  for (const [id, label] of FACETS) {
    for (const v of st.chosen.get(id)!) {
      chips.push(button(`${label} : ${v}  ✕`, () => { st.chosen.get(id)!.delete(v); app.render(); }, { class: "tag-btn", title: "Retirer ce filtre" }));
    }
  }
  if (chips.length) chips.push(button("Tout effacer", () => { for (const s of st.chosen.values()) s.clear(); app.render(); }, { class: "tag-btn clear" }));
  $("#active").replaceChildren(...chips);
}

const grade = (score: number) => score >= 65 ? "good" : score >= 40 ? "fair" : "low";

function card(o: Offer): HTMLElement {
  const m = match(o);
  const twins = st.twins.get(o.id) ?? [];
  const kind = employerType(o.company);
  const flags = [isNew(o) ? "nouveau" : "", toFollowUp(o) ? "à relancer" : "", o.gone ? "plus en ligne" : "", isOld(o) ? "ancienne" : "",
    isApplication(o) || o.status === "a-voir" ? "" : STATUS_LABEL[o.status], o.description ? "" : "à compléter"].filter(Boolean);
  const li = el("li", { class: `card st-${o.status}${o.id === st.selected ? " sel" : ""}${o.gone ? " gone" : ""}`, "data-id": o.id },
    el("div", { class: "what" },
      el("b", {}, o.title || "(sans titre)"),
      el("small", {}, [o.company, o.location, contractOf(o), kind === "Client final / industriel" ? "" : kind.split(" / ")[0]].filter(Boolean).join(" · ")),
      ...twins.length ? [el("small", { class: "twins", title: twins.map(t => t.location).join(", ") }, `+ ${twins.length} autre(s) lieu(x) : ${twins.map(t => t.location || "?").join(", ")}`)] : [],
      el("small", { class: "date", title: o.date }, o.date ? `Publiée ${published(o.date, today())}` : "Date de publication inconnue"),
      ...flags.length ? [el("em", {}, flags.join(" · "))] : [],
      ...isApplication(o) ? [badge(o)] : []),
    el("span", { class: `score ${grade(m.score)}${m.guess ? " guess" : ""}`, title: m.guess ? "Note estimée sur le seul titre (texte absent), sur 100" : "Adéquation à mon profil, sur 100" }, String(m.score)));
  li.onclick = () => app.select(o.id);
  return li;
}

/** Cartes construites par paquets : une liste de milliers d'offres reste fluide, et rien n'est coupé sans le dire. */
export function renderResults(): void {
  const list = $("#results");
  const cut = Math.max(st.limit, st.shown.findIndex(o => o.id === st.selected) + 1);
  list.replaceChildren(...st.shown.slice(0, cut).map(card));
  if (st.shown.length > cut) {
    const rest = st.shown.length - cut;
    const more = button(`Afficher ${Math.min(rest, 150)} de plus (${rest} restantes)`, () => { st.limit = cut + 150; renderResults(); }, { class: "more-results" });
    list.append(el("li", { class: "more" }, more));
    // Arrivé en bas de la liste : la suite se charge seule.
    new IntersectionObserver((seen, obs) => { if (seen.some(x => x.isIntersecting)) { obs.disconnect(); more.click(); } }, { root: list }).observe(more);
  }
  if (!st.shown.length) {
    list.append(el("li", { class: "empty" }, st.data.offers.length
      ? "Aucune offre ne correspond. Retire un filtre, ou élargis l'expérience demandée en haut de la liste."
      : "Liste vide : « ↻ Actualiser » récupère les annonces."));
  }
}

/** Filtres, résultats et compteur. */
export function renderList(): void {
  const hits = st.index.search(query());
  const sorted = sortHits(hits.filter(h => passes(h.offer)), st.sort, o => match(o).score).map(h => h.offer);
  // Même poste, même employeur, autres villes : une seule carte (la mieux placée), les autres lieux dessous.
  const first = new Map<string, Offer>();
  st.twins = new Map();
  st.shown = sorted.filter(o => {
    const key = similarKey(o), rep = first.get(key);
    if (!rep) { first.set(key, o); return true; }
    if (o.id === st.selected) return true;
    st.twins.set(rep.id, [...st.twins.get(rep.id) ?? [], o]);
    return false;
  });
  const grouped = sorted.length - st.shown.length;
  renderFacets(hits.map(h => h.offer));
  renderTabs();
  renderActive();
  renderResults();
  $("#st-count").textContent = `${st.shown.length} offre(s) sur ${st.data.offers.length}${grouped ? ` · ${grouped} doublon(s) regroupé(s)` : ""}`;
  renderMode();
}

/** Boutons Stage / CDI / Tout : un raccourci sur le filtre « Contrat ». */
export function renderMode(): void {
  const set = st.chosen.get("contract")!;
  for (const b of document.querySelectorAll<HTMLElement>("#mode button")) {
    const v = b.dataset.mode!;
    b.setAttribute("aria-pressed", String(v ? set.size === 1 && set.has(v) : !set.size));
  }
}

/* ---------- Fiche ---------- */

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

type Editable = "title" | "company" | "location" | "date" | "type" | "url" | "description" | "notes" | "salary" | "remote" | "start" | "duration" | "notice";

/**
 * Champ modifiable. Chaque frappe est gardée (enregistrée après une pause, et avant toute fermeture) ; en quittant
 * le champ, la fiche est refaite (titre, note…) et le curseur retrouve le champ où l'on est passé.
 */
function field(o: Offer, key: Editable, label: string, guess = ""): HTMLElement {
  const long = key === "description" || key === "notes";
  const input = long ? el("textarea", { rows: key === "notes" ? "3" : "8", "data-key": key }) : el("input", { type: key === "date" ? "date" : "text", "data-key": key });
  input.value = o[key] ?? "";
  if (guess) input.placeholder = `lu dans l'annonce : ${guess}`;
  input.oninput = () => {
    if (key !== "url") o[key] = input.value;
    commitSoon();
  };
  input.onchange = () => {
    o[key] = key === "url" ? safeUrl(input.value.trim()) : input.value;
    if (!o[key] && !["title", "company", "location", "date", "type", "url", "description", "notes"].includes(key)) delete o[key];
    commit();
    app.renderList();
    // Après le déplacement du focus : on sait alors vers quel champ l'utilisateur est allé.
    setTimeout(() => {
      if (current() !== o) return;
      const to = (document.activeElement as HTMLElement | null)?.dataset.key;
      const scroll = $("#props").scrollTop;
      renderDetail();
      $("#props").scrollTop = scroll;
      if (to) document.querySelector<HTMLElement>(`#props [data-key="${to}"]`)?.focus();
    });
  };
  return el("label", { class: "field" }, el("span", {}, label), input);
}

/** « J'ai cette compétence » : ajoutée au profil, toutes les notes sont refaites. */
function addSkill(s: Skill): void {
  st.data.profile.skills = [...new Set([...st.data.profile.skills, s.label])];
  commit();
  app.render();
  ui.toast(`« ${s.label} » ajoutée à ton profil.`, { kind: "ok" });
}

function chips(m: Match, mine: boolean): HTMLElement {
  const list = mine ? m.have : m.missing;
  return el("p", { class: "chips" }, ...list.map(s => {
    const taken = s.ues.filter(u => st.data.profile.ues.includes(u));
    const where = mine ? taken.join(", ") || "acquis hors UE" : s.ues.length ? `UE ${s.ues.join(", ")}` : "hors programme";
    const plus = m.bonus.has(s.label);
    const chip = el(mine ? "span" : "button", { class: `${mine ? "chip have" : "chip miss"}${plus ? " plus" : ""}`,
      title: [plus ? "Cité comme « un plus » : compte moitié moins." : "", mine ? "" : "Clic : je l'ai (ajoutée au profil)"].filter(Boolean).join(" ") },
      s.label, el("small", {}, ` ${where}${plus ? " · un plus" : ""}`));
    if (!mine) chip.onclick = () => addSkill(s);
    return chip;
  }), ...list.length ? [] : [el("small", {}, mine ? "aucune reconnue" : "rien")]);
}

/** Ligne visible sans clic : compétences exigées que j'ai (✓), qui manquent (✗), « un plus » (+). */
function quickMatch(m: Match): HTMLElement {
  const required = (list: Skill[]) => list.filter(s => !m.bonus.has(s.label));
  const tag = (s: Skill, mark: string, cls: string) => el("span", { class: `q ${cls}` }, `${mark} ${s.label}`);
  const plus = [...m.have, ...m.missing].filter(s => m.bonus.has(s.label));
  return el("p", { class: "quick" },
    ...required(m.missing).slice(0, 5).map(s => tag(s, "✗", "miss")),
    ...required(m.have).slice(0, 5).map(s => tag(s, "✓", "have")),
    ...plus.slice(0, 3).map(s => tag(s, "+", "plus")));
}

/** Fiche sujet du stage (Markdown), pour la validation pédagogique. */
async function exportSubject(o: Offer): Promise<void> {
  const target = await saveDialog({
    title: "Fiche sujet pour le responsable de stage", defaultPath: path.join(st.doc.dir, `sujet - ${(o.company || "stage").replace(/[\\/:*?"<>|]/g, "")}.md`),
    filters: [{ name: "Markdown", extensions: ["md"] }]
  });
  if (!target) return;
  try {
    await fs.writeText(target, subjectSheet(o, match(o), factsOf(o), st.data.profile.name));
    ui.toast("Fiche sujet enregistrée.", { kind: "ok", actions: [{ label: "Ouvrir", run: () => void shell.open(target) }] });
  } catch (e) {
    ui.toast(`Enregistrement impossible : ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

function sites(o: Offer | null): HTMLElement {
  const q = encodeURIComponent(o?.title || "stage systèmes embarqués FPGA");
  return el("details", { class: "more-sites" }, el("summary", {}, "Chercher aussi chez d'autres employeurs"),
    el("p", { class: "sites" }, ...SITES.map(([name, url]) => el("a", { href: url(q), target: "_blank", rel: "noreferrer" }, name))));
}

async function removeOffer(o: Offer): Promise<void> {
  const r = await ui.choose({ title: "Supprimer l'offre", message: `${o.title}\n\nSes notes sont perdues. « Masquer » la cache sans la supprimer.`, buttons: [{ id: "cancel", label: "Annuler" }, { id: "ok", label: "Supprimer", danger: true }] });
  if (r !== "ok") return;
  st.data.offers = st.data.offers.filter(x => x !== o);
  st.selected = null;
  commit();
  app.render();
}

export function renderDetail(): void {
  const o = current();
  const props = $("#props");
  if (!o) {
    props.replaceChildren(el("article", {}, el("p", { class: "hint" }, "Choisis une offre pour lire l'annonce. La note sur 100 compare ses compétences à tes UE (bouton « Profil » en haut)."), sites(null)));
    return;
  }
  const m = match(o);
  const status = el("select", { "aria-label": "Suivi" }, ...STATUSES.map(s => el("option", { value: s }, STATUS_LABEL[s])));
  status.value = o.status;
  status.onchange = () => { if (status.value === "masque") hide(o); else setStatus(o, status.value as Status); };
  const actions = el("p", { class: "actions" });
  if (o.url) actions.append(el("a", { class: "open", id: "open", href: o.url, target: "_blank", rel: "noreferrer" }, "Voir sur le site ↗"));
  actions.append(status, button("Message de candidature…", () => editDraft(o), { title: "Brouillon à relire, en français ou en anglais (c : copie directe)" }));
  if (toFollowUp(o)) actions.append(button("Relancer…", () => editDraft(o, "relance", () => followedUp(o)), { class: "p" }));
  const stage = contractOf(o) === "Stage";
  if (stage) actions.append(button("Fiche sujet", () => void exportSubject(o), { title: "Récapitulatif Markdown à envoyer au responsable du M2 pour valider le sujet" }));
  const read = factsOf(o), kind = employerType(o.company);
  const facts = [contractOf(o), kind, m.years === null ? "" : `${m.years} an(s) d'expérience demandés`, m.junior ? "" : "plutôt senior",
    o.date && `publiée le ${o.date}${isOld(o) ? " (ancienne)" : ""}`, o.source, o.gone ? `plus en ligne depuis le ${o.gone}` : ""].filter(Boolean);
  const terms = [
    stage && (o.duration || read.duration) ? `durée ${o.duration || read.duration}` : "",
    o.start || read.start ? `début ${o.start || read.start}` : "",
    o.salary || read.pay ? `${stage ? "gratification" : "rémunération"} ${o.salary || read.pay}` : "",
    o.remote || read.remote ? `télétravail ${o.remote || read.remote}` : "",
    read.preHire ? "embauche possible à l'issue" : "",
    o.notice ? `préavis ${o.notice}` : ""
  ].filter(Boolean);
  const edit = el("details", { class: "edit" }, el("summary", {}, "Modifier l'offre"),
    field(o, "title", "Titre"), field(o, "company", "Entreprise"), field(o, "location", "Lieu (avec département)"), field(o, "type", "Contrat annoncé"),
    field(o, "date", "Publiée le"), field(o, "url", "Lien"),
    el("div", { class: "terms" }, field(o, "salary", stage ? "Gratification" : "Rémunération / fourchette", read.pay), field(o, "remote", "Télétravail", read.remote),
      field(o, "start", "Début", read.start), field(o, "duration", "Durée", read.duration), ...stage ? [] : [field(o, "notice", "Préavis / disponibilité")]),
    field(o, "description", "Texte de l'annonce"), button("Supprimer l'offre", () => void removeOffer(o)));
  const names = (list: Match["have"]) => list.map(x => x.label).join(", ");
  const before = props.querySelector<HTMLDetailsElement>(".edit")?.open && props.dataset.id === o.id;
  props.dataset.id = o.id;
  props.replaceChildren(el("article", {},
    el("h2", {}, o.title), el("p", { class: "where" }, [o.company, o.location].filter(Boolean).join(" · ")),
    el("p", { class: "hint" }, facts.join(" · ")), ...terms.length ? [el("p", { class: "terms-line" }, terms.join(" · "))] : [],
    actions, followBlock(o), quickMatch(m),
    el("details", { class: "match" },
      el("summary", {}, el("b", { class: grade(m.score) }, `${m.score} / 100`), m.guess ? " (estimée sur le titre)" : "", m.have.length ? ` · tu as : ${names(m.have)}` : "", m.missing.length ? ` · il manque : ${names(m.missing)}` : ""),
      el("p", { class: "hint" }, "Demandé, et tu l'as"), chips(m, true), el("p", { class: "hint" }, "Demandé, pas encore dans ton profil"), chips(m, false)),
    o.description ? adText(o)
      : el("div", { class: "missing-text" }, el("p", { class: "hint" }, "Texte non récupéré : la note est estimée sur le titre seul. Ouvre l'annonce sur le site, copie toute la page, puis :"),
        button("Compléter en collant le texte", () => completeByPaste(o), { class: "p" })),
    field(o, "notes", "Mes notes"), edit,
    ...o.company && o.status === "a-voir" ? [el("p", { class: "actions" }, button(`Écarter ${o.company}`, () => hideCompany(o), { title: "Masquer toutes ses offres pas encore suivies, et les prochaines" }))] : [],
    sites(o)));
  if (before) edit.open = true;
}

/** Relance copiée : prochaine relance dans une semaine. */
function followedUp(o: Offer): void {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  o.nextOn = today(d);
  commit();
  app.render();
}

export { copyDraft, followedUp };
