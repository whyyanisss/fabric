/**
 * Formules construites par tableau (fonction par morceaux, matrice) et raccourcis de saisie : l'éditeur de formules
 * écrit le TeX à la place de l'utilisateur, et relit ce qu'il a écrit pour le remettre dans ses cases.
 */

/** Case à remplir dans un raccourci (Tab passe à la suivante). */
export const HOLE = "▢";

export interface Cases { lhs: string; rows: [string, string][] }
export interface Matrix { lhs: string; kind: "p" | "b" | "v" | "B"; cells: string[][] }

const head = (lhs: string) => (lhs.trim() ? `${lhs.trim()} = ` : "");

/** Mots d'une condition écrite au clavier : « si t >= 0 », « sinon ». */
const condition = (c: string): string => {
  const s = c.trim().replace(/>=/g, "\\ge ").replace(/<=/g, "\\le ").replace(/!=/g, "\\ne ");
  if (/^(sinon|autrement|ailleurs)$/i.test(s)) return `\\text{${s}}`;
  const m = /^(si|pour|quand)\s+(.*)$/i.exec(s);
  return m ? `\\text{${m[1]} } ${m[2]}` : s;
};

export function casesTex(c: Cases): string {
  return `${head(c.lhs)}\\begin{cases} ${c.rows.map(([v, w]) => `${v.trim()} & ${condition(w)}`).join(" \\\\ ")} \\end{cases}`;
}

export function matrixTex(m: Matrix): string {
  return `${head(m.lhs)}\\begin{${m.kind}matrix} ${m.cells.map(r => r.map(v => v.trim()).join(" & ")).join(" \\\\ ")} \\end{${m.kind}matrix}`;
}

const lines = (body: string) => body.split("\\\\").map(r => r.split("&").map(v => v.trim()));
const lhsOf = (s: string) => s.trim().replace(/=$/, "").trim();

export function parseCases(tex: string): Cases | null {
  const m = /^([\s\S]*?)\\begin\{cases\}([\s\S]*)\\end\{cases\}\s*$/.exec(tex);
  if (!m || m[2]!.includes("\\begin")) return null;
  const rows = lines(m[2]!).map(([v, w]): [string, string] => [v ?? "", (w ?? "").replace(/\\text\{([^{}]*?)\s*\}\s*/g, "$1 ").replace(/\\ge /g, ">=").replace(/\\le /g, "<=").replace(/\\ne /g, "!=").trim()]);
  return { lhs: lhsOf(m[1]!), rows };
}

export function parseMatrix(tex: string): Matrix | null {
  const m = /^([\s\S]*?)\\begin\{([pbvB])matrix\}([\s\S]*)\\end\{\2matrix\}\s*$/.exec(tex);
  if (!m || m[3]!.includes("\\begin")) return null;
  return { lhs: lhsOf(m[1]!), kind: m[2] as Matrix["kind"], cells: lines(m[3]!) };
}

/** Raccourcis de l'éditeur, par rangée : [aperçu sur le bouton, TeX inséré, info-bulle]. */
export const SNIPPETS: [string, string, string][][] = [
  [
    ["a/b", `\\frac{${HOLE}}{${HOLE}}`, "fraction"], ["xⁿ", `^{${HOLE}}`, "exposant"], ["xᵢ", `_{${HOLE}}`, "indice"], ["√", `\\sqrt{${HOLE}}`, "racine"],
    ["Σ", `\\sum_{${HOLE}}^{${HOLE}} ${HOLE}`, "somme"], ["∫", `\\int_{${HOLE}}^{${HOLE}} ${HOLE} \\,d${HOLE}`, "intégrale"], ["lim", `\\lim_{${HOLE} \\to ${HOLE}} ${HOLE}`, "limite"],
    ["d/dt", `\\frac{d ${HOLE}}{dt}`, "dérivée"], ["x̄", `\\overline{${HOLE}}`, "barre (complément, moyenne)"], ["x⃗", `\\vec{${HOLE}}`, "vecteur"]
  ],
  [
    ["( )", `\\left( ${HOLE} \\right)`, "parenthèses à la hauteur du contenu"], ["[ ]", `\\left[ ${HOLE} \\right]`, "crochets à la hauteur du contenu"],
    ["| |", `\\left| ${HOLE} \\right|`, "module / valeur absolue"], ["{ 2", `\\begin{cases} ${HOLE} & ${HOLE} \\\\ ${HOLE} & ${HOLE} \\end{cases}`, "grande accolade, 2 lignes"],
    ["{ 3", `\\begin{cases} ${HOLE} & ${HOLE} \\\\ ${HOLE} & ${HOLE} \\\\ ${HOLE} & ${HOLE} \\end{cases}`, "grande accolade, 3 lignes"],
    ["} ⎵", `\\underbrace{${HOLE}}_{${HOLE}}`, "accolade sous l'expression"], ["⎴ {", `\\overbrace{${HOLE}}^{${HOLE}}`, "accolade au-dessus"],
    ["texte", `\\text{${HOLE}}`, "texte droit"]
  ],
  [
    ...["alpha", "beta", "gamma", "delta", "Delta", "theta", "lambda", "mu", "pi", "sigma", "tau", "phi", "omega", "Omega", "zeta"].map((n): [string, string, string] =>
      [({ alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", theta: "θ", lambda: "λ", mu: "μ", pi: "π", sigma: "σ", tau: "τ", phi: "φ", omega: "ω", Omega: "Ω", zeta: "ζ" } as Record<string, string>)[n]!, `\\${n} `, n])
  ],
  [
    ["×", "\\times ", "fois"], ["·", "\\cdot ", "point"], ["±", "\\pm ", "plus ou moins"], ["≤", "\\le ", "inférieur ou égal"], ["≥", "\\ge ", "supérieur ou égal"],
    ["≠", "\\ne ", "différent"], ["≈", "\\approx ", "environ"], ["→", "\\to ", "tend vers"], ["⇒", "\\Rightarrow ", "implique"], ["⇔", "\\Leftrightarrow ", "équivaut"],
    ["∞", "\\infty ", "infini"], ["∈", "\\in ", "appartient"], ["⊕", "\\oplus ", "ou exclusif"], ["∀", "\\forall ", "pour tout"], ["∃", "\\exists ", "il existe"]
  ]
];
