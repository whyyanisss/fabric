/** Aide à la saisie sous la barre de recherche : opérateurs, puis valeurs du champ en cours (ue:, competence:…). */

import { CONTRACTS, DOMAIN_NAMES, fold, REGION_NAMES, STATUS_LABEL, STATUSES } from "./offers.ts";
import { SEARCH_FIELDS, type Field } from "./search.ts";
import { SKILLS, UES } from "./sesi.ts";

export interface Suggestion {
  /** Requête complète une fois la suggestion choisie. */
  query: string;
  label: string;
  hint?: string;
}

const FIELD_HINT: Record<Field, string> = {
  entreprise: "employeur", lieu: "ville ou département", contrat: "stage, CDI, VIE…", ue: "UE du master", competence: "compétence reconnue",
  domaine: "FPGA, embarqué…", statut: "suivi", source: "plateforme"
};

const OPERATORS: [example: string, hint: string][] = [
  ["\"expression exacte\"", "mots qui se suivent"], ["-mot", "exclure"], ["vhdl OR verilog", "l'un ou l'autre (aussi vhdl|verilog)"], ["(fpga | asic) stage", "groupe"]
];

/** Valeurs connues d'un champ ; `[]` : texte libre (entreprise, lieu, source). */
function valuesOf(field: Field): [value: string, hint?: string][] {
  switch (field) {
    case "ue": return UES.map(u => [u.code, u.name]);
    case "competence": return SKILLS.map(s => [s.label]);
    case "contrat": return CONTRACTS.map(c => [c]);
    case "domaine": return DOMAIN_NAMES.map(d => [d]);
    case "statut": return STATUSES.map(s => [STATUS_LABEL[s]]);
    case "lieu": return REGION_NAMES.map(r => [r]);
    default: return [];
  }
}

const quote = (v: string) => /[\s:|()]/.test(v) ? `"${v}"` : v;

/** Suggestions pour la requête en cours de frappe ; vide quand il n'y a rien d'utile à proposer. */
export function suggestions(q: string, limit = 8): Suggestion[] {
  const at = q.search(/\S*$/), head = q.slice(0, at), last = q.slice(at);
  const field = /^(-?)([a-zé]+):(?:"([^"]*)|([^"]*))$/i.exec(last);
  if (field) {
    const name = SEARCH_FIELDS.find(f => f === fold(field[2]!));
    if (!name) return [];
    const typed = fold(field[3] ?? field[4] ?? "").split("|").at(-1)!;
    const before = (field[4] ?? "").includes("|") ? field[4]!.slice(0, field[4]!.lastIndexOf("|") + 1) : "";
    return valuesOf(name)
      .filter(([v, h]) => !typed || fold(v).includes(typed) || fold(h ?? "").includes(typed))
      .sort(([a], [b]) => Number(!fold(a).startsWith(typed)) - Number(!fold(b).startsWith(typed)))
      .slice(0, limit)
      .map(([v, hint]) => ({ query: `${head}${field[1]}${name}:${before}${quote(v)} `, label: `${name}:${v}`, hint }));
  }
  // Début d'un mot qui ressemble à un champ : « co » → competence:, contrat:.
  const word = fold(last.replace(/^-/, ""));
  const fields = SEARCH_FIELDS.filter(f => word.length >= 1 && f.startsWith(word) && f !== word)
    .map(f => ({ query: `${head}${last.startsWith("-") ? "-" : ""}${f}:`, label: `${f}:`, hint: FIELD_HINT[f] }));
  if (fields.length || last) return fields.slice(0, limit);
  // Champ vide (ou après une espace) : le mode d'emploi.
  return [
    ...SEARCH_FIELDS.map(f => ({ query: `${head}${f}:`, label: `${f}:`, hint: FIELD_HINT[f] })),
    ...q.trim() ? [] : OPERATORS.map(([example, hint]) => ({ query: `${example} `, label: example, hint }))
  ].slice(0, q.trim() ? limit : 12);
}
