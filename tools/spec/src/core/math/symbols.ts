/**
 * Vocabulaire de la saisie de formules : ce qu'un mot ou une suite de signes tapés devient, et la palette de boutons.
 * Une valeur qui commence par « # » est une structure à cases (voir `FormulaEditor.structure`), sinon du TeX.
 */

const GREEK = "alpha beta gamma delta zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega".split(" ");
const FUNCTIONS = "sin cos tan ln log exp min max det arg sinh cosh tanh arcsin arccos arctan".split(" ");

/** Mots et signes remplacés à la frappe ; le plus long l'emporte (« psi » puis « epsilon »). */
export const WORDS: ReadonlyMap<string, string> = new Map([
  ...[...GREEK, ...FUNCTIONS].map((n): [string, string] => [n, `\\${n} `]),
  ["epsilon", "\\varepsilon "], ["phi", "\\varphi "], ["sinc", "\\operatorname{sinc}"],
  ["oo", "\\infty "], ["infini", "\\infty "], ["infty", "\\infty "], ["partial", "\\partial "], ["nabla", "\\nabla "], ["forall", "\\forall "], ["exists", "\\exists "],
  ["sqrt", "#sqrt"], ["racine", "#sqrt"], ["sum", "#sum"], ["somme", "#sum"], ["prod", "#prod"], ["int", "#int"], ["lim", "#lim"], ["vec", "#vec"],
  ["<=", "\\le "], [">=", "\\ge "], ["!=", "\\ne "], ["->", "\\to "], ["=>", "\\Rightarrow "], ["<=>", "\\Leftrightarrow "], ["+-", "\\pm "],
  ["~=", "\\approx "], ["==", "\\equiv "], ["<<", "\\ll "], [">>", "\\gg "], ["...", "\\dots "]
]);

/** Mots français écrits en texte droit quand une espace les suit. */
export const TEXT_WORDS = new Set("si sinon pour avec et ou quand alors donc car sur ailleurs autrement sont est tel que".split(" "));

/** Caractères d'un clavier français ou collés depuis ailleurs. */
export const CHARS: Record<string, string> = {
  "*": "\\cdot ", "%": "\\%", "#": "\\#", "~": "\\sim ", "µ": "\\mu ", "×": "\\times ", "÷": "\\div ", "·": "\\cdot ", "±": "\\pm ", "≤": "\\le ", "≥": "\\ge ", "≠": "\\ne ",
  "≈": "\\approx ", "≡": "\\equiv ", "→": "\\to ", "⇒": "\\Rightarrow ", "⇔": "\\Leftrightarrow ", "∞": "\\infty ", "∈": "\\in ", "∀": "\\forall ", "∃": "\\exists ",
  "∂": "\\partial ", "∇": "\\nabla ", "⊕": "\\oplus ", "−": "-", "…": "\\dots ", "°": "^\\circ ", "∑": "#sum", "∫": "#int", "∏": "#prod", "√": "#sqrt",
  "α": "\\alpha ", "β": "\\beta ", "γ": "\\gamma ", "δ": "\\delta ", "ε": "\\varepsilon ", "ζ": "\\zeta ", "η": "\\eta ", "θ": "\\theta ", "λ": "\\lambda ", "μ": "\\mu ", "ν": "\\nu ",
  "ξ": "\\xi ", "π": "\\pi ", "ρ": "\\rho ", "σ": "\\sigma ", "τ": "\\tau ", "φ": "\\varphi ", "χ": "\\chi ", "ψ": "\\psi ", "ω": "\\omega ",
  "Γ": "\\Gamma ", "Δ": "\\Delta ", "Θ": "\\Theta ", "Λ": "\\Lambda ", "Π": "\\Pi ", "Σ": "\\Sigma ", "Φ": "\\Phi ", "Ψ": "\\Psi ", "Ω": "\\Omega "
};

/** Opérateurs, relations et espaces : ils séparent les termes (un « / » ne les prend pas au numérateur). */
const OPERATORS = new Set(("cdot times div pm mp le leq ge geq ne neq approx equiv sim to rightarrow leftarrow Rightarrow Leftarrow Leftrightarrow implies iff in notin subset supset cup cap "
  + "oplus otimes odot wedge vee land lor mid ll gg quad qquad sum prod int iint oint lim limits nolimits forall exists dots ldots cdots").split(" "));
