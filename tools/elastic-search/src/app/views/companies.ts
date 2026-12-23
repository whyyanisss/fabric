/** Vue « Entreprises » : employeurs à surveiller, et leurs offres ; sites à consulter soi-même ; entreprises écartées. */

import { settle } from "../../../../../sdk/motion.ts";
import { fold, safeUrl, type Offer } from "../../core/offers.ts";
import { levelOk, TRACKS, type Track } from "../../core/sesi.ts";
import { DIRECTORY, platformOf } from "../../core/sources.ts";
import { offersOf, watchedFor } from "../../core/tracking.ts";
import { $, app, button, commit, el, isNew, match, meter, query, seg, st } from "../state.ts";
import { offerRow } from "./offers.ts";

/** Employeurs lus par « Actualiser » : ceux de l'annuaire, et les entreprises suivies dont la page est sur une plateforme lisible. */
const SCANNED = new Set([
  ...DIRECTORY.smartrecruiters,
  ...[DIRECTORY.lever, DIRECTORY.ashby, DIRECTORY.recruitee, DIRECTORY.teamtailor, DIRECTORY.greenhouse, DIRECTORY.phenom, DIRECTORY.talentsoft].flatMap(list => list.map(x => x[1])),
  ...DIRECTORY.oracle.map(x => x[2]), ...DIRECTORY.workday.map(x => x[3]), ...DIRECTORY.eightfold.map(x => x[2])
].map(n => fold(n)));
const scanned = (name: string, url: string) => SCANNED.has(fold(name)) || !!platformOf(url);

/** Sites sans lecture automatique. Seuls les mots cherchés partent dans l'adresse. */
const SITES: [string, (q: string) => string][] = [
  ["LinkedIn", q => `https://www.linkedin.com/jobs/search/?keywords=${q}`],
  ["Indeed", q => `https://fr.indeed.com/jobs?q=${q}`],
  ["Welcome to the Jungle", q => `https://www.welcometothejungle.com/fr/jobs?query=${q}`],
  ["APEC", q => `https://www.apec.fr/candidat/recherche-emploi.html/emploi?motsCles=${q}`],
  ["CNRS", () => "https://emploi.cnrs.fr/"],
  ["Inria", () => "https://jobs.inria.fr/public/classic/fr/offres"]
];

interface Row { key: string; group: string; name: string; meter?: HTMLElement; fresh?: string; note?: string; cls?: string; detail: () => Node[] }
let rows: Row[] = [];

// Même règle que la liste d'offres : ni les masquées, ni celles au-dessus du niveau choisi pas encore suivies.
const visible = (o: Offer) => o.status !== "masque" && !(o.status === "a-voir" && !levelOk(o, match(o).years, st.level));
const link = (label: string, href: string) => el("a", { class: "open p", id: "open", href, target: "_blank", rel: "noreferrer", title: "Entrée" }, label);
const title = (name: string, side = "") => el("header", {}, el("h2", {}, name), ...side ? [el("strong", { class: "score" }, side)] : []);

function build(): Row[] {
  const q = query().trim().toLowerCase(), has = (name: string) => name.toLowerCase().includes(q);
  const list = watchedFor(st.data.watched, st.track).filter(x => has(x.name)).map(x => ({ ...x, offers: offersOf(x.name, st.data.offers).filter(visible) }))
    .sort((a, b) => b.offers.length - a.offers.length || a.name.localeCompare(b.name));
  const top = Math.max(1, ...list.map(c => c.offers.length)), words = encodeURIComponent("stage systèmes embarqués FPGA");
  return [
    ...list.map((c): Row => {
      const fresh = c.offers.filter(isNew).length, n = c.offers.length, read = scanned(c.name, c.url);
      return { key: c.name, group: "surveillées", name: c.name, meter: meter(n / top, 12), fresh: fresh ? `+${fresh}` : "", note: n ? String(n) : c.url && !read ? "à voir soi-même" : "", cls: n ? "" : "none", detail: () => [
        title(c.name, n ? String(n) : ""),
        el("div", { class: "actions" }, ...c.url ? [link("page emploi ↗", c.url)] : [], ...n ? [button("filtrer les offres", () => show(c.name))] : [],
          button("ne plus surveiller", () => { st.data.watched = st.data.watched.filter(x => x.name !== c.name); commit(); app.render(); }, { class: "flat" })),
        n ? el("ul", { class: "rows" }, ...[...c.offers].sort((a, b) => match(b).score - match(a).score).slice(0, 100).map(o => offerRow(o, () => { show(c.name); app.select(o.id); })))
          : el("p", { class: "blank" }, read ? "aucune offre pour l'instant" : "« actualiser » ne sait pas lire sa page")] };
    }),
    ...!q || has("+ ajouter") ? [{ key: "+", group: "surveillées", name: "+ ajouter", detail: form }] : [],
    ...SITES.filter(([site]) => has(site)).map(([site, to]): Row => ({ key: `site ${site}`, group: "ailleurs", name: site, note: "↗", detail: () => [title(site), el("div", { class: "actions" }, link("ouvrir ↗", to(words)))] })),
    ...st.data.blocked.filter(has).map((name): Row => ({ key: `non ${name}`, group: "écartées", name, cls: "none", detail: () => [title(name),
      el("div", { class: "actions" }, button("ne plus l'écarter", () => { st.data.blocked = st.data.blocked.filter(x => x !== name); commit(); app.render(); }, { class: "p" }))] }))
  ];
}

