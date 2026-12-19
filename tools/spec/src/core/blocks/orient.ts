/** Orientation d'un bloc : elle tient à ses ports. Une porte ou un gain pointe vers le côté de sa sortie. */

import type { SpecObject } from "../model/types.ts";
import { blockProps, type Port, type Side } from "./blocks.ts";

const NEXT: Record<Side, Side> = { left: "top", top: "right", right: "bottom", bottom: "left" };
const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

export const outSide = (ports: Port[]): Side => ports.find(p => p.dir === "out")?.side ?? "right";

/** Miroir : l'entrée et la sortie changent de côté (gauche ↔ droite, ou haut ↔ bas pour un bloc debout). */
export function mirrorBlock(o: SpecObject): void {
  const ports = blockProps(o).ports, dir = outSide(ports);
  const across = dir === "left" || dir === "right";
  o.props = {
    ...o.props,
    ports: ports.map(p => {
      const swapped = (p.side === "left" || p.side === "right") === across;
      if (swapped) return { ...p, side: OPPOSITE[p.side] };
      return p.t === undefined ? p : { ...p, t: +(1 - p.t).toFixed(6) };
    })
  };
}

/** Quart de tour horaire : les ports changent de côté, la boîte échange largeur et hauteur autour de son centre. */
export function quarterTurn(o: SpecObject): void {
  const { w, h } = o;
  o.props = {
    ...o.props,
    ports: blockProps(o).ports.map(p => ({
      ...p, side: NEXT[p.side],
      // Sur un côté debout, la position (depuis le haut) devient une abscisse comptée dans l'autre sens.
      ...(p.t !== undefined && (p.side === "left" || p.side === "right") ? { t: +(1 - p.t).toFixed(6) } : {})
    }))
  };
  o.x = +(o.x + (w - h) / 2).toFixed(3); o.y = +(o.y + (h - w) / 2).toFixed(3);
  o.w = h; o.h = w;
}