export const isOperator = (tex: string): boolean => {
  const t = tex.trim(), name = /^\\([A-Za-z]+)$/.exec(t)?.[1];
  return name ? OPERATORS.has(name) : /^(?:[-+=<>,;:|()[\]/&]|\\[ ,;:!{}|]?)$/.test(t);
};
export const isFunction = (tex: string): boolean => FUNCTIONS.includes(tex.trim().slice(1)) || tex.startsWith("\\operatorname");
/** Opérateurs à bornes : leur indice et leur exposant sont des bornes. */
export const isBigOperator = (tex: string): boolean => /^\\(sum|prod|int|iint|oint|lim|min|max)\s*$/.test(tex);

/** Bouton : [aperçu, ce qu'il insère, info-bulle (nom, et ce qu'on tape pour l'obtenir)]. L'aperçu est du HTML sûr. */
export type PaletteButton = readonly [label: string, insert: string, title: string];

export const PALETTE: { structures: PaletteButton[]; greek: PaletteButton[]; symbols: PaletteButton[] } = {
  structures: [
    ["<span class=\"mb-frac\"><i>a</i><i>b</i></span>", "#frac", "Fraction : taper /"], ["x<sup>n</sup>", "#sup", "Exposant : taper ^"], ["x<sub>i</sub>", "#sub", "Indice : taper _"],
    ["√", "#sqrt", "Racine : taper sqrt"], ["<sup>n</sup>√", "#root", "Racine n-ième"], ["∑", "#sum", "Somme : taper sum"], ["∫", "#int", "Intégrale : taper int"], ["lim", "#lim", "Limite : taper lim"],
    ["x̄", "#overline", "Barre : complément, moyenne"], ["<span class=\"mb-vec\"><i>→</i><i>u</i></span>", "#vec", "Vecteur : taper vec"], ["| |", "#abs", "Valeur absolue, module : taper |"],
    ["{<span class=\"mb-rows\"><i>a</i><i>b</i></span>", "#cases", "Fonction par morceaux"], ["[<span class=\"mb-rows\"><i>a b</i><i>c d</i></span>]", "#matrix", "Matrice"],
    ["⏟", "#underbrace", "Accolade dessous"], ["texte", "#text", "Texte droit : taper \""]
  ],
  greek: ([..."αβγδεζηθλμνξπρστφχψωΓΔΘΛΠΣΦΨΩ"]).map((c): PaletteButton => {
    const name = CHARS[c]!.trim().slice(1).replace(/^var/, "");
    return [c, CHARS[c]!, `${name} : taper ${name}`];
  }),
  symbols: [
    ["×", "\\times ", "Multiplié"], ["·", "\\cdot ", "Point : taper *"], ["±", "\\pm ", "Plus ou moins : taper +-"], ["≤", "\\le ", "Inférieur ou égal : taper <="], ["≥", "\\ge ", "Supérieur ou égal : taper >="],
    ["≠", "\\ne ", "Différent : taper !="], ["≈", "\\approx ", "Environ : taper ~="], ["≡", "\\equiv ", "Équivalent, congru : taper =="], ["→", "\\to ", "Tend vers : taper ->"], ["⇒", "\\Rightarrow ", "Implique : taper =>"],
    ["⇔", "\\Leftrightarrow ", "Équivaut : taper <=>"], ["∞", "\\infty ", "Infini : taper oo"], ["∂", "\\partial ", "Dérivée partielle : taper partial"], ["∇", "\\nabla ", "Nabla : taper nabla"], ["∈", "\\in ", "Appartient"],
    ["∀", "\\forall ", "Pour tout : taper forall"], ["∃", "\\exists ", "Il existe : taper exists"], ["∪", "\\cup ", "Union"], ["∩", "\\cap ", "Intersection"], ["⊕", "\\oplus ", "Ou exclusif"], ["∧", "\\wedge ", "Et logique"], ["∨", "\\vee ", "Ou logique"],
    ["ℝ", "\\mathbb{R}", "Réels"], ["ℂ", "\\mathbb{C}", "Complexes"], ["ℤ", "\\mathbb{Z}", "Entiers relatifs"], ["ℕ", "\\mathbb{N}", "Entiers naturels"], ["°", "^\\circ ", "Degré"], ["…", "\\dots ", "Points de suspension : taper ..."]
  ]
};
