/**
 * Polices embarquées (Google Sans pour le texte, IBM Plex Mono pour le code ; licence OFL) et mesure du texte.
 *
 * RÈGLE DE FIDÉLITÉ : le crénage, les ligatures et les alternatives contextuelles sont DÉSACTIVÉS partout
 * (mesure, écran, édition, PDF). pdf-lib n'applique que les avances nominales des glyphes ; avec ces réglages,
 * les quatre rendus utilisent exactement les mêmes largeurs, donc les mêmes retours à la ligne.
 */

/**
 * Familles : texte (`sans`), code (`mono`) et trois polices supplémentaires (`x1` à `x3`, J15) que des zones de
 * texte peuvent choisir. Chaque famille supplémentaire a 4 styles (normal, italique, gras, gras italique).
 */
export type Family = "sans" | "mono" | "x1" | "x2" | "x3";
export const EXTRA_FAMILIES = ["x1", "x2", "x3"] as const;
export type ExtraFamily = (typeof EXTRA_FAMILIES)[number];
type Four = "regular" | "italic" | "bold" | "bolditalic";

export type FontKey =
  | "sans-regular" | "sans-italic" | "sans-bold" | "sans-bolditalic" | "sans-semibold" | "sans-semibolditalic"
  | "mono-regular" | "mono-italic" | "mono-bold" | "mono-bolditalic"
  | `${ExtraFamily}-${Four}`;

export interface FontFaceInfo {
  file: string;
  family: Family;
  weight: 400 | 600 | 700;
  italic: boolean;
}

export const FONT_FACES: Record<FontKey, FontFaceInfo> = {
  "sans-regular": { file: "GoogleSans-Regular.woff", family: "sans", weight: 400, italic: false },
  "sans-italic": { file: "GoogleSans-Italic.woff", family: "sans", weight: 400, italic: true },
  "sans-semibold": { file: "GoogleSans-SemiBold.woff", family: "sans", weight: 600, italic: false },
  "sans-semibolditalic": { file: "GoogleSans-SemiBoldItalic.woff", family: "sans", weight: 600, italic: true },
  "sans-bold": { file: "GoogleSans-Bold.woff", family: "sans", weight: 700, italic: false },
  "sans-bolditalic": { file: "GoogleSans-BoldItalic.woff", family: "sans", weight: 700, italic: true },
  "mono-regular": { file: "IBMPlexMono-Regular.woff", family: "mono", weight: 400, italic: false },
  "mono-italic": { file: "IBMPlexMono-Italic.woff", family: "mono", weight: 400, italic: true },
  "mono-bold": { file: "IBMPlexMono-Bold.woff", family: "mono", weight: 700, italic: false },
  "mono-bolditalic": { file: "IBMPlexMono-BoldItalic.woff", family: "mono", weight: 700, italic: true },
  // Polices supplémentaires : Google Sans tant qu'aucune police n'est choisie pour l'emplacement.
  ...Object.fromEntries(EXTRA_FAMILIES.flatMap(x => [
    [`${x}-regular`, { file: "GoogleSans-Regular.woff", family: x, weight: 400, italic: false }],
    [`${x}-italic`, { file: "GoogleSans-Italic.woff", family: x, weight: 400, italic: true }],
    [`${x}-bold`, { file: "GoogleSans-Bold.woff", family: x, weight: 700, italic: false }],
    [`${x}-bolditalic`, { file: "GoogleSans-BoldItalic.woff", family: x, weight: 700, italic: true }]
  ])) as Record<`${ExtraFamily}-${Four}`, FontFaceInfo>
};

export const FONT_KEYS = Object.keys(FONT_FACES) as FontKey[];

/** Noms CSS propres à SPEC : jamais confondus avec une installation locale de ces polices. */
export const CSS_FAMILY: Record<Family, string> = { sans: "SPEC Sans", mono: "SPEC Mono", x1: "SPEC X1", x2: "SPEC X2", x3: "SPEC X3" };

