import { missingImagePaths } from "../core/images/image.ts";
import type { Id, Page, SpecDocument } from "../core/model/types.ts";
import { objectBounds, objectItem, pageScene, type SceneItem } from "../core/scene/scene.ts";
import { CSS_FAMILY, CSS_FONT_RULES, FONT_FACES, type FontKey, type FontSet } from "../core/text/fonts.ts";

/**
 * Export SVG (jalon J10) : généré depuis la MÊME liste d'affichage que l'écran et le PDF — ni capture, ni canevas.
 * - unités physiques (`width="210mm"`), repère en mm ;
 * - une page entière, ou une sélection d'objets (cadrée sur leur encombrement, avec une marge) ;
 * - texte conservé (polices IBM Plex embarquées en `@font-face`, seulement les styles utilisés) ou converti en
 *   TRACÉS (contours de glyphes) : rendu identique partout, et base de l'export PNG.
 * Aucun élément d'interface (sélection, poignées, grille) n'existe dans la scène : il ne peut pas fuir à l'export.
 */

export interface SvgOptions {
  textMode: "text" | "paths";
  /** Polices (WOFF en base64) pour le mode texte. */
  fontData?: Partial<Record<FontKey, string>>;
  /** Contours de glyphes pour le mode tracés : chemin M/L/C/Z d'un texte posé en (0, 0) sur sa ligne de base. */
  outline?: (font: FontKey, text: string, size: number) => string;
  /** Fond (null : transparent). */
  background?: string | null;
  title?: string;
  /** Images : URL data: d'une ressource (null : cadre barré). */
  assetHref?: (id: string) => string | null;
}

interface Box { x: number; y: number; w: number; h: number }

const n = (v: number) => +v.toFixed(3);
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

function itemSvg(it: SceneItem, opts: SvgOptions, used: Set<FontKey>): string {
  let s = `<g transform="translate(${n(it.x)} ${n(it.y)})${it.rot ? ` rotate(${it.rot} ${n(it.w / 2)} ${n(it.h / 2)})` : ""}">`;
  for (const im of it.images ?? []) {
    const href = opts.assetHref?.(im.asset) ?? null;
    s += href
      ? `<image x="${n(im.x)}" y="${n(im.y)}" width="${n(im.w)}" height="${n(im.h)}" preserveAspectRatio="none" href="${href}"${im.opacity < 1 ? ` opacity="${im.opacity}"` : ""}/>`
      : missingImagePaths(im.w, im.h).map(p => `<path d="${p.d}" fill="${p.fill ?? "none"}" stroke="${p.stroke}" stroke-width="${p.width}"/>`).join("");
  }
  for (const p of it.paths) {
    if (p.role === "port") continue; // marqueurs de port : aide à l'écran, pas dans les exports
    s += `<path d="${p.d}" fill="${p.fill ?? "none"}"`
      + (p.fill && p.fillOpacity < 1 ? ` fill-opacity="${p.fillOpacity}"` : "")
      + (p.stroke && p.width > 0 ? ` stroke="${p.stroke}" stroke-width="${p.width}"` + (p.dash ? ` stroke-dasharray="${p.dash.join(" ")}"` : "") + (p.cap === "round" ? ` stroke-linecap="round"` : "") : "")
      + (p.opacity < 1 ? ` opacity="${p.opacity}"` : "") + "/>";
  }
  for (const f of it.fragments) {
    if (opts.textMode === "paths" && opts.outline) {
      const d = opts.outline(f.font, f.text, f.size);
      if (d) s += `<path transform="translate(${n(f.x)} ${n(f.y)})" d="${d}" fill="${f.color}"/>`;
      continue;
    }
    used.add(f.font);
    const face = FONT_FACES[f.font];
    s += `<text x="${n(f.x)}" y="${n(f.y)}" font-family="${CSS_FAMILY[face.family]}" font-weight="${face.weight}"${face.italic ? ` font-style="italic"` : ""} font-size="${n(f.size)}" fill="${f.color}">${esc(f.text)}</text>`;
  }
  return s + "</g>";
}

/** Document SVG autonome d'une liste d'éléments, cadré sur `box` (mm). */
export function svgFromItems(items: SceneItem[], box: Box, opts: SvgOptions): string {
  const used = new Set<FontKey>();
  const body = items.map(it => itemSvg(it, opts, used)).join("");
  let defs = "";
  if (used.size) {
    const faces = [...used].sort().map(k => {
      const f = FONT_FACES[k], data = opts.fontData?.[k];
      // Format d'après la signature : WOFF (« wOFF »), OpenType CFF (« OTTO »), TrueType sinon (polices choisies, J12).
      const [mime, fmt] = data?.startsWith("d09GR") ? ["font/woff", "woff"] : data?.startsWith("T1RUTw") ? ["font/otf", "opentype"] : ["font/ttf", "truetype"];
      return data ? `@font-face{font-family:"${CSS_FAMILY[f.family]}";font-weight:${f.weight};font-style:${f.italic ? "italic" : "normal"};src:url(data:${mime};base64,${data}) format("${fmt}")}` : "";
    }).join("");
    defs = `<style>${faces}text{white-space:pre;${CSS_FONT_RULES}}</style>`;
  }
  const bg = opts.background ? `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="${opts.background}"/>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<svg xmlns="http://www.w3.org/2000/svg" width="${n(box.w)}mm" height="${n(box.h)}mm" viewBox="${n(box.x)} ${n(box.y)} ${n(box.w)} ${n(box.h)}">`
    + (opts.title ? `<title>${esc(opts.title)}</title>` : "") + defs + bg + body + `</svg>\n`;
}

/** Page entière, aux dimensions exactes de la feuille. */
export function pageSvg(doc: SpecDocument, page: Page, fonts: FontSet, opts: SvgOptions): string {
  return svgFromItems(pageScene(doc, page, fonts), { x: 0, y: 0, w: page.size.w, h: page.size.h }, { title: page.name, ...opts });
}

/** Sélection d'objets (d'une même page), cadrée sur leur encombrement + marge (mm). */
export function selectionSvg(doc: SpecDocument, ids: Id[], fonts: FontSet, opts: SvgOptions, margin = 3): string | null {
  const page = doc.pages.find(p => ids.some(id => p.order.includes(id)));
  if (!page) return null;
  const set = new Set(ids);
  // Un fil dont les deux bouts sont choisis fait partie de la sélection, même sans avoir été cliqué.
  const endId = (e: unknown) => (typeof e === "string" ? e : (e as { obj?: Id } | undefined)?.obj);
  for (const id of page.order) {
    const o = doc.objects[id];
    if (o?.type !== "connector" && o?.type !== "transition") continue;
    const from = endId(o.props.from), to = endId(o.props.to);
    if (from && to && set.has(from) && set.has(to)) set.add(id);
  }
  const objs = page.order.filter(id => set.has(id)).map(id => doc.objects[id]!).filter(Boolean);
  const items = objs.map(o => objectItem(o, fonts)).filter((x): x is SceneItem => !!x);
  if (!items.length) return null;
  const b = objs.map(objectBounds);
  const x0 = Math.min(...b.map(r => r.x)) - margin, y0 = Math.min(...b.map(r => r.y)) - margin;
  const x1 = Math.max(...b.map(r => r.x + r.w)) + margin, y1 = Math.max(...b.map(r => r.y + r.h)) + margin;
  return svgFromItems(items, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, opts);
}
