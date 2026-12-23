/** Export des candidatures, en CSV (tableur) ou en Markdown (notes). */

import { STATUS_LABEL, STEP_LABEL, type Offer } from "./offers.ts";

const COLUMNS: [label: string, value: (o: Offer) => string][] = [
  ["Poste", o => o.title], ["Entreprise", o => o.company], ["Lieu", o => o.location], ["État", o => STATUS_LABEL[o.status]], ["Étape", o => o.step && o.status === "entretien" ? STEP_LABEL[o.step] : ""],
  ["Envoyée le", o => o.appliedOn], ["Relancer le", o => o.nextOn ?? ""], ["Contact", o => o.contact ?? ""], ["CV", o => o.cv ?? ""], ["Rémunération", o => o.salary ?? ""], ["Télétravail", o => o.remote ?? ""], ["Début", o => o.start ?? ""], ["Durée", o => o.duration ?? ""],
  ["Lien", o => o.url], ["Historique", o => (o.history ?? []).map(h => `${h.on} ${h.step ? STEP_LABEL[h.step] : STATUS_LABEL[h.status]}`).join(" ; ")], ["Notes", o => o.notes]
];

/**
 * CSV au séparateur « ; » (Excel en français), avec BOM pour les accents. Une cellule qui commencerait par = + - @
 * est préfixée d'une apostrophe : le tableur ne l'exécute pas comme une formule.
 */
export function applicationsCsv(offers: Offer[]): string {
  const cell = (v: string) => {
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, "\"\"")}"` : safe;
  };
  return "\uFEFF" + [COLUMNS.map(([l]) => l), ...offers.map(o => COLUMNS.map(([, f]) => f(o)))].map(r => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** Tableau Markdown : une ligne par candidature, sans les notes (multilignes), suivies chacune en dessous. */
export function applicationsMarkdown(offers: Offer[], title = "Mes candidatures"): string {
  const esc = (v: string) => v.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
  const cols = COLUMNS.filter(([l]) => !["Notes", "CV", "Historique", "Rémunération", "Télétravail", "Début", "Durée"].includes(l));
  const lines = [`# ${title}`, "", `| ${cols.map(([l]) => l).join(" | ")} |`, `|${cols.map(() => " --- ").join("|")}|`,
    ...offers.map(o => `| ${cols.map(([l, f]) => l === "Lien" && o.url ? `[annonce](${o.url})` : esc(f(o))).join(" | ")} |`)];
  const noted = offers.filter(o => o.notes.trim());
  if (noted.length) lines.push("", "## Notes", "", ...noted.flatMap(o => [`### ${esc(o.title)}${o.company ? ` — ${esc(o.company)}` : ""}`, "", o.notes.trim(), ""]));
  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Fiche sujet d'un stage, à envoyer au responsable du M2 pour validation pédagogique : l'entreprise, les conditions,
 * le sujet, et ce qu'il mobilise du parcours (UE).
 */
export function subjectSheet(o: Offer, m: { have: { label: string; ues: string[] }[]; missing: { label: string; ues: string[] }[] },
  facts: { duration?: string; start?: string; pay?: string; preHire?: boolean }, who = ""): string {
  const v = (x?: string) => x?.trim() || "à préciser";
  const ues = [...new Set(m.have.flatMap(s => s.ues))];
  return [
    `# Proposition de stage — ${o.title}`,
    "",
    ...who.trim() ? [`Étudiant(e) : ${who.trim()} — master informatique, parcours SESI`, ""] : [],
    "| | |", "| --- | --- |",
    `| Entreprise | ${v(o.company)} |`,
    `| Lieu | ${v(o.location)} |`,
    `| Durée | ${v(o.duration || facts.duration)} |`,
    `| Début | ${v(o.start || facts.start)} |`,
    `| Gratification | ${v(o.salary || facts.pay)} |`,
    `| Embauche possible | ${facts.preHire ? "mentionnée dans l'annonce" : "non mentionnée"} |`,
    `| Annonce | ${o.url ? `[lien](${o.url})` : "—"} |`,
    "",
    "## Compétences mobilisées",
    "",
    m.have.length ? m.have.map(s => `- ${s.label}${s.ues.length ? ` (UE ${s.ues.join(", ")})` : ""}`).join("\n") : "- à préciser",
    ...m.missing.length ? ["", "## À acquérir pendant le stage", "", m.missing.map(s => `- ${s.label}`).join("\n")] : [],
    ...ues.length ? ["", `UE du parcours en lien : ${ues.join(", ")}.`] : [],
    "",
    "## Sujet",
    "",
    o.description.trim() || "Texte de l'annonce non récupéré.",
    ...o.notes.trim() ? ["", "## Mes notes", "", o.notes.trim()] : []
  ].join("\n") + "\n";
}