/** Pile CSS d'une famille : l'autre famille SPEC sert de secours, comme `fallbackFont` dans le moteur. */
export const CSS_STACK: Record<Family, string> = {
  // Variable CSS : une zone de texte en police supplémentaire la remplace dans l'éditeur (J15).
  sans: `var(--spec-sans,"SPEC Sans"),"SPEC Sans","SPEC Mono"`, mono: `"SPEC Mono","SPEC Sans"`,
  x1: `"SPEC X1","SPEC Sans","SPEC Mono"`, x2: `"SPEC X2","SPEC Sans","SPEC Mono"`, x3: `"SPEC X3","SPEC Sans","SPEC Mono"`
};

/** Fonctionnalités OpenType appliquées par fontkit et pdf-lib (voir la règle ci-dessus). */
export const FONT_FEATURES = { kern: false, liga: false, clig: false, calt: false, dlig: false } as const;

/** Équivalent CSS des réglages ci-dessus, pour l'écran et l'éditeur. */
export const CSS_FONT_RULES = `font-kerning:none;font-variant-ligatures:none;font-feature-settings:"kern" 0,"liga" 0,"clig" 0,"calt" 0;`;

/** Police la plus proche : la famille mono n'a pas de demi-gras (600 → 700). */
export function pickFont(family: Family, weight: number, italic: boolean): FontKey {
  if (family !== "sans" && family !== "mono") return `${family}-${weight >= 600 ? "bold" : "regular"}${italic ? "italic" : ""}`.replace("regularitalic", "italic") as FontKey;
  if (family === "mono") return `mono-${weight >= 600 ? "bold" : "regular"}${italic ? "italic" : ""}`.replace("regularitalic", "italic") as FontKey;
  const w = weight >= 700 ? "bold" : weight >= 600 ? "semibold" : "regular";
  return (w === "regular" ? (italic ? "sans-italic" : "sans-regular") : `sans-${w}${italic ? "italic" : ""}`) as FontKey;
}

/** Métriques d'une police, en unités de la police (`unitsPerEm` par em). */
export interface FontMetrics {
  unitsPerEm: number;
  /** Hauteur au-dessus de la ligne de base (positive). */
  ascent: number;
  /** Profondeur sous la ligne de base (positive). */
  descent: number;
  /** Avance horizontale d'une chaîne, sans crénage. */
  advance(text: string): number;
  /** La police contient-elle un glyphe pour ce point de code ? */
  has(codePoint: number): boolean;
}

export type FontSet = Record<FontKey, FontMetrics>;

/** Forme minimale d'une police fontkit (évite d'importer fontkit dans le cœur). */
export interface FontkitLike {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  layout(text: string, features?: Record<string, boolean>): { glyphs: { advanceWidth: number }[] };
  hasGlyphForCodePoint(codePoint: number): boolean;
}

/**
 * Police de secours d'un caractère absent : l'autre famille, même graisse et même style (les CSS de l'éditeur
 * déclarent la même chaîne : "SPEC Mono", "SPEC Sans"). Si aucune ne l'a, la police d'origine (glyphe .notdef).
 */
export function fallbackFont(key: FontKey, codePoint: number, fonts: FontSet): FontKey {
  if (fonts[key].has(codePoint)) return key;
  const f = FONT_FACES[key];
  const other = pickFont(f.family === "sans" ? "mono" : "sans", f.weight, f.italic);
  return fonts[other].has(codePoint) ? other : key;
}

/**
 * Métriques fontkit avec cache : un document mesure les mêmes mots des milliers de fois.
 * L'avance est la somme des `advanceWidth` des glyphes (substitutions appliquées, positionnement ignoré),
 * c'est-à-dire exactement ce que pdf-lib écrit dans le PDF.
 */
