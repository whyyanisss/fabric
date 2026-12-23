/** Fenêtres : coller une annonce, profil SESI, nouvelle candidature, brouillon de message. */

import { ui } from "../../../../sdk/index.ts";
import { CONTRACTS, REGION_NAMES, safeUrl, today, type Offer } from "../core/offers.ts";
import { parsePasted } from "../core/paste.ts";
import { BASE_SKILLS, draftMessage, FOCUS_LABEL, followUpMessage, langOf, SKILLS, TRACKS, UES, uesOfTrack, type Focus, type Lang, type Profile, type Track } from "../core/sesi.ts";
import { app, button, commit, el, match, sheet, st } from "./state.ts";

/** Fenêtre « Coller une annonce » : le texte d'une page entière devient une offre, notée comme les autres. */
export function pasteAd(): void {
  const area = el("textarea", { rows: "16", placeholder: "Sélectionne toute la page de l'annonce (Ctrl+A), copie (Ctrl+C), colle ici (Ctrl+V).", spellcheck: "false" });
  const box = el("div", { class: "profile paste" });
  const add = (): void => {
    if (!area.value.trim()) { close(); return; }
    const o = parsePasted(area.value);
    const known = st.data.offers.find(x => x.title === o.title && x.company === o.company);
    // Déjà dans la liste mais sans texte : l'offre connue est complétée, pas dupliquée.
    if (known && !known.description.trim()) { fillFrom(known, o); commit(); }
    if (!known) { st.data.offers.push(o); for (const set of st.chosen.values()) set.clear(); commit(); }
    close();
    app.search("");
    app.select((known ?? o).id);
    if (!known && !o.company) {
      document.querySelector<HTMLDetailsElement>("#props .edit")!.open = true;
      ui.toast("Offre ajoutée. Vérifie l'entreprise et le lieu.", { kind: "ok" });
    } else ui.toast(known ? "Cette offre était déjà dans la liste." : "Offre ajoutée.", { kind: "ok" });
  };
  box.append(el("h2", {}, "Coller une annonce"),
    el("p", { class: "hint" }, "Le titre, le lieu, le contrat, l'entreprise (d'après le lien) et le texte sont reconnus ; tu corriges ensuite si besoin."),
    area, el("p", { class: "actions" }, button("Ajouter à ma liste", add, { class: "p" }), button("Annuler", () => close())));
  const close = sheet(box, { label: "Coller une annonce", focus: area });
}

/** Champs vides d'une offre complétés par ceux d'une annonce collée. */
function fillFrom(o: Offer, from: Offer): void {
  for (const k of ["description", "location", "url", "company", "type"] as const) if (!o[k].trim() && from[k].trim()) o[k] = from[k];
}

/** Offre sans texte : colle la page de l'annonce pour la compléter (texte, lieu, contrat, lien) et la noter vraiment. */
export function completeByPaste(o: Offer): void {
  const area = el("textarea", { rows: "16", placeholder: "Sur le site de l'annonce : Ctrl+A, Ctrl+C, puis colle ici (Ctrl+V).", spellcheck: "false" });
  const box = el("div", { class: "profile paste" });
  const add = (): void => {
    if (!area.value.trim()) { close(); return; }
    const pasted = parsePasted(area.value);
    // Le titre collé est souvent la première ligne de la page : seul le texte de l'annonce remplace le vide.
    o.description = [pasted.title !== o.title ? pasted.title : "", pasted.description].filter(Boolean).join("\n").trim();
    fillFrom(o, pasted);
    commit();
    close();
    app.render();
    app.select(o.id);
    ui.toast("Offre complétée : la note tient maintenant compte du texte.", { kind: "ok" });
  };
  box.append(el("h2", {}, `Compléter « ${o.title} »`),
    el("p", { class: "hint" }, "Le texte, le lieu, le contrat et le lien manquants sont repris de la page collée ; le titre et le suivi ne changent pas."),
    area, el("p", { class: "actions" }, button("Compléter l'offre", add, { class: "p" }), button("Annuler", () => close())));
  const close = sheet(box, { label: "Compléter l'offre", focus: area });
}

