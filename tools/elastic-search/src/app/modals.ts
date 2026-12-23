/** Fenêtres : coller une annonce, profil SESI, nouvelle candidature, brouillon de message, raccourcis. */

import { ui } from "../../../../sdk/index.ts";
import { CONTRACTS, REGION_NAMES, safeUrl, today, type Offer } from "../core/offers.ts";
import { parsePasted } from "../core/paste.ts";
import { draftMessage, FOCUS_LABEL, followUpMessage, langOf, SKILLS, TRACKS, UES, uesOfTrack, type Focus, type Lang, type Track } from "../core/sesi.ts";
import { app, button, commit, commitSoon, el, match, seg, sheet, st } from "./state.ts";

const dialog = (title: string, ...content: Node[]) => el("div", { class: "box" }, el("h2", {}, title), ...content);
const buttons = (...list: Node[]) => el("div", { class: "actions end" }, ...list);

/** Texte d'une page entière à coller ; `text` : déjà collé (Ctrl+V dans la fenêtre). */
function pasteBox(title: string, action: string, use: (text: string) => void, text = ""): void {
  const area = el("textarea", { rows: "14", placeholder: "Sur le site : Ctrl+A, Ctrl+C. Ici : Ctrl+V.", spellcheck: "false", "aria-label": "Texte de l'annonce" });
  area.value = text;
  const add = (): void => { close(); if (area.value.trim()) use(area.value); };
  const ok = button(action, add, { class: "p" });
  const close = sheet(dialog(title, area, buttons(button("Annuler", () => close()), ok)), { label: title, focus: text ? ok : area });
}

/** Une page d'annonce collée devient une offre, notée comme les autres. */
export function pasteAd(text = ""): void {
  pasteBox("Coller une annonce", "Ajouter", pasted => {
    const o = parsePasted(pasted);
    const known = st.data.offers.find(x => x.title === o.title && x.company === o.company);
    // Déjà dans la liste mais sans texte : l'offre connue est complétée, pas dupliquée.
    if (known && !known.description.trim()) { fillFrom(known, o); commit(); }
    if (!known) { st.data.offers.push(o); for (const set of st.chosen.values()) set.clear(); commit(); }
    st.view = "offres";
    if (!known && !o.company) st.editing = o.id;
    app.search("");
    app.select((known ?? o).id);
    ui.toast(known ? "Déjà dans la liste" : o.company ? "Offre ajoutée" : "Offre ajoutée : complète l'entreprise et le lieu", { kind: "ok" });
  }, text);
}

/** Champs vides d'une offre complétés par ceux d'une annonce collée. */
function fillFrom(o: Offer, from: Offer): void {
  for (const k of ["description", "location", "url", "company", "type"] as const) if (!o[k].trim() && from[k].trim()) o[k] = from[k];
}

/** Offre sans texte : la page de l'annonce la complète (texte, lieu, contrat, lien) et permet de la noter vraiment. */
export function completeByPaste(o: Offer): void {
  pasteBox("Compléter l'annonce", "Compléter", text => {
    const pasted = parsePasted(text);
    // Le titre collé est souvent la première ligne de la page : seul le texte de l'annonce remplace le vide.
    o.description = [pasted.title !== o.title ? pasted.title : "", pasted.description].filter(Boolean).join("\n").trim();
    fillFrom(o, pasted);
    commit();
    app.render();
    app.select(o.id);
  });
}

/** Profil : ce que je sais faire, ce que je cherche, de quoi signer. Chaque choix s'applique tout de suite. */
export function editProfile(): void {
  const p = st.data.profile;
  const flip = (list: string[], v: string) => { const i = list.indexOf(v); if (i < 0) list.push(v); else list.splice(i, 1); commitSoon(); };
  const chips = (items: [value: string, label: string, title?: string][], list: string[]) => el("div", { class: "chips" }, ...items.map(([v, label, title]) => {
    const b = button(label, () => { flip(list, v); b.setAttribute("aria-pressed", String(list.includes(v))); }, { class: "chip", "aria-pressed": String(list.includes(v)), ...title ? { title } : {} });
    return b;
  }));
  const text = (label: string, placeholder: string, value: string, set: (v: string) => void, long = false) => {
    const i = long ? el("textarea", { rows: "2", placeholder }) : el("input", { type: "text", placeholder });
    i.value = value;
    i.oninput = () => { set(i.value); commitSoon(); };
    return el("label", { class: "field" }, el("span", {}, label), i);
  };
  const ues = el("div", { class: "ues" });
  const paint = (): void => ues.replaceChildren(...(["S1", "S2", "S3"] as const).map(s => el("div", {}, el("small", {}, s), ...UES.filter(u => u.semester === s).map(u => {
    const b = button("", () => { flip(p.ues, u.code); b.setAttribute("aria-pressed", String(p.ues.includes(u.code))); }, { class: "ue", title: u.name, "aria-pressed": String(p.ues.includes(u.code)) });
    b.append(el("b", {}, u.code), el("span", {}, u.name));
    return b;
  }))));
  paint();
  const section = (title: string, ...content: Node[]) => el("section", {}, el("h3", {}, title), ...content);
  const box = dialog("Profil",
    section("UE", el("div", { class: "actions" }, ...(Object.keys(TRACKS) as Track[]).map(t => button(`+ ${TRACKS[t].replace(/^. · /, "")}`, () => { p.ues = [...new Set([...p.ues, ...uesOfTrack(t)])]; commitSoon(); paint(); }, { class: "flat" })),
      button("Aucune", () => { p.ues = []; commitSoon(); paint(); }, { class: "flat" })), ues),
    section("Acquis hors UE", chips(SKILLS.map(s => [s.label, s.label]), p.skills)),
    section("Je cherche", seg((Object.keys(FOCUS_LABEL) as Focus[]).map(f => [f, FOCUS_LABEL[f]]), p.focus, v => { p.focus = v as Focus; commitSoon(); }, "Domaine"),
      chips(CONTRACTS.map(c => [c, c]), p.contracts), el("small", {}, "Régions (aucune : partout)"), chips(REGION_NAMES.map(r => [r, r]), p.regions)),
    section("Dans mes messages", el("div", { class: "fields" },
      text("Signature", "Prénom Nom", p.name, v => { p.name = v; }), text("Disponible", "mars 2027 · 6 mois", p.available, v => { p.available = v; }), text("Liens", "github.com/…", p.links, v => { p.links = v; })),
      text("Projet circuits", "accélérateur de convolution en VHDL sur Zynq, 200 MHz, vérifié en UVM", p.projects.circuits, v => { p.projects.circuits = v; }, true),
      text("Projet embarqué", "pilote Linux d'un capteur SPI sur Raspberry Pi, avec tests sur cible", p.projects.embarque, v => { p.projects.embarque = v; }, true)));
  box.classList.add("wide");
  const x = button("✕", () => close(), { class: "flat close", "aria-label": "Fermer" });
  box.prepend(x);
  const close = sheet(box, { label: "Profil", focus: x, onClose: () => { commit(); app.render(); } });
}

