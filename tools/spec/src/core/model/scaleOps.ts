import type { SpecObject } from "./types.ts";
import { connectorProps, isFree, type End } from "../connectors/connectors.ts";
import { blockProps } from "../blocks/blocks.ts";
import { scaleCols, tableProps } from "../tables/tables.ts";

/** Genres dont la boîte entière suit l'agrandissement ; les autres tirent leur taille de leur contenu. */
const SIZED = new Set(["block", "shape", "state", "image", "instance"]);
/** Genres dont seule la largeur se règle (la hauteur suit le contenu). */
const WIDE = new Set(["text", "code", "caption", "toc"]);

/**
 * Copie d'un objet agrandi de `k` autour du point `anchor` : sa position suit toujours, sa taille selon son genre.
 * Les traits et les textes gardent leur épaisseur et leur corps.
 */
export function scaledObject(o: SpecObject, anchor: { x: number; y: number }, k: number): SpecObject {
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  const sx = (x: number) => r(anchor.x + (x - anchor.x) * k), sy = (y: number) => r(anchor.y + (y - anchor.y) * k);
  const next: SpecObject = { ...o, x: sx(o.x), y: sy(o.y) };
  if (SIZED.has(o.type) || WIDE.has(o.type)) next.w = r(o.w * k);
  if (SIZED.has(o.type)) next.h = r(o.h * k);
  if (o.type === "connector") {
    const c = connectorProps(o), end = (e: End): End => (isFree(e) ? { x: sx(e.x), y: sy(e.y) } : e);
    next.props = { ...o.props, from: end(c.from), to: end(c.to), ...(c.waypoints ? { waypoints: c.waypoints.map(([x, y]) => [sx(x), sy(y)]) } : {}) };
  }
  // Ports placés à la main : à la même fraction de leur côté.
  if (o.type === "block") next.props = { ...o.props, ports: blockProps(o).ports.map(p => (p.at === undefined ? p : { ...p, at: r(p.at * k) })) };
  if (o.type === "table") next.props = scaleCols(tableProps(o), k) as unknown as Record<string, unknown>;
  return next;
}