/** Ses offres dans la liste principale ; les autres filtres en cacheraient une partie. */
function show(company: string): void {
  st.view = "offres";
  for (const set of st.chosen.values()) set.clear();
  app.search(`entreprise:"${company}"`);
}

function form(): Node[] {
  const name = el("input", { type: "text", "aria-label": "Entreprise" });
  const url = el("input", { type: "url", placeholder: "https://…", title: "Lue par « actualiser » si elle est sur SmartRecruiters, Lever, Ashby, Recruitee, Teamtailor, Greenhouse ou Workday" });
  const add = (): void => {
    const n = name.value.trim();
    if (!n) { name.focus(); return; }
    st.data.watched = [...st.data.watched.filter(x => x.name.toLowerCase() !== n.toLowerCase()), { name: n, url: safeUrl(url.value.trim()), tracks: st.track || "ASC" }];
    st.company = n;
    commit();
    app.render();
  };
  for (const i of [name, url]) i.onkeydown = e => { if (e.key === "Enter") add(); };
  return [title("Surveiller une entreprise"), el("div", { class: "fields" }, el("label", { class: "field" }, el("span", {}, "nom"), name), el("label", { class: "field" }, el("span", {}, "page emploi"), url)),
    el("div", { class: "actions" }, button("ajouter", add, { class: "p" }))];
}

const chosen = () => rows.find(r => r.key === st.company) ?? rows[0];

export function renderCompanies(): void {
  rows = build();
  $("#active").hidden = true;
  $("#app-head").hidden = false;
  $("#app-head").replaceChildren(seg([["", "toutes"], ...(Object.keys(TRACKS) as Track[]).map((t): [string, string] => [t, TRACKS[t].replace(/^. · /, "").split(",")[0]!.toLowerCase()])], st.track, v => { st.track = v as Track | ""; app.render(); }, "Profil"));
  let group = "";
  const now = chosen();
  $("#results").replaceChildren(...rows.flatMap(r => {
    const li = el("li", { class: `row company ${r.cls ?? ""}`, "aria-selected": String(r === now) }, el("span", { class: "name" }, r.name), r.meter ?? el("span"), el("span", { class: "in" }, r.fresh ?? ""), el("span", { class: "n" }, r.note ?? ""));
    li.onclick = () => pick(r);
    const head = r.group === group ? [] : [el("li", { class: "group" }, group = r.group)];
    return [...head, li];
  }), ...rows.length ? [] : [el("li", { class: "empty" }, "Rien ne correspond")]);
  settle($("#results"));
}

export function renderCompany(): void {
  $("#props").replaceChildren(el("article", {}, ...chosen()?.detail() ?? []));
}

function pick(r: Row): void {
  st.company = r.key;
  renderCompanies();
  renderCompany();
  $("#props").scrollTop = 0;
  document.querySelector("#results [aria-selected=true]")?.scrollIntoView({ block: "nearest" });
}

export function companyKeys(e: KeyboardEvent, inSearch: boolean): void {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const next = rows[rows.indexOf(chosen()!) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) { e.preventDefault(); pick(next); }
  } else if (e.key === "Enter" && !inSearch && !(e.target as Element).closest("button, a")) (document.querySelector<HTMLElement>("#open") ?? document.querySelector<HTMLElement>("#props input"))?.click();
}