/** Candidature envoyée hors de la liste d'offres (salon, candidature spontanée…). */
export function addApplication(): void {
  const title = el("input", { type: "text", placeholder: "Poste", "aria-label": "Poste" }), company = el("input", { type: "text", placeholder: "Entreprise", "aria-label": "Entreprise" }), url = el("input", { type: "url", placeholder: "Lien", "aria-label": "Lien" });
  const add = (): void => {
    close();
    if (!title.value.trim() && !company.value.trim()) return;
    const o: Offer = { id: `manuel-${Date.now()}`, title: title.value.trim() || "Candidature spontanée", company: company.value.trim(), location: "", date: "", type: "", url: safeUrl(url.value.trim()), source: "ajout manuel", description: "", status: "postule", notes: "", addedAt: today(), appliedOn: today(), history: [{ on: today(), status: "postule" }] };
    st.data.offers.push(o);
    commit();
    app.render();
    app.select(o.id);
  };
  const close = sheet(dialog("Nouvelle candidature", title, company, url, buttons(button("Annuler", () => close()), button("Ajouter", add, { class: "p" }))),
    { label: "Nouvelle candidature", focus: title, onEnter: e => { if ((e.target as Element).tagName === "INPUT") add(); } });
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { ui.toast("Copie refusée par le navigateur", { kind: "error" }); return false; }
}

/** Copie directe (touche c) : le brouillon dans la langue de l'annonce. */
export async function copyDraft(o: Offer): Promise<void> {
  if (await copy(draftMessage(o, match(o), st.data.profile))) ui.toast("Copié : complète les [crochets]", { kind: "ok" });
}

/**
 * Brouillon à relire et retoucher avant copie, en français ou en anglais : message de candidature, ou relance.
 * Rien n'est envoyé. `copied` : appelé une fois le texte copié (relance : prochaine date).
 */
export function editDraft(o: Offer, kind: "candidature" | "relance" = "candidature", copied?: () => void): void {
  const area = el("textarea", { rows: "16", spellcheck: "true", "aria-label": "Brouillon" });
  const fill = (lang: Lang) => {
    area.value = kind === "relance" ? followUpMessage(o, st.data.profile, lang) : draftMessage(o, match(o), st.data.profile, lang);
    area.lang = lang;
  };
  fill(langOf(o));
  const title = kind === "relance" ? "Relance" : "Message de candidature", p = st.data.profile;
  const box = dialog(title, seg([["fr", "Français"], ["en", "English"]], langOf(o), v => fill(v as Lang), "Langue"), area,
    buttons(...p.name.trim() && p.available.trim() ? [] : [button("Ajouter ma signature", () => { close(); editProfile(); }, { class: "flat" })], el("span", { class: "grow" }),
      button("Fermer", () => close()), button("Copier", async () => { if (await copy(area.value)) { close(); copied?.(); ui.toast("Copié", { kind: "ok" }); } }, { class: "p" })));
  const close = sheet(box, { label: title, focus: area });
}

export function shortcuts(): void {
  const keys: [string, string][] = [["Alt 1–3", "Changer de vue"], ["/", "Chercher"], ["↑ ↓", "Parcourir"], ["Entrée", "Ouvrir l'annonce"], ["i", "Intéressé"], ["p", "Postulé"], ["x", "Masquer"], ["c", "Copier le message"], ["Ctrl Z", "Annuler un masquage"], ["Ctrl V", "Coller une annonce"], ["Ctrl B", "Afficher ou cacher la liste"]];
  const x = button("Fermer", () => close());
  const close = sheet(dialog("Raccourcis", el("dl", { class: "keys" }, ...keys.flatMap(([k, what]) => [el("dt", {}, el("kbd", {}, k)), el("dd", {}, what)])), buttons(x)), { label: "Raccourcis", focus: x });
}