/** Panneau « Mon profil SESI » : UE suivies, compétences en plus, régions et contrats cherchés, signature. */
export function editProfile(): void {
  const draft: Profile = structuredClone(st.data.profile);
  const box = el("div", { class: "profile" });
  const toggles = (title: string, items: [value: string, label: string][], list: string[]) =>
    el("fieldset", {}, el("legend", {}, title), ...items.map(([value, label]) => {
      const c = el("input", { type: "checkbox" });
      c.checked = list.includes(value);
      c.onchange = () => { const i = list.indexOf(value); if (c.checked && i < 0) list.push(value); else if (!c.checked && i >= 0) list.splice(i, 1); };
      return el("label", { class: "check" }, c, label);
    }));
  const text = (label: string, placeholder: string, get: () => string, set: (v: string) => void, long = false) => {
    const i = long ? el("textarea", { rows: "3", placeholder }) : el("input", { type: "text", placeholder });
    i.value = get();
    i.oninput = () => set(i.value);
    return el("label", { class: "field" }, el("span", {}, label), i);
  };
  const focus = el("select", { "aria-label": "Cœur de cible" }, ...(Object.keys(FOCUS_LABEL) as Focus[]).map(f => el("option", { value: f }, FOCUS_LABEL[f])));
  focus.value = draft.focus;
  focus.onchange = () => { draft.focus = focus.value as Focus; };
  const save = () => { st.data.profile = draft; commit(); app.render(); close(); };
  const paint = (): void => box.replaceChildren(
    el("h2", {}, "Mon profil SESI"),
    el("p", { class: "actions" }, el("span", { class: "hint" }, "Cocher les UE d'un profil :"),
      ...(Object.keys(TRACKS) as Track[]).map(t => button(TRACKS[t], () => { draft.ues = [...new Set([...draft.ues, ...uesOfTrack(t)])]; paint(); })),
      button("Tout décocher", () => { draft.ues = []; paint(); })),
    el("p", { class: "actions" }, el("span", { class: "hint" }, "Je cherche d'abord :"), focus),
    el("div", { class: "cols" }, ...(["S1", "S2", "S3"] as const).map(s =>
      toggles(s === "S3" ? "M2 · S3" : `M1 · ${s}`, UES.filter(u => u.semester === s).map(u => [u.code, `${u.code} — ${u.name}`]), draft.ues))),
    el("p", { class: "actions" }, el("span", { class: "hint" }, "Compétences acquises ailleurs :"),
      button("Cocher les compétences de base (Python, Git, Verilog, scripts)", () => { draft.skills = [...new Set([...draft.skills, ...BASE_SKILLS])]; paint(); })),
    toggles("Compétences acquises ailleurs (projets, licence, stages)", SKILLS.map(s => [s.label, s.label]), draft.skills),
    el("div", { class: "cols" },
      toggles("Régions préférées (aucune cochée : mobile partout)", REGION_NAMES.map(r => [r, r]), draft.regions),
      toggles("Contrats cherchés", CONTRACTS.map(c => [c, c]), draft.contracts),
      el("fieldset", {}, el("legend", {}, "Pour les messages de candidature"),
        text("Signature", "Prénom Nom", () => draft.name, v => { draft.name = v; }),
        text("Disponible à partir de", "mars 2027 · 6 mois", () => draft.available, v => { draft.available = v; }),
        text("Liens sous la signature", "github.com/… · linkedin.com/in/…", () => draft.links, v => { draft.links = v; })),
      el("fieldset", {}, el("legend", {}, "Projet phare, cité dans les messages"),
        text("Pour une offre circuits, FPGA, SoC", "Ex. : accélérateur de convolution en VHDL sur Zynq, 200 MHz, vérifié en UVM.", () => draft.projects.circuits, v => { draft.projects.circuits = v; }, true),
        text("Pour une offre logiciel embarqué", "Ex. : pilote Linux d'un capteur SPI sur Raspberry Pi, avec tests sur cible.", () => draft.projects.embarque, v => { draft.projects.embarque = v; }, true))),
    el("p", { class: "actions" }, button("Enregistrer", save, { class: "p" }), button("Annuler", () => close())));
  paint();
  const close = sheet(box, { label: "Mon profil SESI", focus: box.querySelector<HTMLElement>("button")! });
}

