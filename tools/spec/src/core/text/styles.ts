import { CSS_FONT_RULES, CSS_STACK, type Family } from "./fonts.ts";

/**
 * Styles de texte : SOURCE UNIQUE pour le moteur de mise en page ET pour le CSS de l'éditeur (généré par
 * `editorCss`). Ne jamais régler l'apparence du texte ailleurs, sinon l'édition et le rendu divergent.
 *
 * Tailles de police en points, espacements en millimètres.
 */

export const PT_MM = 25.4 / 72;

export interface BlockStyle {
  family: Family;
  weight: 400 | 600 | 700;
  /** Taille en pt. */
  size: number;
  /** Interligne en multiple de la taille. */
  lineHeight: number;
  color: string;
  /** Espace au-dessus du bloc (mm), sauf s'il est le premier de son conteneur. */
  spaceBefore: number;
}

export type BlockStyleName = "paragraph" | "h1" | "h2" | "h3" | "h4" | "code";

export const BLOCK_STYLES: Record<BlockStyleName, BlockStyle> = {
  paragraph: { family: "sans", weight: 400, size: 10.5, lineHeight: 1.45, color: "#1F2937", spaceBefore: 1.6 },
  h1: { family: "sans", weight: 600, size: 18, lineHeight: 1.25, color: "#111827", spaceBefore: 4 },
  h2: { family: "sans", weight: 600, size: 14, lineHeight: 1.3, color: "#111827", spaceBefore: 3.2 },
  h3: { family: "sans", weight: 600, size: 12, lineHeight: 1.35, color: "#111827", spaceBefore: 2.4 },
  h4: { family: "sans", weight: 600, size: 10.5, lineHeight: 1.4, color: "#111827", spaceBefore: 2 },
  code: { family: "mono", weight: 400, size: 8.5, lineHeight: 1.45, color: "#1F2937", spaceBefore: 1.6 }
};

/** Filet horizontal (mm), couleur des liens, case à cocher (côté en multiple du corps ; trait en mm). */
export const RULE = { space: 3, h: 0.3, color: "#CBD5E1" };
export const LINK_COLOR = "#1D4ED8";
export const TASK = { box: 0.75, stroke: 0.25, line: "#6B7280", on: "#2563EB", off: "#FFFFFF" };

/** Cadre du code, objet ou bloc dans un texte (mm) ; `rule` : filet des numéros de ligne. */
export const CODE_BLOCK = { pad: 2, background: "#F6F8FA", border: "#D0D7DE", borderWidth: 0.25, radius: 1, rule: 0.18, number: "#9CA3AF" };
export const LIST = { indent: 6, markerGap: 1.6, itemSpace: 0.8, spaceBefore: 1.6, bullets: ["•", "–", "·"] };
export const INLINE_CODE_COLOR = "#9A3412";
/** Blocs de cours : nom affiché, couleur de la barre et du titre, fond. Cadre : retrait, marge intérieure, barre (mm). */
export const CALLOUT_STYLE = {
  definition: { label: "Définition", color: "#1D4ED8", bg: "#EFF6FF" },
  theorem: { label: "Théorème", color: "#7E22CE", bg: "#FAF5FF" },
  property: { label: "Propriété", color: "#4338CA", bg: "#EEF2FF" },
  example: { label: "Exemple", color: "#15803D", bg: "#F0FDF4" },
  remark: { label: "Remarque", color: "#52525B", bg: "#F4F4F5" },
  key: { label: "À retenir", color: "#B91C1C", bg: "#FEF2F2" },
  exercise: { label: "Exercice", color: "#C2410C", bg: "#FFF7ED" }
} as const;
export const CALLOUT_BOX = { padX: 3, padY: 1.6, bar: 0.8, gap: 0.8, titleSize: 9.5, titleLine: 1.3 };
/** Marques de mise en forme (en ligne) : surlignage, exposant et indice (échelle du corps, décalage en em du bloc), filets. */
export const HIGHLIGHT_COLOR = "#FEF08A";
/** Autres couleurs proposées : vert, bleu, rose, orange, gris. */
export const HIGHLIGHTS = [HIGHLIGHT_COLOR, "#BBF7D0", "#BFDBFE", "#FBCFE8", "#FED7AA", "#E2E8F0"];
export const SCRIPT = { scale: 0.7, supShift: -0.33, subShift: 0.12 };
export const DECO = { thickness: 0.06, underlineAt: 0.12, strikeAt: -0.3, hlTop: -0.95, hlBottom: 0.3 };
/** Dans le code, une tabulation vaut quatre espaces (éditeur et moteur). */
export const TAB = "    ";
/** Hors du code, une tabulation avance jusqu'au prochain taquet : un tous les TAB_STOP mm depuis le début de la ligne. */
export const TAB_STOP = 10;

