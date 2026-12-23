/** Vue « Offres » : liste filtrée et triée, fiche de l'offre sélectionnée. */

import { fs, path, saveDialog, shell, ui } from "../../../../../sdk/index.ts";
import { settle } from "../../../../../sdk/motion.ts";
import { employerType, factsOf } from "../../core/employers.ts";
import { subjectSheet } from "../../core/export.ts";
import { contractOf, domainsOf, fold, freshnessOf, isOld, regionOf, safeUrl, shortTitle, similarKey, STATUS_LABEL, STATUSES, today, toFollowUp, type Offer, type Status } from "../../core/offers.ts";
import { highlights, sortHits } from "../../core/search.ts";
import { levelOk, TRACKS, type Match, type Skill } from "../../core/sesi.ts";
import { published } from "../../core/tracking.ts";
import { completeByPaste, copyDraft, editDraft } from "../modals.ts";
import { $, afterPointer, app, button, commit, commitSoon, count, current, el, isApplication, isNew, match, menu, query, setStatus, st, type MenuItem } from "../state.ts";
import { applicationHead, applicationRows, applications, followedUp, ready, tracking } from "./applications.ts";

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
  const toast = ui.toast(message, { actions: [{ label: "Annuler", run: () => undo?.() }], ms: 8000 });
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
  hideAll([o, ...twins], twins.length ? `${twins.length + 1} offres masquées (même poste)` : "Offre masquée");
}

/** Écarte une entreprise : ses offres pas encore suivies sont masquées, ses prochaines arriveront masquées. */
function hideCompany(o: Offer): void {
  const name = o.company.trim();
  if (!name) return;
  const list = st.data.offers.filter(x => fold(x.company) === fold(name) && (x.status === "a-voir" || x === o));
  const blocked = [...st.data.blocked];
  st.data.blocked = [...new Set([...st.data.blocked, name])];
  hideAll(list, `${name} écartée · ${count(list.length, "offre")}`,
    { undo: () => { st.data.blocked = blocked; } });
}

export const undoHide = (): boolean => { if (!undo) return false; undo(); return true; };

/* ---------- Liste ---------- */