/** Nouvelle candidature envoyée hors de la liste d'offres (salon, candidature spontanée…). */
export function addApplication(): void {
  const title = el("input", { type: "text", placeholder: "Poste" }), company = el("input", { type: "text", placeholder: "Entreprise" }), url = el("input", { type: "url", placeholder: "Lien de l'annonce" });
  const box = el("div", { class: "profile paste" });
  const add = (): void => {
    if (!title.value.trim() && !company.value.trim()) { close(); return; }
    st.data.offers.push({ id: `manuel-${Date.now()}`, title: title.value.trim() || "Candidature", company: company.value.trim(), location: "", date: "", type: "", url: safeUrl(url.value.trim()), source: "ajout manuel", description: "", status: "postule", notes: "", addedAt: today(), appliedOn: today(), history: [{ on: today(), status: "postule" }] });
    commit();
    close();
    app.render();
  };
  box.append(el("h2", {}, "Nouvelle candidature"),
    el("label", { class: "field" }, title), el("label", { class: "field" }, company), el("label", { class: "field" }, url),
    el("p", { class: "actions" }, button("Ajouter", add, { class: "p" }), button("Annuler", () => close())));
  const close = sheet(box, { label: "Nouvelle candidature", focus: title, onEnter: e => { if ((e.target as Element).tagName === "INPUT") add(); } });
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { ui.toast("Copie refusée par le navigateur.", { kind: "error" }); return false; }
}

/** Copie directe (touche c) : le brouillon dans la langue de l'annonce. */
export async function copyDraft(o: Offer): Promise<void> {
  if (await copy(draftMessage(o, match(o), st.data.profile))) ui.toast("Brouillon copié. Complète les crochets avant de l'envoyer.", { kind: "ok" });
}

/**
 * Brouillon à relire et retoucher avant copie, en français ou en anglais : message de candidature, ou relance.
 * Rien n'est envoyé. `copied` : appelé une fois le texte copié (relance : prochaine date).
 */
export function editDraft(o: Offer, kind: "candidature" | "relance" = "candidature", copied?: () => void): void {
  let lang: Lang = langOf(o);
  const area = el("textarea", { rows: "16", spellcheck: "true", "aria-label": "Brouillon" });
  const fill = () => {
    area.value = kind === "relance" ? followUpMessage(o, st.data.profile, lang) : draftMessage(o, match(o), st.data.profile, lang);
    area.lang = lang;
  };
  const langs = el("p", { class: "actions" }, el("span", { class: "hint" }, "Langue :"));
  for (const [id, label] of [["fr", "Français"], ["en", "English"]] as [Lang, string][]) {
    const b = button(label, () => {
      lang = id;
      for (const x of langs.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
      fill();
    }, { "aria-pressed": String(lang === id) });
    langs.append(b);
  }
  fill();
  const missing = [!st.data.profile.name.trim() && "ta signature", !st.data.profile.available.trim() && "ta disponibilité"].filter(Boolean);
  const box = el("div", { class: "profile paste" },
    el("h2", {}, kind === "relance" ? "Message de relance" : "Message de candidature"),
    el("p", { class: "hint" }, `Brouillon à retoucher : complète les crochets, puis copie-le dans le formulaire du site.${missing.length ? ` Renseigne ${missing.join(" et ")} dans « Mon profil SESI » pour ne plus avoir à les taper.` : ""}`),
    langs, area,
    el("p", { class: "actions" },
      button("Copier", async () => { if (await copy(area.value)) { copied?.(); ui.toast("Message copié.", { kind: "ok" }); close(); } }, { class: "p" }),
      button("Fermer", () => close())));
  const close = sheet(box, { label: "Message de candidature", focus: area });
}
