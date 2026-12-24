import { parseDocument } from "../core/model/document.ts";
import { objectBounds, pageScene } from "../core/scene/scene.ts";
import { metricsFromBytes, outlinesFromBytes } from "../export/glyphs.ts";
import { svgFromItems } from "../export/svg.ts";
import { findLines, textsOf } from "../../../../sdk/doc-text.ts";
import { fs, toBase64 } from "../../../../sdk/native.ts";
import * as path from "../../../../sdk/path.ts";
import type { Thumbnail } from "../../../../sdk/thumbnail.ts";
import { documentFonts } from "./fonts.ts";

/**
 * Aperçu d'un document dans Ctrl+K, depuis la page de n'importe quel outil : la première page, ou celle qui contient
 * les mots cherchés, objets trouvés encadrés. Même liste d'affichage que l'écran et les exports.
 * Ne pas importer sdk/index.ts ici : ses raccourcis seraient posés une seconde fois.
 */

type Fonts = { metrics: ReturnType<typeof metricsFromBytes>; outline: ReturnType<typeof outlinesFromBytes> };
/** Dernières polices employées : presque tous les documents ont les mêmes. */
let last: { key: string; fonts: Fonts } | null = null;

export async function thumbnail(file: string, text: string, query: string, mark: string, wanted = 0): Promise<Thumbnail | null> {
  const r = parseDocument(text);
  if (r.status !== "ok") return null;
  const { doc } = r, pages = doc.pages.filter(p => p.kind !== "master");
  const found = (id: string) => !!query && !!doc.objects[id] && findLines(textsOf(JSON.stringify(doc.objects[id])), query, 1).length > 0;
  const at = wanted ? Math.min(wanted, pages.length) - 1 : Math.max(0, pages.findIndex(p => p.order.some(found))), page = pages[at];
  if (!page) return null;

  const dir = path.dirname(file), f = await documentFonts(doc, dir);
  if (last?.key !== f.key) last = { key: f.key, fonts: { metrics: metricsFromBytes(f.bytes), outline: outlinesFromBytes(f.bytes) } };
  const { metrics, outline } = last.fonts, items = pageScene(doc, page, metrics);
  const images = new Map<string, string>();
  await Promise.all([...new Set(items.flatMap(it => (it.images ?? []).map(im => im.asset)))].map(async id => {
    const a = doc.assets[id];
    if (a) try { images.set(id, `data:${a.mime};base64,${toBase64(await fs.readBytes(path.resolve(dir, a.path)))}`); } catch { /* cadre barré */ }
  }));
  const { w, h } = page.size;
  const svg = svgFromItems(items, { x: 0, y: 0, w, h }, { textMode: "paths", outline, background: "#FFFFFF", assetHref: id => images.get(id) ?? null });
  const frames = page.order.filter(found).map(id => {
    const b = objectBounds(doc.objects[id]!);
    return `<rect x="${b.x - 1.5}" y="${b.y - 1.5}" width="${b.w + 3}" height="${b.h + 3}" rx="1.5" fill="none" stroke="${mark}" stroke-width="1.2"/>`;
  }).join("");
  return { svg: svg.replace(/<\/svg>\s*$/, `${frames}</svg>`), note: pages.length > 1 ? `page ${at + 1} / ${pages.length}` : "1 page" };
}
