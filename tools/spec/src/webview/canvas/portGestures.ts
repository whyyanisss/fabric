import { blockProps, portRange } from "../../core/blocks/blocks.ts";
import { alignTargets, portSnap, sideFraction } from "../../core/blocks/align.ts";
import type { Id } from "../../core/model/types.ts";
import { flowPartAt } from "../../core/docs/docfields.ts";
import type { Gesture } from "./gesture.ts";
import type { Interaction } from "./interact.ts";
import type { Attach } from "./wires.ts";

/**
 * Alt+glisser un port d'un bloc : il coulisse le long de son côté (pas de 2,5 mm ; Maj : libre), ou passe sur un
 * autre côté si on l'y emmène. Près de la position qui rendrait son fil droit, il s'y colle (aimant de 2 mm). Le reste
 * du bloc ne bouge pas.
 */

type PortMove = Extract<Gesture, { kind: "portmove" }>;

export function portMoveDown(ix: Interaction, port: Attach, pageId: Id): boolean {
  const o = port.obj ? ix.ctx.doc()?.objects[port.obj] : undefined;
  const end = port.end as { obj: string; port?: string };
  if (!o || o.type !== "block" || o.locked || o.rot || !end.port) return false;
  ix.g = { kind: "portmove", pageId, id: o.id, port: end.port, v: null, side: null };
  ix.select([o.id]);
  return true;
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
  // Côté le plus proche du pointeur : glisser le port au-delà d'un coin le fait passer sur un autre côté.
  const dist: [typeof pt.side, number][] = [["left", Math.abs(u)], ["right", Math.abs(o.w - u)], ["top", Math.abs(w)], ["bottom", Math.abs(o.h - w)]];
  const side = dist.sort((a, b) => a[1] - b[1])[0]![0], vertical = side === "left" || side === "right";
  let v = vertical ? w : u;
  if (!free) v = Math.round(v / 2.5) * 2.5;
  const target = side === pt.side ? alignTargets(doc, o.id).get(pt.id) : undefined;
  if (target !== undefined && Math.abs((vertical ? w : u) - target) < 2) v = target;
  const [lo, hi] = portRange(o, side);
  v = Math.round(Math.max(lo, Math.min(hi, v)) * 100) / 100;
  if (v === g.v && side === (g.side ?? pt.side)) return;
  g.v = v;
  g.side = side;
  const tmp = { ...o, props: { ...o.props, ports: blockProps(o).ports.map(p => (p.id === pt.id ? { ...p, side, t: sideFraction(o, side, v) } : p)) } };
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
  if (p.gy.length && !(locked && dy === 0)) { g.dy = p.dy; g.gy = p.gy; }
  if (p.gx.length && !(locked && dx === 0)) { g.dx = p.dx; g.gx = p.gx; }
}
