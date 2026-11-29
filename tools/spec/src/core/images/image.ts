import type { Asset, Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { ScenePath } from "../shapes/shapes.ts";

/**
 * Images (jalon J15) : PNG, JPEG ou SVG. Le fichier est rangé à côté du document (`<nom>.assets/`) et référencé par
 * `doc.assets` ; l'objet `image` ne garde que l'identifiant de la ressource. Le rendu d'une image est délégué à
 * chaque sortie (écran, SVG, PNG, PDF), qui sait lire les octets : la scène ne contient que sa place.
 */

export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/svg+xml"] as const;
export const isImageMime = (m: string) => (IMAGE_MIMES as readonly string[]).includes(m);
export const extOf = (mime: string) => (mime === "image/jpeg" ? "jpg" : mime === "image/svg+xml" ? "svg" : "png");

export interface ImageProps { asset: Id; opacity?: number }
export const imageProps = (o: { props: Record<string, unknown> }) => o.props as unknown as ImageProps;

/** Place d'une image dans une scène : l'identifiant de la ressource et le rectangle (mm, repère de l'objet). */
export interface SceneImage { asset: Id; x: number; y: number; w: number; h: number; opacity: number }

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
  return e;
}
