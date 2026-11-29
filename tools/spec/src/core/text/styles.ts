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

export type BlockStyleName = "paragraph" | "h1" | "h2" | "h3" | "code";

export const BLOCK_STYLES: Record<BlockStyleName, BlockStyle> = {
  paragraph: { family: "sans", weight: 400, size: 10.5, lineHeight: 1.45, color: "#1F2937", spaceBefore: 1.6 },
  h1: { family: "sans", weight: 600, size: 18, lineHeight: 1.25, color: "#111827", spaceBefore: 4 },
  h2: { family: "sans", weight: 600, size: 14, lineHeight: 1.3, color: "#111827", spaceBefore: 3.2 },
  h3: { family: "sans", weight: 600, size: 12, lineHeight: 1.35, color: "#111827", spaceBefore: 2.4 },
  code: { family: "mono", weight: 400, size: 9, lineHeight: 1.5, color: "#1F2937", spaceBefore: 1.6 }
};

export const CODE_BLOCK = { padX: 2, padY: 1.6, background: "#F6F8FA", border: "#E3E6EA", borderWidth: 0.2 };
export const LIST = { indent: 6, markerGap: 1.6, itemSpace: 0.8, spaceBefore: 1.6, bullets: ["•", "–", "·"] };
export const INLINE_CODE_COLOR = "#9A3412";
/** Une tabulation vaut quatre espaces (éditeur et moteur). */
export const TAB = "    ";

const r = (n: number) => +n.toFixed(4);

/** Hauteur de ligne en mm, telle qu'écrite dans le CSS de l'éditeur (4 décimales). */
export const lineHeightMm = (s: BlockStyle): number => r(s.size * PT_MM * s.lineHeight);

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
      + `letter-spacing:0;word-spacing:0;text-indent:0;tab-size:4;text-rendering:geometricPrecision;${CSS_FONT_RULES}outline:none}`,
    block("p", p),
    block("h1", BLOCK_STYLES.h1),
    block("h2", BLOCK_STYLES.h2),
    block("h3", BLOCK_STYLES.h3),
    block("pre", BLOCK_STYLES.code),
    `${scope} pre{padding:${CODE_BLOCK.padY}mm ${CODE_BLOCK.padX}mm;background:${CODE_BLOCK.background};`
      + `box-shadow:inset 0 0 0 ${CODE_BLOCK.borderWidth}mm ${CODE_BLOCK.border};white-space:pre-wrap;overflow-wrap:break-word}`,
    `${scope} pre code{font:inherit;color:inherit}`,
    `${scope} ul,${scope} ol{margin:${LIST.spaceBefore}mm 0 0;padding:0 0 0 ${LIST.indent}mm;list-style:none}`,
    `${scope} li{margin:${LIST.itemSpace}mm 0 0;padding:0;position:relative}`,
    `${scope} li::before{position:absolute;right:calc(100% + ${LIST.markerGap}mm);top:0;font-family:${CSS_STACK.sans};`
      + `font-weight:400;font-style:normal;font-size:${p.size}pt;line-height:${r(lineHeightMm(p))}mm;color:${p.color};white-space:pre}`,
    bulletRules,
    `${scope} ol{counter-reset:spec-li}`,
    `${scope} ol>li{counter-increment:spec-li}`,
    `${scope} ol>li::before{content:counter(spec-li) "."}`,
    `${scope} :is(p,h1,h2,h3,pre,ul,ol,li):first-child{margin-top:0}`,
    `${scope} strong{font-weight:700}`,
    `${scope} :is(h1,h2,h3) strong{font-weight:700}`,
    `${scope} em{font-style:italic}`,
    `${scope} code{font-family:${CSS_STACK.mono};font-size:1em;color:${INLINE_CODE_COLOR}}`,
    `${scope} pre code,${scope} pre{color:${BLOCK_STYLES.code.color}}`
  ].join("\n");
}
