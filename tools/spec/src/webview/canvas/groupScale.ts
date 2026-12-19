import { boundsOf } from "../../core/model/objectOps.ts";
import { scaledObject } from "../../core/model/scaleOps.ts";
import { union, type Box } from "../../core/geometry/geometry.ts";
import { layoutCode } from "../../core/code/code.ts";
import { layoutTable } from "../../core/tables/tables.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { connectorsOf } from "../../core/connectors/connectors.ts";
import { HANDLE_PX, type Gesture } from "./gesture.ts";
import type { Interaction } from "./interact.ts";

/** Agrandir ou réduire toute une sélection par un coin du cadre commun (le coin opposé reste en place). */

type Scale = Extract<Gesture, { kind: "gscale" }>;
const CORNERS = ["nw", "ne", "se", "sw"] as const;

/** Poignées des quatre coins du cadre d'une sélection multiple. */
export function groupHandles(u: Box, px: (v: number) => number, sw: number): string {
  const s = px(HANDLE_PX);
  return CORNERS.map(c => {
    const x = c.includes("w") ? u.x : u.x + u.w, y = c.includes("n") ? u.y : u.y + u.h;
    const cursor = c === "nw" || c === "se" ? "nwse" : "nesw";
    return `<rect class="handle h-${cursor}" data-handle="grp:${c}" x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" stroke-width="${sw}"><title>Agrandir la sélection (Alt : sans grille)</title></rect>`;
  }).join("");
}

export function groupDown(ix: Interaction, handle: string): boolean {
  const objs = ix.selectedObjects().filter(o => !o.locked), u = union(objs.map(boundsOf));
  if (!u || objs.length < 2 || !ix.ctx.editable()) return false;
  const c = handle.slice(4);
  const corner = { x: c.includes("w") ? u.x : u.x + u.w, y: c.includes("n") ? u.y : u.y + u.h };
  const anchor = { x: 2 * u.x + u.w - corner.x, y: 2 * u.y + u.h - corner.y };
  ix.wires = connectorsOf(ix.ctx.doc()!, objs.map(o => o.id)).filter(w => !objs.some(o => o.id === w.id));
  ix.g = { kind: "gscale", pageId: objs[0]!.page, anchor, corner, k: 1, next: new Map(objs.map(o => [o.id, o])) };
  return true;
}

export function groupMove(ix: Interaction, g: Scale, e: PointerEvent): void {
  const doc = ix.ctx.doc()!, fonts = ix.ctx.fonts()!, pt = ix.ctx.workspace.toPage(g.pageId, e.clientX, e.clientY);
  const dx = g.corner.x - g.anchor.x, dy = g.corner.y - g.anchor.y;
  // Facteur unique : projection du pointeur sur la diagonale du cadre.
  let k = ((pt.x - g.anchor.x) * dx + (pt.y - g.anchor.y) * dy) / (dx * dx + dy * dy || 1);
  // La largeur du cadre tombe sur la grille (Alt : libre).
  const step = e.altKey ? 0 : ix.gridOf(g.pageId)?.step ?? 1;
  if (step && dx) k = Math.round(Math.abs(dx) * k / step) * step / Math.abs(dx);
  g.k = Math.max(0.2, Math.min(10, k));
  for (const id of g.next.keys()) {
    const o: SpecObject = scaledObject(doc.objects[id]!, g.anchor, g.k);
    if (o.type === "text") o.h = ix.ctx.objects.get(o, fonts)?.h ?? o.h;
    if (o.type === "code") o.h = layoutCode(o, fonts).height;
    if (o.type === "table") { const l = layoutTable(o, fonts); o.w = l.width; o.h = l.height; }
    g.next.set(id, o);
    if (o.type !== "connector") ix.ctx.workspace.preview(o);
  }
  ix.previewWires(g.next);
  ix.draw();
}

export function groupUp(ix: Interaction, g: Scale): void {
  if (Math.abs(g.k - 1) > 1e-6) ix.ctx.edit(d => { for (const [id, o] of g.next) if (d.objects[id]) d.objects[id] = o; });
  ix.draw();
}