const r = (n: number) => +n.toFixed(4);

/** Hauteur de ligne en mm, telle qu'écrite dans le CSS de l'éditeur (4 décimales). */
/** Grossissement du texte d'un bloc, d'un composant ou d'un fil (`style.textScale`, 1 par défaut). */
export const textScale = (o: { style: Record<string, unknown> }): number => {
  const k = o.style.textScale;
  return typeof k === "number" && k > 0 ? k : 1;
};

export const lineHeightMm = (s: BlockStyle): number => r(s.size * PT_MM * s.lineHeight);

/** Interligne propre à une zone de texte, pour le CSS de l'éditeur (classe `lead`). */
export const leadCss = (lead: number | undefined): string => (lead ? `;--spec-lead:${lineHeightMm({ ...BLOCK_STYLES.paragraph, lineHeight: lead })}mm` : "");

/** Aspect donné à quelques mots : titre 1 à 4, ou texte courant (0). */
export const lookStyle = (level: 0 | 1 | 2 | 3 | 4): BlockStyle => (level ? BLOCK_STYLES[`h${level}`] : BLOCK_STYLES.paragraph);
/** Mots d'un corps choisi (pt) : police et graisse de leur bloc, interligne resserré. */
export const sizedStyle = (block: BlockStyle, size: number): BlockStyle => ({ ...block, size, lineHeight: 1.3 });

/*
 * Géométrie verticale « à la Chromium ». L'éditeur est toujours mis en page à 100 % (le zoom est une simple
 * transformation), en pixels CSS (96 par pouce). Chromium y arrondit :
 * - les longueurs de mise en page au 1/64 de pixel (LayoutUnit) ;
 * - l'ascendante et la descendante de la police au pixel entier ;
 * - le demi-interlignage à floor(L − A − D) / 2.
 * Le moteur applique les mêmes arrondis : la ligne de base est alors IDENTIQUE à l'écran, dans l'éditeur et dans
 * le PDF (mesuré dans le banc d'essai). L'écart avec le calcul « idéal » reste inférieur à 0,15 mm.
 */
export const CSS_PX_PER_MM = 96 / 25.4;

/** Longueur en mm arrondie au 1/64 de pixel CSS inférieur (LayoutUnit). */
export const snapMm = (mm: number): number => Math.floor(mm * CSS_PX_PER_MM * 64 + 1e-6) / 64 / CSS_PX_PER_MM;

/**
 * Distance (mm) du haut d'une ligne à sa ligne de base.
 * @param sizePt corps en points ; @param lineMm hauteur de ligne en mm ; @param ascent, descent en em.
 */
export function baselineOffsetMm(sizePt: number, lineMm: number, ascent: number, descent: number): number {
  const fs = (sizePt * 96) / 72;
  const A = Math.round(ascent * fs), D = Math.round(descent * fs);
  const L = lineMm * CSS_PX_PER_MM;
  return (Math.floor(L - A - D + 1e-6) / 2 + A) / CSS_PX_PER_MM;
}

/**
 * CSS de l'éditeur de texte riche (`.spec-rt`), dérivé des constantes ci-dessus.
 * Le moteur reproduit exactement ce modèle : marges uniquement en haut (pas de fusion de marges ambiguë),
 * aucune marge pour le premier enfant d'un conteneur, retours à la ligne `pre-wrap` + `break-word`.
 */
