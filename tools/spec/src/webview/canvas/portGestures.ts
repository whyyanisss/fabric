import { blockProps, portPlaces, portRange } from "../../core/blocks/blocks.ts";
import { alignTargets, portSnap, sideFraction } from "../../core/blocks/align.ts";
import { dragSide } from "../../core/blocks/portOrder.ts";
import type { Id, SpecObject } from "../../core/model/types.ts";
import { flowPartAt } from "../../core/docs/docfields.ts";
import type { Gesture } from "./gesture.ts";
import type { Interaction } from "./interact.ts";
import type { Attach } from "./wires.ts";

/**
 * Alt+glisser un port d'un bloc : il coulisse le long de son côté (pas de 2,5 mm ; Maj : libre), ou passe sur un
 * autre côté si on l'y emmène franchement. Près de la position qui rendrait son fil droit, il s'y colle (aimant de 2 mm). Le reste
 * du bloc ne bouge pas.
 */

type PortMove = Extract<Gesture, { kind: "portmove" }>;

export function portMoveDown(ix: Interaction, port: Attach, pageId: Id): boolean {
  const o = port.obj ? ix.ctx.doc()?.objects[port.obj] : undefined;
  const end = port.end as { obj: string; port?: string };
  if (!o || o.type !== "block" || o.locked || o.rot || !end.port) return false;
  if (blockProps(o).symbol) { ix.ctx.flash("Les bornes de ce symbole sont fixes : tournez-le (R) ou retournez-le (X)."); ix.g = null; return true; }
  ix.g = { kind: "portmove", pageId, id: o.id, port: end.port, v: null, side: null };
  ix.select([o.id]);
  return true;
}

/** Bloc tel qu'il sera au lâcher : le port tenu est à sa nouvelle place. */
function movedBlock(o: SpecObject, g: PortMove): SpecObject {
  const { v, side } = g;
  if (v === null || !side) return o;
  return { ...o, props: { ...o.props, ports: blockProps(o).ports.map(p => (p.id === g.port ? { ...p, side, t: sideFraction(o, side, v) } : p)) } };
}

const SIDE_NAME = { left: "gauche", right: "droite", top: "haut", bottom: "bas" };

/** Repère du geste : côté visé surligné, point là où le port va se poser, et son nom à l'extérieur du bloc. */
export function portMoveOverlay(ix: Interaction, g: PortMove, px: (v: number) => number): string {
  const o = ix.ctx.doc()?.objects[g.id];
  if (!o) return "";
  const pl = portPlaces(movedBlock(o, g)).find(q => q.port.id === g.port);
  if (!pl) return "";
  const { side, name } = pl.port, x = o.x + pl.x, y = o.y + pl.y;
  const x0 = o.x + (side === "right" ? o.w : 0), y0 = o.y + (side === "bottom" ? o.h : 0);
  const x1 = o.x + (side === "left" ? 0 : o.w), y1 = o.y + (side === "top" ? 0 : o.h);
  const label = [name, SIDE_NAME[side]].filter(Boolean).join(" · ").replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`);
  const w = px((name.length + SIDE_NAME[side].length + 3) * 6.8 + 12), h = px(18), gap = px(14);
  const tx = pl.nx < 0 ? x - gap - w : pl.nx > 0 ? x + gap : x - w / 2, ty = pl.ny < 0 ? y - gap - h : pl.ny > 0 ? y + gap : y - h / 2;
  return `<line class="port-side" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke-width="${px(4)}"/>`
    + `<circle class="port-land" cx="${x}" cy="${y}" r="${px(6)}" stroke-width="${px(2)}"/>`
    + `<g class="sel-dim"><rect x="${tx}" y="${ty}" width="${w}" height="${h}" rx="${px(3)}"/><text x="${tx + w / 2}" y="${ty + h * 0.68}" font-size="${px(11)}" text-anchor="middle">${label}</text></g>`;
}

/** Clic sur la suite d'un texte de cours (page de suite) : le texte d'origine est sélectionné (case « Suite sur les pages suivantes »…). */
export function flowDown(ix: Interaction, hit: { pageId: Id; x: number; y: number }): boolean {
  const doc = ix.ctx.doc(), fonts = ix.ctx.fonts(), part = doc && fonts ? flowPartAt(doc, hit.pageId, hit.x, hit.y, fonts) : null;
  if (!part) return false;
  ix.select([part.src.id]);
  ix.g = null;
  return true;
}

export function portMoveMove(ix: Interaction, g: PortMove, clientX: number, clientY: number, free: boolean): void {
  const doc = ix.ctx.doc()!, o = doc.objects[g.id];
  if (!o) return;
  const pt = blockProps(o).ports.find(p => p.id === g.port);
  if (!pt) return;
  const at = ix.ctx.workspace.toPage(g.pageId, clientX, clientY), u = at.x - o.x, w = at.y - o.y;
  const side = dragSide(o, pt.side, u, w), vertical = side === "left" || side === "right";
  let v = vertical ? w : u;
  if (!free) v = Math.round(v / 2.5) * 2.5;
  const target = side === pt.side ? alignTargets(doc, o.id).get(pt.id) : undefined;
  if (target !== undefined && Math.abs((vertical ? w : u) - target) < 2) v = target;
  const [lo, hi] = portRange(o, side);
  v = Math.round(Math.max(lo, Math.min(hi, v)) * 100) / 100;
  if (v === g.v && side === (g.side ?? pt.side)) return;
  g.v = v;
  g.side = side;
  const tmp = movedBlock(o, g);
  ix.ctx.workspace.preview(tmp);
  ix.previewWires(new Map([[o.id, tmp]]));
  ix.draw();
}

export function portMoveUp(ix: Interaction, g: PortMove): void {
  const v = g.v, side = g.side;
  if (v !== null) {
    ix.ctx.edit(d => {
      const t = d.objects[g.id]!;
      t.props = { ...t.props, ports: blockProps(t).ports.map(p => (p.id === g.port ? { ...p, t: sideFraction(t, side ?? p.side, v), ...(side ? { side } : {}) } : p)) };
    });
    ix.ctx.flash("Port déplacé (clic droit sur le bloc ▸ « Répartir les ports automatiquement » pour revenir).");
  }
  ix.draw();
}

/** Bloc seul déplacé : il se cale pour que ses fils soient droits. `dx`, `dy` à zéro : axe bloqué (Maj). */
export function portMagnet(ix: Interaction, g: Extract<Gesture, { kind: "move" }>, tol: number, locked: boolean, dx: number, dy: number): void {
  if (g.ids.length !== 1) return;
  const p = portSnap(ix.ctx.doc()!, g.ids[0]!, g.dx, g.dy, tol);
  if (p.gy.length && !(locked && dy === 0)) { g.dy = p.dy; g.gy = p.gy; g.gaps = g.gaps?.filter(x => x.axis === "x"); }
  if (p.gx.length && !(locked && dx === 0)) { g.dx = p.dx; g.gx = p.gx; g.gaps = g.gaps?.filter(x => x.axis === "y"); }
}
