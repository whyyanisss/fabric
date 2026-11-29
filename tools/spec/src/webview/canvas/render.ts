import { missingImagePaths } from "../../core/images/image.ts";
import type { SceneItem } from "../../core/scene/scene.ts";
import { CSS_FAMILY, CSS_FONT_RULES, FONT_FACES, FONT_KEYS } from "../../core/text/fonts.ts";

/**
 * Scène → SVG (mm). Le texte est dessiné fragment par fragment aux positions calculées par le moteur :
 * le navigateur ne décide d'aucun retour à la ligne.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const n = (v: number) => +v.toFixed(3);

/** Classes CSS des polices (`.f-sans-bold`…), à injecter une fois dans la page. */
export function fontClassesCss(): string {
  return FONT_KEYS.map(k => {
    const f = FONT_FACES[k];
    const fb = f.family === "sans" || f.family === "mono" ? "" : `,"${CSS_FAMILY.sans}"`; // emplacement libre : police du texte
    return `.f-${k}{font-family:"${CSS_FAMILY[f.family]}"${fb};font-weight:${f.weight};font-style:${f.italic ? "italic" : "normal"}}`;
  }).join("\n") + `\nsvg.page text{white-space:pre;${CSS_FONT_RULES}text-rendering:geometricPrecision}`;
}

/** Contenu SVG d'un élément, dans son repère (sans son groupe englobant ni sa transformation). */
let assetHref: (id: string) => string | null = () => null;
/** Données des images (URL data:) fournies par l'hôte ; une image sans données est dessinée en cadre barré. */
export function setAssetResolver(fn: (id: string) => string | null): void { assetHref = fn; }

export function itemInner(it: SceneItem): string {
  // Zone de clic : la boîte, ou le tracé élargi pour un trait fin.
  let s = it.linear
    ? it.paths.slice(0, 1).map(p => `<path class="hit line" d="${p.d}"/>`).join("")
    : `<rect class="hit" x="0" y="0" width="${n(it.w)}" height="${n(Math.max(it.h, 2))}"/>`;
  for (const im of it.images ?? []) {
    const href = assetHref(im.asset);
    s += href
      ? `<image x="${n(im.x)}" y="${n(im.y)}" width="${n(im.w)}" height="${n(im.h)}" preserveAspectRatio="none" href="${href}"${im.opacity < 1 ? ` opacity="${im.opacity}"` : ""}/>`
      : missingImagePaths(im.w, im.h).map(p => `<path d="${p.d}" fill="${p.fill ?? "none"}" stroke="${p.stroke}" stroke-width="${p.width}"/>`).join("");
  }
  for (const p of it.paths) {
    s += `<path${p.role ? ` class="${p.role}"` : ""} d="${p.d}" fill="${p.fill ?? "none"}"`
      + (p.fill && p.fillOpacity < 1 ? ` fill-opacity="${p.fillOpacity}"` : "")
      + (p.stroke && p.width > 0 ? ` stroke="${p.stroke}" stroke-width="${p.width}"` + (p.dash ? ` stroke-dasharray="${p.dash.join(" ")}"` : "") + (p.cap === "round" ? ` stroke-linecap="round"` : "") : "")
      + (p.opacity < 1 ? ` opacity="${p.opacity}"` : "") + "/>";
  }
  for (const f of it.fragments) {
    s += `<text class="f-${f.font}" x="${n(f.x)}" y="${n(f.y)}" font-size="${n(f.size)}" fill="${f.color}">${esc(f.text)}</text>`;
  }
  return s;
}

/** Transformation SVG d'un objet : translation puis rotation autour du centre de sa boîte. */
export function itemTransform(o: { x: number; y: number; w: number; h: number; rot: number }): string {
  return `translate(${n(o.x)} ${n(o.y)})` + (o.rot ? ` rotate(${o.rot} ${n(o.w / 2)} ${n(o.h / 2)})` : "");
}

export function itemSvg(it: SceneItem, editing: string | null): string {
  return `<g class="obj ${it.kind}${it.id === editing ? " editing" : ""}" data-id="${esc(it.id)}" transform="${itemTransform(it)}">${itemInner(it)}</g>`;
}

export function sceneSvg(items: SceneItem[], editing: string | null): string {
  return items.map(it => itemSvg(it, editing)).join("");
}