export function editorCss(scope = ".spec-rt"): string {
  const block = (sel: string, s: BlockStyle) =>
    `${scope} ${sel}{margin:${s.spaceBefore}mm 0 0;padding:0;font-family:${CSS_STACK[s.family]};font-weight:${s.weight};font-style:normal;`
    + `font-size:${s.size}pt;line-height:${r(lineHeightMm(s))}mm;color:${s.color}}`;
  const p = BLOCK_STYLES.paragraph;
  const bulletRules = LIST.bullets
    .map((b, i) => `${scope} ${"ul ".repeat(i)}ul>li::before{content:"${b}"}`)
    .join("");
  return [
    `${scope}{font-family:${CSS_STACK.sans};font-size:${p.size}pt;line-height:${r(lineHeightMm(p))}mm;color:${p.color};`
      + `white-space:pre-wrap;overflow-wrap:break-word;word-wrap:break-word;word-break:normal;line-break:auto;hyphens:none;`
      + `letter-spacing:0;word-spacing:0;text-indent:0;tab-size:${TAB_STOP}mm;text-rendering:geometricPrecision;${CSS_FONT_RULES}outline:none}`,
    block("p", p),
    // Interligne propre à la zone de texte (`style.lineHeight`).
    `${scope}.lead p,${scope}.lead li::before{line-height:var(--spec-lead)}`,
    block("h1", BLOCK_STYLES.h1),
    block("h2", BLOCK_STYLES.h2),
    block("h3", BLOCK_STYLES.h3),
    block("h4", BLOCK_STYLES.h4),
    `${scope} hr{margin:${RULE.space}mm 0 0;height:${RULE.h}mm;border:0;background:${RULE.color};padding:0}`,
    `${scope} a{color:${LINK_COLOR};text-decoration:none;border-bottom:${r(DECO.thickness)}em solid currentColor;cursor:text}`,
    block("pre", BLOCK_STYLES.code),
    // Les lignes trop longues sont coupées par l'éditeur (code.ts), au même caractère que le moteur : jamais par le navigateur.
    `${scope} pre{position:relative;padding:${CODE_BLOCK.pad}mm;background:${CODE_BLOCK.background};border-radius:${CODE_BLOCK.radius}mm;`
      + `box-shadow:0 0 0 ${CODE_BLOCK.borderWidth / 2}mm ${CODE_BLOCK.border},inset 0 0 0 ${CODE_BLOCK.borderWidth / 2}mm ${CODE_BLOCK.border};white-space:pre;tab-size:4}`,
    `${scope} pre.numbered{padding-left:calc(${CODE_BLOCK.pad}mm + var(--gutter))}`,
    `${scope} pre.numbered::after{content:"";position:absolute;left:var(--gx);top:.6mm;bottom:.6mm;width:${CODE_BLOCK.rule}mm;background:${CODE_BLOCK.border}}`,
    `${scope} .code-no{position:absolute;left:${CODE_BLOCK.pad}mm;width:calc(var(--gutter) - 1ch);text-align:right;user-select:none;pointer-events:none}`,
    `${scope} .code-no::before{content:attr(data-n);color:${CODE_BLOCK.number}}`,
    `${scope} pre code{font:inherit;color:inherit}`,
    `${scope} ul,${scope} ol{margin:${LIST.spaceBefore}mm 0 0;padding:0 0 0 ${LIST.indent}mm;list-style:none}`,
    `${scope} li{margin:${LIST.itemSpace}mm 0 0;padding:0;position:relative}`,
    `${scope} li::before{position:absolute;right:calc(100% + ${LIST.markerGap}mm);top:0;font-family:${CSS_STACK.sans};`
      + `font-weight:400;font-style:normal;font-size:${p.size}pt;line-height:${r(lineHeightMm(p))}mm;color:${p.color};white-space:pre}`,
    bulletRules,
    `${scope} li[data-task]{cursor:text}`,
    `${scope} li[data-task]::before{content:"";box-sizing:border-box;width:${r(p.size * PT_MM * TASK.box)}mm;height:${r(p.size * PT_MM * TASK.box)}mm;top:${r((lineHeightMm(p) - p.size * PT_MM * TASK.box) / 2)}mm;`
      + `border:${TASK.stroke}mm solid ${TASK.line};background:${TASK.off};cursor:pointer}`,
    `${scope} li[data-task="x"]::before{background:${TASK.on}}`,
    `${scope} ol{counter-reset:spec-li}`,
    `${scope} ol>li{counter-increment:spec-li}`,
    `${scope} ol>li::before{content:counter(spec-li) "."}`,
    // Repère d'un objet ancré : boîte de la hauteur de l'objet (réduite comme le texte), à la place du tableau.
    `${scope} .spec-embed{margin:${p.spaceBefore}mm 0 0;height:calc(var(--eh,0mm) / var(--tk,1));box-sizing:border-box;border:0.3mm dashed #CBD5E1;background:#F8FAFC;`
      + `color:#94A3B8;font:9pt ${CSS_STACK.sans};line-height:1;padding:1.2mm 2mm;overflow:hidden;user-select:none}`,
    `${scope} .spec-embed.drawn{border:0;background:none;padding:0;overflow:visible}`,
    `${scope} .spec-embed.drawn>svg{display:block;cursor:pointer;height:100%;overflow:visible}`,
    `${scope} .spec-embed.drawn.ProseMirror-selectednode{outline:.4mm solid #B4472F}`,
    // Blocs de cours : même cadre que le moteur ; le titre numéroté vient de compteurs CSS (un par genre).
    `${scope}{counter-reset:${Object.keys(CALLOUT_STYLE).map(k => `c-${k}`).join(" ")}}`,
    `${scope} .spec-callout{margin:${p.spaceBefore}mm 0 0;box-sizing:border-box;padding:${CALLOUT_BOX.padY}mm ${CALLOUT_BOX.padX}mm ${CALLOUT_BOX.padY}mm ${CALLOUT_BOX.padX + CALLOUT_BOX.bar}mm;position:relative}`,
    `${scope} .spec-callout::before{display:block;font:700 ${CALLOUT_BOX.titleSize}pt ${CSS_STACK.sans};line-height:${r(CALLOUT_BOX.titleSize * PT_MM * CALLOUT_BOX.titleLine)}mm;margin-bottom:${CALLOUT_BOX.gap}mm}`,
    `${scope} .spec-callout::after{content:"";position:absolute;left:0;top:0;bottom:0;width:${CALLOUT_BOX.bar}mm}`,
    ...Object.entries(CALLOUT_STYLE).map(([k, s]) =>
      `${scope} .spec-callout.k-${k}{background:${s.bg};counter-increment:c-${k}}${scope} .k-${k}::before{content:"${s.label} " counter(c-${k}) attr(data-suffix);color:${s.color}}${scope} .k-${k}::after{background:${s.color}}`),
    `${scope} :is(p,h1,h2,h3,h4,hr,pre,ul,ol,li,.spec-embed,.spec-callout):first-child{margin-top:0}`,
    // Quelques mots à l'aspect d'un titre (ou du texte courant) : corps, graisse et interligne du titre, couleur du texte.
    ...([0, 1, 2, 3, 4] as const).map(n => { const s = lookStyle(n); return `${scope} span[data-title="${n}"]{font-size:${s.size}pt;font-weight:${s.weight};line-height:${r(lineHeightMm(s))}mm}`; }),
    `${scope} strong{font-weight:700}`,
    `${scope} :is(h1,h2,h3,h4) strong{font-weight:700}`,
    `${scope} em{font-style:italic}`,
    `${scope} u{text-decoration:none;border-bottom:${r(DECO.thickness)}em solid currentColor;padding-bottom:0}`,
    `${scope} s{text-decoration:line-through}`,
    `${scope} mark{background:${HIGHLIGHT_COLOR};color:inherit}`,
    `${scope} :is(sup,sub){font-size:${SCRIPT.scale}em;line-height:0;vertical-align:baseline;position:relative}`,
    `${scope} sup{top:${r(SCRIPT.supShift / SCRIPT.scale)}em}`,
    `${scope} sub{top:${r(SCRIPT.subShift / SCRIPT.scale)}em}`,
    `${scope} code{font-family:${CSS_STACK.mono};font-size:1em;color:${INLINE_CODE_COLOR}}`,
    `${scope} pre code,${scope} pre{color:${BLOCK_STYLES.code.color}}`
  ].join("\n");
}