export function fontkitMetrics(font: FontkitLike): FontMetrics {
  const cache = new Map<string, number>();
  return {
    unitsPerEm: font.unitsPerEm,
    ascent: font.ascent,
    descent: Math.abs(font.descent),
    advance(text: string): number {
      let w = cache.get(text);
      if (w === undefined) {
        w = 0;
        for (const g of font.layout(text, { ...FONT_FEATURES }).glyphs) w += g.advanceWidth;
        if (cache.size > 20_000) cache.clear();
        cache.set(text, w);
      }
      return w;
    },
    has: cp => font.hasGlyphForCodePoint(cp)
  };
}

/* ---------- Choix des polices du document ---------- */

/**
 * Polices transmises à la webview : chaque fichier une seule fois (base64), et pour chaque clé l'identifiant de son
 * fichier. Plusieurs styles peuvent partager un fichier (police sans demi-gras, emplacements x1–x3 par défaut).
 */
export interface FontPayload { files: Record<string, string>; keys: Record<FontKey, string> }

/** Familles par défaut (embarquées) : utilisées quand le document n'en choisit pas, ou si la sienne est introuvable. */
export const DEFAULT_FAMILIES: Record<Family, string> = { sans: "Google Sans", mono: "IBM Plex Mono", x1: "Google Sans", x2: "Google Sans", x3: "Google Sans" };

/** Familles demandées par un document (`meta.fonts` ; `extra` : polices des zones de texte), défauts compris. */
export function docFamilies(doc: { meta: { fonts?: { sans?: string; mono?: string; extra?: string[] } } }): Record<Family, string> {
  const f = doc.meta.fonts, e = f?.extra ?? [];
  return { sans: f?.sans || DEFAULT_FAMILIES.sans, mono: f?.mono || DEFAULT_FAMILIES.mono, x1: e[0] || DEFAULT_FAMILIES.x1, x2: e[1] || DEFAULT_FAMILIES.x2, x3: e[2] || DEFAULT_FAMILIES.x3 };
}

/** Clé d'un jeu de familles (comparaison, cache). */
export const familiesKey = (f: Record<Family, string>) => `${f.sans}|${f.mono}|${f.x1}|${f.x2}|${f.x3}`;
export const ALL_FAMILIES: Family[] = ["sans", "mono", ...EXTRA_FAMILIES];

/**
 * Fichier de police retenu pour chaque clé d'une famille : même style (italique ou non) si la famille en a, puis
 * graisse la plus proche (à égalité : la plus grasse pour le gras, la plus maigre sinon). Une famille sans italique
 * sert ses fichiers droits aux clés italiques : l'écran, le PDF et la mesure utilisent alors tous le même dessin.
 */
export function chooseFaces<T extends { weight: number; italic: boolean; mono?: boolean }>(faces: T[], family: Family): Partial<Record<FontKey, T>> {
  const out: Partial<Record<FontKey, T>> = {};
  // Le code est posé sur une grille de colonnes : une police à chasse variable y laisserait des trous. IBM Plex Mono reste.
  if (!faces.length || (family === "mono" && faces.some(f => f.mono === false))) return out;
  for (const k of FONT_KEYS) {
    const info = FONT_FACES[k];
    if (info.family !== family) continue;
    const same = faces.filter(f => f.italic === info.italic);
    const pool = same.length ? same : faces;
    let best = pool[0]!;
    for (const f of pool) {
      const d = Math.abs(f.weight - info.weight), db = Math.abs(best.weight - info.weight);
      if (d < db || (d === db && (info.weight >= 600 ? f.weight > best.weight : f.weight < best.weight))) best = f;
    }
    out[k] = best;
  }
  return out;
}

/**
 * Génération des polices : incrémentée quand la webview change de polices (choix du document). Les mises en page
 * mémorisées (code, tableaux, rendu des objets) la comparent pour ne pas resservir des mesures périmées.
 */
export const fontEpoch = { n: 0 };
