/** Vue « Candidatures » : étapes, relances, CV, historique et export. */

import { fs, openDialog, path, saveDialog, shell, ui } from "../../../../../sdk/index.ts";
import { applicationsCsv, applicationsMarkdown } from "../../core/export.ts";
import { CHECKLIST, daysBetween, safeUrl, STATUS_LABEL, STATUSES, STEP_LABEL, STEPS, today, toFollowUp, type Offer, type Status, type Step } from "../../core/offers.ts";
import { addApplication, editDraft } from "../modals.ts";
import { $, app, badge, button, commit, commitSoon, cvName, el, isApplication, query, setStatus, STAGE_NAME, STAGES, st } from "../state.ts";

/** Où en est la candidature : envoyée, entretien, réponse. */
export function progress(o: Offer): HTMLElement {
  const reached = ({ postule: 1, entretien: 2, accepte: 3, refuse: 3 } as Partial<Record<Status, number>>)[o.status] ?? 0;
  const interviewed = o.status !== "refuse" || !!o.history?.some(h => h.status === "entretien");
  return el("span", { class: "steps", title: STAGE_NAME[o.status] ?? "" },
    ...["Envoyée", "Entretien", "Réponse"].map((name, i) => el("i", { class: i < reached && (i !== 1 || interviewed) ? "done" : "" }, name)));
}

/** Pastille des relances sur l'onglet Candidatures, sans tout reconstruire. */
function refreshBadge(): void {
  const due = st.data.offers.filter(o => toFollowUp(o)).length;
  const tab = document.querySelector('#views button[data-to="candidatures"]');
  tab?.replaceChildren("Candidatures", ...due ? [el("span", { class: "due", title: `${due} relance(s) à faire` }, String(due))] : []);
}

/** Relance copiée : la prochaine est proposée dans une semaine. */
function followedUp(o: Offer): void {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  o.nextOn = today(d);
  updateRow(o);
}

/** Étape d'entretien : appel RH, test, technique, manager, proposition. Chaque étape entre dans l'historique. */
function stepSelect(o: Offer): HTMLSelectElement {
  const s = el("select", { "aria-label": "Étape d'entretien" }, el("option", { value: "" }, "Étape…"), ...STEPS.map(x => el("option", { value: x }, STEP_LABEL[x])));
  s.value = o.step ?? "";
  s.onchange = () => {
    const step = (s.value || undefined) as Step | undefined;
    if (step && step !== o.step) o.history = [...o.history ?? [], { on: today(), status: "entretien", step }];
    if (step) o.step = step; else delete o.step;
    updateRow(o);
  };
  return s;
}

/** « J'ai postulé » mis en avant quand les trois points sont cochés. */
function readyLook(b: HTMLButtonElement, o: Offer): void {
  const left = CHECKLIST.length - (o.checklist ?? []).length;
  b.className = left ? "send" : "send p";
  b.title = left ? `${left} point(s) pas encore coché(s)` : "Tout est prêt";
}

/** Avant l'envoi : trois points à cocher. */
function checklist(o: Offer): HTMLElement {
  return el("div", { class: "checklist" }, ...CHECKLIST.map(item => {
    const c = el("input", { type: "checkbox" });
    c.checked = !!o.checklist?.includes(item);
    c.onchange = () => {
      const set = new Set(o.checklist ?? []);
      if (c.checked) set.add(item); else set.delete(item);
      o.checklist = [...set];
      commit();
      // Sur place : la case garde le focus, seul le bouton « J'ai postulé » change d'allure.
      const send = c.closest("td")?.querySelector<HTMLButtonElement>("button.send");
      if (send) readyLook(send, o);
    };
    return el("label", { class: "check" }, c, item);
  }));
}

/** Notes de préparation, modifiables sans quitter le tableau. */
function notesCell(o: Offer): HTMLElement {
  const notes = o.notes.trim();
  const area = el("textarea", { rows: "4", placeholder: "Préparation d'entretien, questions, contacts…", "aria-label": "Notes" });
  area.value = o.notes;
  area.oninput = () => { o.notes = area.value; commitSoon(); };
  const box = el("details", { class: "notes" }, el("summary", { title: notes }, notes ? (notes.length > 90 ? `${notes.slice(0, 90)}…` : notes) : "Notes"), area);
  box.ontoggle = () => { if (box.open) area.focus(); };
  return box;
}

/** Envoyées cette semaine, taux de réponse, prochaine échéance. */
function dashboard(list: Offer[]): HTMLElement {
  const sent = list.filter(o => o.status !== "interesse" && o.appliedOn);
  const week = sent.filter(o => daysBetween(o.appliedOn, today()) < 7).length;
  const answered = sent.filter(o => o.status !== "postule").length;
  const next = list.filter(o => o.nextOn && (o.status === "postule" || o.status === "entretien")).sort((a, b) => a.nextOn!.localeCompare(b.nextOn!))[0];
  const stat = (n: string, label: string) => el("span", {}, el("b", {}, n), ` ${label}`);
  return el("p", { class: "dashboard" },
    stat(String(week), "envoyée(s) ces 7 derniers jours"),
    stat(sent.length ? `${Math.round(100 * answered / sent.length)} %` : "—", `de réponses (${answered} sur ${sent.length})`),
    next ? stat(next.nextOn!, `prochaine échéance : ${next.title}${next.company ? ` (${next.company})` : ""}`) : stat("—", "aucune échéance notée"));
}

