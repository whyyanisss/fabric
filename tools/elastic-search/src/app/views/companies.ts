/** Vue « Entreprises » : employeurs à surveiller, par profil SESI. */

import { fold, safeUrl } from "../../core/offers.ts";
import { levelOk, TRACKS, type Track } from "../../core/sesi.ts";
import { DIRECTORY, platformOf } from "../../core/sources.ts";
import { offersOf, watchedFor } from "../../core/tracking.ts";
import { $, app, button, commit, el, isNew, match, query, st } from "../state.ts";

/** Employeurs lus par « Actualiser » : ceux de l'annuaire, et les entreprises suivies dont la page est sur une plateforme lisible. */
const SCANNED = new Set([
  ...DIRECTORY.smartrecruiters,
  ...[DIRECTORY.lever, DIRECTORY.ashby, DIRECTORY.recruitee, DIRECTORY.teamtailor, DIRECTORY.greenhouse, DIRECTORY.phenom, DIRECTORY.talentsoft].flatMap(list => list.map(x => x[1])),
  ...DIRECTORY.oracle.map(x => x[2]), ...DIRECTORY.workday.map(x => x[3]), ...DIRECTORY.eightfold.map(x => x[2])
].map(n => fold(n)));
const scanned = (name: string, url: string) => SCANNED.has(fold(name)) || !!platformOf(url);

export function renderCompanies(): void {
  const name = el("input", { type: "text", placeholder: "Entreprise" }), url = el("input", { type: "url", placeholder: "Lien de sa page carrières" });
  const add = (): void => {
    const n = name.value.trim();
    if (!n) return;
    st.data.watched = [...st.data.watched.filter(x => x.name.toLowerCase() !== n.toLowerCase()), { name: n, url: safeUrl(url.value.trim()), tracks: st.track || "ASC" }];
    commit();
    app.render();
  };
  for (const i of [name, url]) i.onkeydown = e => { if (e.key === "Enter") add(); };
  const q = query().trim().toLowerCase();
  // Même règle que la liste d'offres : ni les masquées, ni celles au-dessus du niveau choisi pas encore suivies.
  const visible = (o: Parameters<typeof match>[0]) => o.status !== "masque" && !(o.status === "a-voir" && !levelOk(o, match(o).years, st.level));
  const list = watchedFor(st.data.watched, st.track).filter(x => x.name.toLowerCase().includes(q))
    .map(x => ({ ...x, offers: offersOf(x.name, st.data.offers).filter(visible) })).sort((a, b) => b.offers.length - a.offers.length || a.name.localeCompare(b.name));
  const tabs: [Track | "", string][] = [["", "Tous les profils"], ...(Object.keys(TRACKS) as Track[]).map(t => [t, TRACKS[t]] as [Track, string])];
  const open = (company: string) => {
    st.view = "offres";
    // Les autres filtres cacheraient une partie des offres comptées ici.
    for (const set of st.chosen.values()) set.clear();
    app.search(`entreprise:"${company}"`);
  };
  $("#page").replaceChildren(
    el("div", { class: "page-head" }, el("h2", {}, "Entreprises à surveiller")),
    el("p", { class: "hint" }, "« Actualiser » lit aussi les entreprises ajoutées ici quand leur page emploi est sur SmartRecruiters, Lever, Ashby, Recruitee, Teamtailor, Greenhouse ou Workday : colle l'adresse de cette page."),
    el("nav", { class: "tracks" }, ...tabs.map(([t, label]) => button(label, () => { st.track = t; app.render(); }, { "aria-pressed": String(st.track === t) }))),
    el("ul", { class: "companies" }, ...list.map(c => {
      const fresh = c.offers.filter(isNew).length;
      const li = el("li", {}, el("b", {}, c.name),
        el("small", {}, [c.tracks.split("").join(" · "), scanned(c.name, c.url) ? "lue par « Actualiser »" : "à consulter à la main"].join(" · ")),
        c.offers.length ? button(`${c.offers.length} offre(s)${fresh ? ` · ${fresh} nouvelle(s)` : ""}`, () => open(c.name)) : el("small", {}, "aucune offre chargée"));
      if (c.url) li.append(el("a", { href: c.url, target: "_blank", rel: "noreferrer" }, "Carrières ↗"));
      li.append(button("✕", () => { st.data.watched = st.data.watched.filter(x => x.name !== c.name); commit(); app.render(); }, { class: "icon remove", title: `Ne plus surveiller ${c.name}` }));
      return li;
    })),
    el("div", { class: "add-company" }, name, url, button("Ajouter", add)),
    ...st.data.blocked.length ? [el("h3", {}, "Entreprises écartées"),
      el("p", { class: "hint" }, "Leurs nouvelles offres arrivent masquées (onglet « Masquées » de la liste)."),
      el("p", { class: "chips" }, ...st.data.blocked.map(n => button(`${n}  ✕`, () => { st.data.blocked = st.data.blocked.filter(x => x !== n); commit(); app.render(); }, { class: "tag-btn", title: "Ne plus l'écarter" })))] : []);
}
