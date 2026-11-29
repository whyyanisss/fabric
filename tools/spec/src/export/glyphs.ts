/** Mesure et contours des glyphes (fontkit) : sans Node, utilisable dans l’application de bureau comme dans les tests. */
import fontkit from "@pdf-lib/fontkit";
import { FONT_FEATURES, FONT_KEYS, fontkitMetrics, type FontKey, type FontSet } from "../core/text/fonts.ts";
import { normalizePath } from "../core/geometry/paths.ts";

export function metricsFromBytes(bytes: Record<FontKey, Uint8Array>): FontSet {
  const out = {} as FontSet;
  for (const k of FONT_KEYS) out[k] = fontkitMetrics(fontkit.create(bytes[k]) as never);
  return out;
}

interface FkGlyph { path: { toSVG(): string } }
interface FkFont { unitsPerEm: number; layout(t: string, f?: Record<string, boolean>): { glyphs: FkGlyph[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] } }

/**
 * Contours de glyphes (texte converti en tracés, export SVG « tracés » et PNG) : mêmes avances que la mise en page
 * (crénage et ligatures désactivés), chemin M/L/C/Z posé en (0, 0) sur la ligne de base, en mm. Mémorisé.
 */
export function outlinesFromBytes(bytes: Record<FontKey, Uint8Array>): (font: FontKey, text: string, size: number) => string {
  const fonts = {} as Record<FontKey, FkFont>;
  const memo = new Map<string, string>();
  return (key, text, size) => {
    const id = `${key}|${size}|${text}`;
    const hit = memo.get(id);
    if (hit !== undefined) return hit;
    const font = (fonts[key] ??= fontkit.create(bytes[key]) as unknown as FkFont);
    const run = font.layout(text, { ...FONT_FEATURES });
    const k = size / font.unitsPerEm;
    let x = 0, d = "";
    run.glyphs.forEach((g, i) => {
      const p = run.positions[i]!;
      const gd = g.path.toSVG();
      // Repère de la police : y vers le haut → y vers le bas de l'écran.
      if (gd) d += normalizePath(gd, [k, 0, 0, -k, (x + p.xOffset) * k, -p.yOffset * k]);
      x += p.xAdvance;
    });
    memo.set(id, d);
    return d;
  };
}

