import type { Asset, Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import { PDF_MIME, validatePdfPage, type Erased, type PdfRef } from "./pdfPage.ts";

/**
 * Images (jalon J15) : PNG, JPEG ou SVG. Le fichier est rangé à côté du document (`<nom>.assets/`) et référencé par
 * `doc.assets` ; l'objet `image` ne garde que l'identifiant de la ressource. Le rendu d'une image est délégué à
 * chaque sortie (écran, SVG, PNG, PDF), qui sait lire les octets : la scène ne contient que sa place.
 */

export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/svg+xml"] as const;
export const isImageMime = (m: string) => (IMAGE_MIMES as readonly string[]).includes(m);
export const extOf = (mime: string) => (mime === "image/jpeg" ? "jpg" : mime === "image/svg+xml" ? "svg" : mime === PDF_MIME ? "pdf" : "png");

/** Partie visible d'une image, en fractions de l'image entière (0 à 1). */
export interface Crop { x: number; y: number; w: number; h: number }

export interface ImageProps { asset: Id; opacity?: number; crop?: Crop; /** Page reprise d'un PDF, et ce qu'on y a effacé. */ pdf?: PdfRef; erased?: Erased[] }
export const imageProps = (o: { props: Record<string, unknown> }) => o.props as unknown as ImageProps;

/** Place d'une image dans une scène : l'identifiant de la ressource, le rectangle visible (mm, repère de l'objet) et ce qu'il montre. */
export interface SceneImage { asset: Id; x: number; y: number; w: number; h: number; opacity: number; crop?: Crop; /** Page de PDF que l'image représente : l'export PDF la reprend elle-même. */ pdf?: PdfRef }

const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 };
export const imageCrop = (o: { props: Record<string, unknown> }): Crop => imageProps(o).crop ?? WHOLE;

/** Rectangle de l'image entière quand `im` n'en montre qu'une partie. */
export function wholeImage(im: SceneImage): { x: number; y: number; w: number; h: number } {
  const c = im.crop ?? WHOLE, w = im.w / c.w, h = im.h / c.h;
  return { x: im.x - c.x * w, y: im.y - c.y * h, w, h };
}

type Placed = Pick<SpecObject, "x" | "y" | "w" | "h" | "rot" | "props">;

/** Boîte (mm, page) de la partie `next` de l'image : elle ne bouge pas sur la page, même tournée autour de son centre. */
function boxOf(o: Placed, next: Crop): { x: number; y: number; w: number; h: number } {
  const c = imageCrop(o), W = o.w / c.w, H = o.h / c.h, w = next.w * W, h = next.h * H;
  const dx = (next.x - c.x) * W + (w - o.w) / 2, dy = (next.y - c.y) * H + (h - o.h) / 2;
  const a = o.rot * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  return { x: o.x + o.w / 2 + dx * cos - dy * sin - w / 2, y: o.y + o.h / 2 + dx * sin + dy * cos - h / 2, w, h };
}
export const fullBox = (o: Placed) => boxOf(o, WHOLE);

/** Recadre l'objet ; l'image entière ne garde pas de cadre. */
export function cropTo(o: Placed, next: Crop): void {
  Object.assign(o, boxOf(o, next));
  const { crop: _, ...rest } = o.props;
  o.props = next.w > 1 - 1e-6 && next.h > 1 - 1e-6 ? rest : { ...rest, crop: next };
}

/** Cadre tiré par une poignée (« n », « se »… ; vide : déplacé), sans sortir de l'image ni passer sous `min`. */
export function dragCrop(c: Crop, handle: string, dx: number, dy: number, min: { w: number; h: number }): Crop {
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  if (!handle) return { ...c, x: clamp(c.x + dx, 0, 1 - c.w), y: clamp(c.y + dy, 0, 1 - c.h) };
  let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h;
  const mw = Math.min(min.w, c.w), mh = Math.min(min.h, c.h);
  if (handle.includes("w")) x0 = clamp(x0 + dx, 0, x1 - mw);
  if (handle.includes("e")) x1 = clamp(x1 + dx, x0 + mw, 1);
  if (handle.includes("n")) y0 = clamp(y0 + dy, 0, y1 - mh);
  if (handle.includes("s")) y1 = clamp(y1 + dy, y0 + mh, 1);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Balise SVG d'une image, la même à l'écran et dans les exports ; recadrée : un `<svg>` imbriqué coupe ce qui dépasse. */
export function imageSvg(im: SceneImage, href: string): string {
  const n = (v: number) => +v.toFixed(3), box = (b: { x: number; y: number; w: number; h: number }) => `x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}"`;
  const tag = (b: { x: number; y: number; w: number; h: number }) => `<image ${box(b)} preserveAspectRatio="none" href="${href}"${im.opacity < 1 ? ` opacity="${im.opacity}"` : ""}/>`;
  if (!im.crop) return tag(im);
  const f = wholeImage(im);
  return `<svg ${box(im)} overflow="hidden">${tag({ ...f, x: f.x - im.x, y: f.y - im.y })}</svg>`;
}

/** Taille d'affichage (mm) d'une image de `px` pixels : 96 ppp, ramenée à `maxW` en gardant les proportions. */
export function imageSize(pxW: number, pxH: number, maxW: number): { w: number; h: number } {
  let w = Math.max(1, pxW) * 25.4 / 96, h = Math.max(1, pxH) * 25.4 / 96;
  if (w > maxW) { h *= maxW / w; w = maxW; }
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}

export function createImage(page: Id, asset: Asset, x: number, y: number, w: number, h: number): SpecObject {
  return { id: newId("o"), page, type: "image", x, y, w, h, rot: 0, locked: false, hidden: false, group: null, props: { asset: asset.id }, style: {} };
}

/** Cadre gris barré : image dont le fichier est introuvable (ou pas encore chargé). */
export function missingImagePaths(w: number, h: number): ScenePath[] {
  const base = { fillOpacity: 1, dash: null, cap: "butt" as const, opacity: 1 };
  return [
    { ...base, d: `M0 0L${w} 0L${w} ${h}L0 ${h}Z`, fill: "#F3F4F6", stroke: "#9CA3AF", width: 0.3 },
    { ...base, d: `M0 0L${w} ${h}M${w} 0L0 ${h}`, fill: null, stroke: "#CBD5E1", width: 0.25 }
  ];
}

export function validateImage(o: { props: Record<string, unknown> }, path: string, assets: Record<string, unknown> | null): string[] {
  const e: string[] = [], p = o.props;
  if (typeof p.asset !== "string" || !assets || !(p.asset in assets)) e.push(`${path}.props.asset : ressource absente de « assets »`);
  if (p.opacity !== undefined && (typeof p.opacity !== "number" || p.opacity < 0 || p.opacity > 1)) e.push(`${path}.props.opacity : nombre de 0 à 1 attendu`);
  const c = p.crop as Partial<Crop> | undefined;
  if (c !== undefined) {
    const ok = !!c && typeof c === "object" && [c.x, c.y, c.w, c.h].every(v => typeof v === "number" && Number.isFinite(v))
      && c.x! >= 0 && c.y! >= 0 && c.w! > 0 && c.h! > 0 && c.x! + c.w! <= 1 + 1e-6 && c.y! + c.h! <= 1 + 1e-6;
    if (!ok) e.push(`${path}.props.crop : cadre compris dans l'image attendu (x, y, w, h de 0 à 1)`);
  }
  e.push(...validatePdfPage(p, path, assets));
  return e;
}
