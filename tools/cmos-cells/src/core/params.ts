import { CELL_TYPES, LAYERS, type CellParams, type CellType, type Rules } from "./types.ts";

/** Valeurs par défaut (cahier des charges § 3 et § 8). */
export function defaultParams(rules: Rules, type: CellType = "INV"): CellParams {
  const wn = Math.max(minTransistorW(rules), 4);
  return { type, inputs: 2, wn, wp: 2 * wn, l: rules.transistor.minL, seriesCompensation: false, name: "", bulkN: "GND", bulkP: "VDD" };
}

/** Nombre d'entrées effectif. */
export const inputCount = (p: CellParams): number => (p.type === "NAND" || p.type === "NOR" ? p.inputs : 1);

/** Nom du sous-circuit : saisi, ou généré (INV, NAND2, NOR3, TGATE). */
export const cellName = (p: CellParams): string =>
  p.name.trim() || (p.type === "NAND" || p.type === "NOR" ? `${p.type}${p.inputs}` : p.type);

/**
 * Largeur minimale effective d'un transistor : la règle `minW`, mais au moins de quoi loger un contact entouré de
 * diffusion (contact + 2 × débord), sinon le contact de source / drain sortirait de la diffusion.
 */
export const minTransistorW = (r: Rules): number =>
  Math.max(r.transistor.minW, r.layers.contact.width + 2 * r.transistor.diffOverContact);

export const SPICE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Couches ajoutées après la version 0.1 : un fichier de règles plus ancien reçoit ces valeurs. */
const ADDED_LAYERS = { via1: { width: 2, spacing: 3 }, metal2: { width: 3, spacing: 4 } };

export function completeRules<T>(r: T): T {
  const o = r as Partial<Rules> | null;
  return o?.layers ? ({ ...o, layers: { ...ADDED_LAYERS, ...o.layers } } as T) : r;
}

/**
 * Erreurs de paramètres, en français, prêtes à afficher (critère T5 : refus avec message explicite).
 * Liste vide : les paramètres sont acceptés.
 */
export function validateParams(p: CellParams, rules: Rules): string[] {
  const e: string[] = [];
  const t = rules.transistor;
  if (!CELL_TYPES.includes(p.type)) e.push(`Type de cellule inconnu : « ${p.type} ».`);
  if ((p.type === "NAND" || p.type === "NOR") && !(Number.isInteger(p.inputs) && p.inputs >= 2 && p.inputs <= 4))
    e.push(`Nombre d'entrées : ${p.inputs} — il doit être un entier de 2 à 4.`);
  const num = (v: number, label: string, min: number) => {
    if (!Number.isFinite(v)) e.push(`${label} : valeur manquante.`);
    else if (!Number.isInteger(v)) e.push(`${label} = ${v} λ : le layout est sur une grille entière, la valeur doit être un entier de λ.`);
    else if (v < min) e.push(`${label} = ${v} λ est sous le minimum de la règle (${min} λ${label.startsWith("Largeur") && min > t.minW ? ` : contact de ${rules.layers.contact.width} λ + ${t.diffOverContact} λ de diffusion de chaque côté` : ""}).`);
  };
  const minW = minTransistorW(rules);
  num(p.wn, "Largeur NMOS W_n", minW);
  num(p.wp, "Largeur PMOS W_p", minW);
  num(p.l, "Longueur de canal L", t.minL);
  if (p.name.trim() && !SPICE_ID.test(p.name.trim())) e.push(`Nom du sous-circuit « ${p.name} » : identifiant SPICE attendu (lettre ou _, puis lettres, chiffres, _).`);
  for (const [k, v] of [["Bulk NMOS", p.bulkN], ["Bulk PMOS", p.bulkP]] as const) {
    if (!SPICE_ID.test(v.trim())) e.push(`${k} « ${v} » : nom de nœud SPICE attendu.`);
  }
  return e;
}

/** Erreurs d'un fichier de règles (format, couches, valeurs positives). */
export function validateRules(r: unknown): string[] {
  const e: string[] = [];
  const o = r as Partial<Rules> | null;
  if (!o || o.format !== "cmos-rules" || o.version !== 1) return ["format « cmos-rules » version 1 attendu"];
  if (!(typeof o.lambda_um === "number" && o.lambda_um > 0)) e.push("lambda_um doit être un nombre positif");
  if (!o.models?.nmos || !o.models?.pmos) e.push("models.nmos et models.pmos sont obligatoires");
  for (const l of LAYERS) {
    const x = o.layers?.[l];
    if (!x || !(x.width > 0) || !(x.spacing > 0)) e.push(`couche ${l} : width et spacing positifs attendus`);
  }
  const t = o.transistor as Record<string, unknown> | undefined;
  for (const k of ["minW", "minL", "polyExtension", "contactToGate", "diffOverContact", "polyOverContact", "metalOverContact", "wellOverDiff"]) {
    if (!(typeof t?.[k] === "number" && (t[k] as number) >= 0)) e.push(`transistor.${k} : nombre positif attendu`);
  }
  const c = o.cell as Record<string, unknown> | undefined;
  for (const k of ["railWidth", "edgeMargin", "railToDiff"]) {
    if (!(typeof c?.[k] === "number" && (c[k] as number) >= 0)) e.push(`cell.${k} : nombre positif attendu`);
  }
  return e;
}