export function showApplication(id: string): void {
  st.view = "candidatures";
  st.stage = "";
  $<HTMLInputElement>("#q").value = "";
  app.render();
  const row = document.querySelector<HTMLElement>(`#page tr[data-id="${CSS.escape(id)}"]`);
  row?.classList.add("focus");
  row?.scrollIntoView({ block: "nearest" });
}

/** Sur la fiche d'une offre : sa candidature, ou de quoi l'ajouter au suivi. */
export function followBlock(o: Offer): HTMLElement {
  if (!isApplication(o)) return el("div", { class: "follow" }, el("span", { class: "hint" }, "Pas dans tes candidatures"),
    button("+ À postuler", () => setStatus(o, "interesse")), button("J'ai postulé", () => setStatus(o, "postule")));
  return el("div", { class: `follow st-${o.status}` }, badge(o), progress(o),
    el("span", { class: "hint" }, [o.appliedOn && `envoyée le ${o.appliedOn}`, o.cv && `CV : ${path.basename(o.cv)}`].filter(Boolean).join(" · ")),
    button("Voir dans Candidatures →", () => showApplication(o.id)));
}

const inStage = (o: Offer, s: typeof st.stage) => !s || (s === "relance" ? toFollowUp(o) : o.status === s);

function applications(): Offer[] {
  const words = query().trim() ? new Set(st.index.search(query()).map(h => h.offer.id)) : null;
  return st.data.offers.filter(o => isApplication(o) && (!words || words.has(o.id)))
    .sort((a, b) => STAGES.findIndex(([x]) => x === a.status) - STAGES.findIndex(([x]) => x === b.status) || b.appliedOn.localeCompare(a.appliedOn));
}

/** Après une modification qui ne change pas l'étape : seule la ligne et les compteurs sont refaits, le focus reste. */
function updateRow(o: Offer): void {
  commit();
  const old = document.querySelector<HTMLElement>(`#page tr[data-id="${CSS.escape(o.id)}"]`);
  if (old) old.replaceWith(row(o));
  const list = applications();
  document.querySelector("#page .stages")?.replaceWith(tiles(list));
  document.querySelector("#page .dashboard")?.replaceWith(dashboard(list));
  refreshBadge();
}

async function pickCv(o: Offer): Promise<void> {
  const picked = await openDialog({ filters: [{ name: "CV", extensions: ["pdf", "docx", "doc", "odt"] }] });
  const file = Array.isArray(picked) ? picked[0] : picked;
  if (!file) return;
  o.cv = file;
  updateRow(o);
}

/** CV envoyé : un de ceux déjà utilisés, ou un fichier à choisir ; puis « ouvrir ». */
function cvCell(o: Offer): HTMLElement {
  const known = [...new Set(st.data.offers.map(x => x.cv).filter((x): x is string => !!x))];
  const select = el("select", { "aria-label": "CV envoyé", title: o.cv ?? "" },
    el("option", { value: "" }, "Aucun CV"), ...known.map(f => el("option", { value: f }, cvName(f, path.basename))), el("option", { value: "+" }, "Choisir un fichier…"));
  select.value = o.cv ?? "";
  select.onchange = () => {
    if (select.value === "+") { select.value = o.cv ?? ""; void pickCv(o); return; }
    o.cv = select.value;
    updateRow(o);
  };
  const box = el("span", { class: "cv" }, select);
  if (o.cv) box.append(button("Ouvrir", () => void shell.open(o.cv!).catch(e => ui.toast(`Impossible d'ouvrir le CV : ${(e as Error).message ?? e}`, { kind: "error" }))),
    button("Étiqueter", async () => {
      const label = await ui.ask({ title: "Étiquette du CV", message: path.basename(o.cv!), value: st.data.cvLabels[o.cv!] ?? "CV FPGA FR" });
      if (label === null) return;
      if (label.trim()) st.data.cvLabels[o.cv!] = label.trim(); else delete st.data.cvLabels[o.cv!];
      commit();
      app.render();
    }, { title: "Nom court de ce CV (« CV Embarqué EN »)" }));
  return box;
}

function input(o: Offer, key: "appliedOn" | "nextOn" | "url" | "contact", type: string, label: string): HTMLInputElement {
  const i = el("input", { type, "aria-label": label, placeholder: label });
  i.value = o[key] ?? "";
  i.onchange = () => {
    o[key] = key === "url" ? safeUrl(i.value.trim()) : i.value;
    // Le lien devient un vrai lien : la ligne est refaite, le focus passe au champ suivant de la ligne.
    updateRow(o);
  };
  return i;
}