export function renderPresets(): void {
  const select = $<HTMLSelectElement>("#presets");
  const option = ([name, q]: [string, string]) => el("option", { value: q }, name);
  select.replaceChildren(el("option", { value: "" }, "Recherches"),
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

/** « Stage » ou « CDI » seul se lit déjà sur les boutons au-dessus de la liste. */
const onButtons = (id: string, set: Set<string>) => id === "contract" && set.size === 1 && (set.has("Stage") || set.has("CDI"));

function renderFacets(found: Offer[]): void {
  const panel = $("#facets");
  const top = $("#panel").scrollTop;
  panel.replaceChildren();
  const active = [...st.chosen].reduce((n, [id, set]) => n + (onButtons(id, set) ? 0 : set.size), 0);
  $("#filters").replaceChildren("filtres", ...active ? [el("b", {}, ` ${active}`)] : []);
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

/** Filtres choisis, retirables un par un. */
function renderActive(): void {
  const chips: HTMLElement[] = [];
  for (const [id, label] of FACETS) {
    const set = st.chosen.get(id)!;
    if (onButtons(id, set)) continue;
    for (const v of set) chips.push(button(`${v} ✕`, () => { set.delete(v); app.render(); }, { class: "chip", title: label }));
  }
  if (chips.length > 1) chips.push(button("Tout effacer", () => { for (const s of st.chosen.values()) s.clear(); app.render(); }, { class: "flat" }));
  $("#active").replaceChildren(...chips);
}

const grade = (m: Match) => `${m.score >= 65 ? "good" : m.score >= 40 ? "fair" : "low"}${m.guess ? " guess" : ""}`;
const gradeHelp = (m: Match) => m.guess ? "Estimé sur le titre seul : l'annonce n'a pas de texte" : "Adéquation à ton profil, sur 100";
/** « Toulouse (31) », « Toulouse, Occitanie, France » → « Toulouse ». */
const town = (location: string) => location.replace(/\s*\(.*$/, "").split(",")[0]!.trim();
const age = (date: string) => published(date, today()).replace("il y a ", "");

/** Une ligne : note, poste, employeur, ville, âge. « + » : arrivée aujourd'hui ; une offre suivie dit où elle en est. */
export function offerRow(o: Offer, open: () => void): HTMLElement {
  const m = match(o), twins = st.twins.get(o.id) ?? [], due = toFollowUp(o);
  const li = el("li", { class: `row offer st-${o.status}${isNew(o) ? " new" : ""}${o.gone ? " gone" : ""}`, "data-id": o.id, "aria-selected": String(st.view === "offres" && o.id === st.selected), title: o.gone ? `Plus en ligne depuis le ${o.gone}` : `${o.title}\n${[o.company, o.location].filter(Boolean).join(" · ")}` },
    el("span", { class: `score ${grade(m)}`, title: gradeHelp(m) }, String(m.score)),
    el("span", { class: "name" }, shortTitle(o.title) || "Sans titre"), el("span", { class: "firm" }, o.company),
    el("span", { class: "town", ...twins.length ? { title: [o, ...twins].map(t => t.location || "?").join("\n") } : {} }, twins.length ? `${town(o.location)} +${twins.length}` : town(o.location)),
    due ? el("em", { class: "warn" }, "à relancer") : isApplication(o) ? el("em", {}, STATUS_LABEL[o.status].toLowerCase()) : el("time", isOld(o) ? { class: "old" } : {}, age(o.date)));
  li.onclick = open;
  return li;
}
const card = (o: Offer) => offerRow(o, () => app.select(o.id));

/** Cartes construites par paquets : une liste de milliers d'offres reste fluide, et rien n'est coupé sans le dire. */
export function renderResults(): void {
  const list = $("#results");
  if (st.view === "candidatures") { list.replaceChildren(...applicationRows(st.shown)); settle(list); return; }
  const cut = Math.max(st.limit, st.shown.findIndex(o => o.id === st.selected) + 1);
  list.replaceChildren(...st.shown.slice(0, cut).map(card));
  if (st.shown.length > cut) {
    const more = button(`${st.shown.length - cut} de plus`, () => { st.limit = cut + 150; renderResults(); }, { class: "flat more" });
    list.append(el("li", {}, more));
    // Arrivé en bas de la liste : la suite se charge seule.
    new IntersectionObserver((seen, obs) => { if (seen.some(x => x.isIntersecting)) { obs.disconnect(); more.click(); } }, { root: list }).observe(more);
  }
  settle(list);
  if (!st.shown.length) {
    const filtered = query().trim() || [...st.chosen.values()].some(s => s.size);
    list.append(el("li", { class: "empty" }, ...st.data.offers.length
      ? ["Rien ne correspond", ...filtered ? [button("Tout effacer", () => { for (const s of st.chosen.values()) s.clear(); app.search(""); })] : []]
      : ["Aucune offre", button("↻ actualiser", () => $("#refresh").click(), { class: "p" })]));
  }
}

/** Filtres, résultats et compteur ; en vue Candidatures, les offres suivies, par étape. */
export function renderList(): void {
  const tracked = st.view === "candidatures";
  $("#active").hidden = tracked;
  $("#app-head").hidden = !tracked;
  if (tracked) {
    st.shown = applications();
    $("#app-head").replaceChildren(...applicationHead());
    renderResults();
    return;
  }
  const hits = st.index.search(query());
  const sorted = sortHits(hits.filter(h => passes(h.offer)), st.sort, o => match(o).score).map(h => h.offer);
  // Même poste, même employeur, autres villes : une seule carte (la mieux placée), les autres lieux en infobulle.
  const first = new Map<string, Offer>();
  st.twins = new Map();
  st.shown = sorted.filter(o => {
    const key = similarKey(o), rep = first.get(key);
    if (!rep) { first.set(key, o); return true; }
    if (o.id === st.selected) return true;
    st.twins.set(rep.id, [...st.twins.get(rep.id) ?? [], o]);
    return false;
  });
  renderFacets(hits.map(h => h.offer));
  renderActive();
  renderResults();
  renderMode();
}

/** Boutons Stage / CDI / Tout : un raccourci sur le filtre « Contrat ». */
export function renderMode(): void {
  const set = st.chosen.get("contract")!;
  for (const b of document.querySelectorAll<HTMLElement>("#mode button")) {
    const v = b.dataset.value!;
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

type Editable = "title" | "company" | "location" | "date" | "type" | "url" | "description" | "salary" | "remote" | "start" | "duration" | "notice";

/**
 * Champ modifiable. Chaque frappe est gardée (enregistrée après une pause, et avant toute fermeture) ; en quittant
 * le champ, la fiche est refaite (titre, note…) et le curseur retrouve le champ où l'on est passé.
 */
function field(o: Offer, key: Editable, label: string, guess = ""): HTMLElement {
  const long = key === "description";
  const input = long ? el("textarea", { rows: "8", "data-key": key }) : el("input", { type: key === "date" ? "date" : "text", "data-key": key });
  input.value = o[key] ?? "";
  if (guess) input.placeholder = guess;
  input.oninput = () => {
    if (key !== "url") o[key] = input.value;
    commitSoon();
  };
  input.onchange = () => {
    o[key] = key === "url" ? safeUrl(input.value.trim()) : input.value;
    if (!o[key] && !["title", "company", "location", "date", "type", "url", "description"].includes(key)) delete o[key];
    commit();
    app.renderList();
    // Après le déplacement du focus : on sait alors vers quel champ l'utilisateur est allé.
    afterPointer(() => {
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
  ui.toast(`${s.label} : dans ton profil`, { kind: "ok" });
}

/** Compétences demandées : celles qui manquent d'abord (un clic les ajoute au profil), puis les acquises. */
function skills(m: Match): HTMLElement[] {
  const chip = (s: Skill, mine: boolean): HTMLElement => {
    const plus = m.bonus.has(s.label), ues = mine ? s.ues.filter(u => st.data.profile.ues.includes(u)) : s.ues;
    const title = [plus ? "Un plus, pas une exigence" : "", ues.length ? `UE ${ues.join(", ")}` : mine ? "" : "Hors programme", mine ? "" : "Clic : je l'ai"].filter(Boolean).join("\n");
    const c = mine ? el("span", { class: "chip", title }, s.label) : button(s.label, () => addSkill(s), { class: "chip miss", title });
    if (plus) c.classList.add("plus");
    return c;
  };
  const line = (name: string, list: Skill[], mine: boolean) => list.length
    ? [el("dt", {}, name), el("dd", {}, ...[...list].sort((a, b) => Number(m.bonus.has(a.label)) - Number(m.bonus.has(b.label))).map(s => chip(s, mine)))] : [];
  const all = [...line("manque", m.missing, false), ...line("acquis", m.have, true)];
  return all.length ? [el("dl", { class: "skills" }, ...all)] : [];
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
    ui.toast(path.basename(target), { kind: "ok", actions: [{ label: "Ouvrir", run: () => void shell.open(target) }] });
  } catch (e) {
    ui.toast(`Enregistrement impossible : ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

async function removeOffer(o: Offer): Promise<void> {
  const r = await ui.choose({ title: "Supprimer l'offre et ses notes ?", message: o.title, buttons: [{ id: "cancel", label: "Annuler" }, { id: "ok", label: "Supprimer", danger: true }] });
  if (r !== "ok") return;
  st.data.offers = st.data.offers.filter(x => x !== o);
  st.selected = null;
  commit();
  app.render();
}

/** Correction de l'offre, ouverte depuis le menu. Chaque frappe est gardée. */
function editForm(o: Offer): HTMLElement {
  const read = factsOf(o), stage = contractOf(o) === "Stage";
  return el("section", { class: "edit" }, field(o, "title", "Titre"),
    el("div", { class: "fields" }, field(o, "company", "Entreprise"), field(o, "location", "Lieu"), field(o, "type", "Contrat"), field(o, "date", "Publiée"), field(o, "url", "Lien"),
      field(o, "salary", stage ? "Gratification" : "Salaire", read.pay), field(o, "remote", "Télétravail", read.remote),
      field(o, "start", "Début", read.start), field(o, "duration", "Durée", read.duration), ...stage ? [] : [field(o, "notice", "Préavis")]),
    field(o, "description", "Annonce"), button("Fermer", () => { st.editing = null; renderDetail(); }));
}

function moreActions(o: Offer): MenuItem[] {
  return [
    { label: "Message de candidature", run: () => editDraft(o) },
    { label: "Copier le message", key: "c", run: () => void copyDraft(o) },
    ...contractOf(o) === "Stage" ? [{ label: "Fiche sujet pour le M2…", run: () => void exportSubject(o) }] : [],
    null,
    { label: "Corriger l'offre", run: () => { st.editing = o.id; renderDetail(); document.querySelector<HTMLElement>("#props .edit input")?.focus(); } },
    ...o.company && o.status === "a-voir" ? [{ label: `Écarter ${o.company}`, run: () => hideCompany(o) }] : [],
    { label: "Supprimer", danger: true, run: () => void removeOffer(o) }
  ];
}

/** Une seule action mise en avant : la prochaine utile à ce stade. */
function actionBar(o: Offer): HTMLElement {
  const bar = el("div", { class: "actions" }), due = toFollowUp(o), go = o.status === "interesse" && ready(o);
  if (o.url) bar.append(el("a", { class: due || go ? "open" : "open p", id: "open", href: o.url, target: "_blank", rel: "noreferrer", title: "Entrée" }, "annonce ↗"));
  if (o.status === "a-voir") bar.append(
    button("intéressé", () => setStatus(o, "interesse")), button("postulé", () => setStatus(o, "postule")), button("masquer", () => hide(o)));
  else {
    const status = el("select", { "aria-label": "Suivi", class: `st-${o.status}` }, ...STATUSES.map(s => el("option", { value: s }, STATUS_LABEL[s].toLowerCase())));
    status.value = o.status;
    status.onchange = () => { if (status.value === "masque") hide(o); else setStatus(o, status.value as Status); };
    bar.append(status);
    if (o.status === "interesse") bar.append(button("message", () => editDraft(o)), button("postulé", () => setStatus(o, "postule"), { title: "p", ...go ? { class: "p" } : {} }));
    if (due) bar.append(button("relancer", () => editDraft(o, "relance", () => followedUp(o)), { class: "p" }));
  }
  const more = button("⋯", () => menu(more, moreActions(o)), { class: "flat", "aria-label": "Plus d'actions", "aria-haspopup": "menu" });
  bar.append(more);
  return bar;
}

function notes(o: Offer): HTMLElement {
  const area = el("textarea", { class: "notes", rows: "1", placeholder: "notes", "aria-label": "Notes", "data-key": "notes" });
  area.value = o.notes;
  area.oninput = () => { o.notes = area.value; commitSoon(); };
  return area;
}

/** Ce que dit l'annonce, en paires nom / valeur. Seul ce qui est connu est montré. */
function facts(o: Offer): HTMLElement {
  const m = match(o), read = factsOf(o), kind = employerType(o.company), stage = contractOf(o) === "Stage";
  const all: [string, string | undefined, string?, string?][] = [
    ["contrat", contractOf(o)], ["durée", o.duration || (stage ? read.duration : "")], ["début", o.start || read.start], [stage ? "gratification" : "salaire", o.salary || read.pay],
    ["télétravail", o.remote || read.remote], ["préavis", o.notice], ["expérience", m.years ? `${m.years} an${m.years > 1 ? "s" : ""}` : m.junior ? "" : "senior"],
    ["employeur", kind === "Client final / industriel" ? "" : kind.split(" / ")[0]], ["ensuite", read.preHire ? "embauche possible" : ""],
    o.gone ? ["retirée", o.gone.split("-").reverse().join("/"), "warn"] : ["publiée", o.date ? published(o.date, today()) : "", isOld(o) ? "warn" : "", o.source]];
  return el("dl", { class: "facts" }, ...all.filter(f => f[1]).map(([name, value, cls, title]) => el("div", title ? { title } : {}, el("dt", {}, name), el("dd", cls ? { class: cls } : {}, value!))));
}

export function renderDetail(): void {
  const o = current(), props = $("#props");
  if (!o) { props.replaceChildren(); return; }
  const m = match(o);
  props.replaceChildren(el("article", {},
    el("header", {}, el("h2", { title: o.title }, shortTitle(o.title) || "Sans titre"), el("strong", { class: `score ${grade(m)}`, title: gradeHelp(m) }, String(m.score))),
    el("p", { class: "where" }, [o.company, o.location].filter(Boolean).join(" · ")),
    actionBar(o), facts(o),
    ...isApplication(o) ? [tracking(o)] : [], notes(o),
    ...st.editing === o.id ? [editForm(o)] : [],
    ...skills(m),
    o.description ? adText(o) : el("div", { class: "blank" }, el("p", {}, "Annonce sans texte"), button("coller le texte", () => completeByPaste(o)))));
}

export { copyDraft };
