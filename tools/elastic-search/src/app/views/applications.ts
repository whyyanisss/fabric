/** Suivi d'une candidature : liste par étape, dates, CV, contact, historique et export. */

import { fs, openDialog, path, saveDialog, shell, ui } from "../../../../../sdk/index.ts";
import { applicationsCsv, applicationsMarkdown } from "../../core/export.ts";
import { CHECKLIST, shortTitle, STATUS_LABEL, STEP_LABEL, STEPS, today, toFollowUp, type Offer, type Step } from "../../core/offers.ts";
import { published } from "../../core/tracking.ts";
import { addApplication } from "../modals.ts";
import { afterPointer, app, button, commit, commitSoon, count, current, cvName, el, isApplication, query, STAGES, st } from "../state.ts";

/** Relance copiée : la prochaine est proposée dans une semaine. */
export function followedUp(o: Offer): void {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  o.nextOn = today(d);
  commit();
  app.render();
}

/* ---------- Liste ---------- */

/** Candidatures par étape ; dans chaque étape, les relances dues puis les plus récentes. */
export function applications(): Offer[] {
  const words = query().trim() ? new Set(st.index.search(query()).map(h => h.offer.id)) : null;
  return st.data.offers.filter(o => isApplication(o) && (!words || words.has(o.id)))
    .sort((a, b) => STAGES.indexOf(a.status) - STAGES.indexOf(b.status) || Number(toFollowUp(b)) - Number(toFollowUp(a)) || b.appliedOn.localeCompare(a.appliedOn));
}

const short = (date: string) => new Date(date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });

function row(o: Offer): HTMLElement {
  const due = toFollowUp(o);
  const when = due ? "à relancer" : o.nextOn && o.status !== "refuse" && o.status !== "accepte" ? `relance ${short(o.nextOn)}` : o.appliedOn ? published(o.appliedOn, today()) : "";
  const li = el("li", { class: `row app st-${o.status}`, "data-id": o.id, "aria-selected": String(o.id === st.selected), title: o.title },
    el("span", { class: "name" }, shortTitle(o.title) || "Sans titre"), el("span", { class: "firm" }, o.company),
    el("span", { class: "town" }, o.status === "entretien" && o.step ? STEP_LABEL[o.step].toLowerCase() : o.location.replace(/\s*\(.*$/, "").split(",")[0]!), el("time", due ? { class: "warn" } : {}, when));
  li.onclick = () => app.select(o.id);
  return li;
}

export function applicationRows(list: Offer[]): HTMLElement[] {
  if (!list.length) return [el("li", { class: "empty" }, query().trim() ? "Rien ne correspond" : "Marque une offre « Intéressé » pour la suivre ici")];
  return STAGES.flatMap(s => {
    const here = list.filter(o => o.status === s);
    return here.length ? [el("li", { class: `group st-${s}` }, STATUS_LABEL[s].toLowerCase(), el("span", {}, String(here.length))), ...here.map(row)] : [];
  });
}

/** Au-dessus de la liste : le taux de réponse dès la première candidature envoyée. */
export function applicationHead(): HTMLElement[] {
  const sent = st.data.offers.filter(o => isApplication(o) && o.status !== "interesse" && o.appliedOn), answered = sent.filter(o => o.status !== "postule").length;
  return [el("span", { class: "grow" }, sent.length ? `${count(sent.length, "envoyée")} · ${Math.round(100 * answered / sent.length)} % de réponses` : ""),
    button("+ candidature", addApplication, { class: "flat", title: "Envoyée hors de cette liste" })];
}

/* ---------- Suivi, dans la fiche ---------- */

/** Refait la fiche ; le curseur retrouve le champ où il était. */
function refresh(o: Offer): void {
  afterPointer(() => {
    if (current() !== o) return;
    const to = (document.activeElement as HTMLElement | null)?.dataset.key, top = document.querySelector("#props")!.scrollTop;
    app.renderDetail();
    document.querySelector("#props")!.scrollTop = top;
    if (to) document.querySelector<HTMLElement>(`#props [data-key="${to}"]`)?.focus();
  });
}
function changed(o: Offer): void { commit(); app.renderList(); refresh(o); }

const label = (name: string, ...content: Node[]) => el("label", { class: "field" }, el("span", {}, name), ...content);

/** Gardé à la frappe ; la fiche n'est refaite qu'en quittant le champ, pour ne pas couper une date en cours. */
function input(o: Offer, key: "appliedOn" | "nextOn" | "contact", type: string, name: string): HTMLElement {
  const i = el("input", { type, "data-key": key });
  i.value = o[key] ?? "";
  const before = i.value;
  i.oninput = () => { o[key] = i.value; commitSoon(); };
  i.onblur = () => { if (i.value !== before) changed(o); };
  return label(name, i);
}

/** Étape d'entretien : appel RH, test, technique, manager, proposition. Chaque étape entre dans l'historique. */
function stepSelect(o: Offer): HTMLElement {
  const s = el("select", { "data-key": "step" }, el("option", { value: "" }, "—"), ...STEPS.map(x => el("option", { value: x }, STEP_LABEL[x])));
  s.value = o.step ?? "";
  s.onchange = () => {
    const step = (s.value || undefined) as Step | undefined;
    if (step && step !== o.step) o.history = [...o.history ?? [], { on: today(), status: "entretien", step }];
    if (step) o.step = step; else delete o.step;
    changed(o);
  };
  return label("étape", s);
}

/** CV envoyé : un de ceux déjà utilisés, ou un fichier à choisir ; le nom se change, le fichier s'ouvre. */
function cv(o: Offer): HTMLElement {
  const known = [...new Set(st.data.offers.map(x => x.cv).filter((x): x is string => !!x))];
  const select = el("select", { "data-key": "cv", title: o.cv ?? "" }, el("option", { value: "" }, "—"),
    ...known.map(f => el("option", { value: f }, cvName(f, path.basename))), el("option", { value: "+" }, "Choisir un fichier…"), ...o.cv ? [el("option", { value: "=" }, "Renommer…")] : []);
  select.value = o.cv ?? "";
  select.onchange = async () => {
    const v = select.value;
    select.value = o.cv ?? "";
    if (v === "+") {
      const picked = await openDialog({ filters: [{ name: "CV", extensions: ["pdf", "docx", "doc", "odt"] }] });
      const file = Array.isArray(picked) ? picked[0] : picked;
      if (!file) return;
      o.cv = file;
    } else if (v === "=") {
      const name = await ui.ask({ title: "Nom du CV", value: st.data.cvLabels[o.cv!] ?? path.basename(o.cv!) });
      if (name === null) return;
      if (name.trim()) st.data.cvLabels[o.cv!] = name.trim(); else delete st.data.cvLabels[o.cv!];
    } else o.cv = v;
    changed(o);
  };
  return el("div", { class: "field" }, el("span", {}, "cv"), select, ...o.cv ? [button("↗", () => void shell.open(o.cv!).catch(e => ui.toast(`CV introuvable : ${(e as Error).message ?? e}`, { kind: "error" })), { class: "flat", title: "Ouvrir le CV", "aria-label": "Ouvrir le CV" })] : []);
}

/** Avant l'envoi : trois points à cocher. */
function checklist(o: Offer): HTMLElement {
  return el("div", { class: "checks" }, ...CHECKLIST.map((item, i) => {
    const c = el("input", { type: "checkbox", "data-key": `check${i}` });
    c.checked = !!o.checklist?.includes(item);
    c.onchange = () => {
      o.checklist = CHECKLIST.filter(x => x === item ? c.checked : o.checklist?.includes(x));
      changed(o);
    };
    return el("label", {}, c, item);
  }));
}
/** Les trois points sont cochés : la candidature peut partir. */
export const ready = (o: Offer) => CHECKLIST.every(x => o.checklist?.includes(x));

export function tracking(o: Offer): HTMLElement {
  const h = o.history ?? [], sent = o.status !== "interesse";
  return el("section", { class: `track st-${o.status}` },
    ...sent ? [] : [checklist(o)],
    el("div", { class: "fields" }, ...sent ? [input(o, "appliedOn", "date", "envoyée"), input(o, "nextOn", "date", "relance")] : [],
      ...o.status === "entretien" ? [stepSelect(o)] : [], cv(o), input(o, "contact", "text", "contact")),
    ...h.length > 1 ? [el("p", { class: "past" }, ...h.map(x => el("span", {}, el("time", {}, short(x.on)), ` ${x.step ? STEP_LABEL[x.step] : STATUS_LABEL[x.status]}`)))] : []);
}

/* ---------- Export ---------- */

export async function exportAs(kind: "csv" | "md"): Promise<void> {
  const list = st.data.offers.filter(isApplication).sort((a, b) => STAGES.indexOf(a.status) - STAGES.indexOf(b.status) || b.appliedOn.localeCompare(a.appliedOn));
  if (!list.length) { ui.toast("Aucune candidature"); return; }
  const target = await saveDialog({
    title: "Exporter les candidatures", defaultPath: path.join(st.doc.dir, `candidatures.${kind}`),
    filters: [kind === "csv" ? { name: "Tableur (CSV)", extensions: ["csv"] } : { name: "Markdown", extensions: ["md"] }]
  });
  if (!target) return;
  try {
    await fs.writeText(target, kind === "csv" ? applicationsCsv(list) : applicationsMarkdown(list));
    ui.toast(`${count(list.length, "candidature")} → ${path.basename(target)}`, { kind: "ok", actions: [{ label: "Ouvrir", run: () => void shell.open(target) }] });
  } catch (e) {
    ui.toast(`Export impossible : ${(e as Error).message ?? e}`, { kind: "error" });
  }
}