function statusSelect(o: Offer): HTMLSelectElement {
  const s = el("select", { "aria-label": "État", class: `st-${o.status}` }, ...STATUSES.map(x => el("option", { value: x }, STATUS_LABEL[x])));
  s.value = o.status;
  s.onchange = () => setStatus(o, s.value as Status);
  return s;
}

function history(o: Offer): HTMLElement | string {
  const h = o.history ?? [];
  if (!h.length) return "";
  return el("details", { class: "history" }, el("summary", {}, `Historique (${h.length})`),
    el("ol", {}, ...h.map(x => el("li", {}, el("time", {}, x.on), ` ${x.step ? STEP_LABEL[x.step] : STATUS_LABEL[x.status]}`))));
}

function row(o: Offer): HTMLElement {
  const link = o.url ? el("a", { href: o.url, target: "_blank", rel: "noreferrer", title: o.url }, "Annonce ↗") : input(o, "url", "url", "Lien");
  const terms = [o.salary, o.remote && `télétravail ${o.remote}`, o.start && `début ${o.start}`, o.duration].filter(Boolean).join(" · ");
  return el("tr", { class: `st-${o.status}${toFollowUp(o) ? " due" : ""}`, "data-id": o.id },
    el("td", {}, button(o.title || "(sans titre)", () => { st.view = "offres"; st.chosen.get("status")!.clear(); app.render(); app.select(o.id); }, { class: "open-offer", title: "Voir l'annonce" }),
      el("small", {}, o.company || "Entreprise non précisée"), link, ...terms ? [el("small", { class: "terms" }, terms)] : [], notesCell(o)),
    el("td", { class: "state" }, badge(o), progress(o), statusSelect(o), ...o.status === "entretien" ? [stepSelect(o)] : [], history(o)),
    el("td", {}, ...o.status === "interesse"
      ? [checklist(o), (() => { const send = button("J'ai postulé", () => setStatus(o, "postule")); readyLook(send, o); return send; })()]
      : [input(o, "appliedOn", "date", "Envoyée le")]),
    el("td", {}, input(o, "nextOn", "date", "Relancer le"),
      ...toFollowUp(o) ? [el("em", {}, "à relancer"), button("Message de relance…", () => editDraft(o, "relance", () => followedUp(o)), { class: "p", title: "Brouillon FR / EN ; une fois copié, prochaine relance dans 7 jours" })] : []),
    el("td", { class: "stack" }, cvCell(o), input(o, "contact", "text", "Contact")));
}

function tiles(list: Offer[]): HTMLElement {
  const filters: [typeof st.stage, string][] = [["", "Toutes"], ...STAGES, ["relance", "À relancer"]];
  return el("nav", { class: "stages" }, ...filters.map(([id, label]) => {
    const n = list.filter(o => inStage(o, id)).length;
    const tile = button("", () => { st.stage = id; app.render(); }, { class: `st-${id || "all"}${n ? "" : " empty"}`, "aria-pressed": String(st.stage === id) });
    tile.append(el("b", {}, String(n)), el("span", {}, label));
    return tile;
  }));
}

async function exportAs(kind: "csv" | "md", list: Offer[]): Promise<void> {
  if (!list.length) { ui.toast("Aucune candidature à exporter."); return; }
  const target = await saveDialog({
    title: "Exporter les candidatures", defaultPath: path.join(st.doc.dir, `candidatures.${kind}`),
    filters: [kind === "csv" ? { name: "Tableur (CSV)", extensions: ["csv"] } : { name: "Markdown", extensions: ["md"] }]
  });
  if (!target) return;
  try {
    await fs.writeText(target, kind === "csv" ? applicationsCsv(list) : applicationsMarkdown(list));
    ui.toast(`${list.length} candidature(s) exportée(s).`, { kind: "ok", actions: [{ label: "Ouvrir", run: () => void shell.open(target) }] });
  } catch (e) {
    ui.toast(`Export impossible : ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

export function renderApplications(): void {
  const list = applications();
  const visible = list.filter(o => inStage(o, st.stage));
  $("#page").replaceChildren(
    el("div", { class: "page-head" }, el("h2", {}, "Mes candidatures"), el("span", { class: "grow" }),
      button("Exporter CSV", () => void exportAs("csv", visible), { title: "Les candidatures affichées, pour un tableur" }),
      button("Exporter Markdown", () => void exportAs("md", visible), { title: "Les candidatures affichées et leurs notes" }),
      button("+ Candidature", addApplication, { class: "p" })),
    dashboard(list),
    tiles(list),
    visible.length
      ? el("div", { class: "table-wrap" }, el("table", {}, el("thead", {}, el("tr", {}, ...["Poste", "Où elle en est", "Envoyée le", "Relance", "CV et contact"].map(h => el("th", {}, h)))), el("tbody", {}, ...visible.map(row))))
      : el("p", { class: "hint" }, list.length ? "Aucune candidature dans cette catégorie." : "Aucune candidature. Depuis une offre : « + À postuler » (touche i) ou « J'ai postulé » (touche p)."));
}
