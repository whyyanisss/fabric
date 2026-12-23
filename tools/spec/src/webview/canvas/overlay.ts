import { textScale } from "../../core/text/styles.ts";
import { blockProps } from "../../core/blocks/blocks.ts";
import { groupHandles } from "./groupScale.ts";
import { rangeBox, timingProps } from "../../core/timing/timing.ts";
import { bitBoxes, bitfieldProps, cellEdges, edgeSpots, edges } from "../../core/bitfield/bitfield.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { boundsOf } from "../../core/model/objectOps.ts";
import { rectFrom, union, type Handle } from "../../core/geometry/geometry.ts";
import { lineEnds, shapeProps, type Point } from "../../core/shapes/shapes.ts";
import { toPage } from "../../core/scene/scene.ts";
import { presetById } from "./shapeTools.ts";
import { resolveEnd } from "../../core/connectors/connectors.ts";
import { STATE_D, circleOf } from "../../core/fsm/fsm.ts";
import { layoutTable, tableProps } from "../../core/tables/tables.ts";
import { portMoveOverlay } from "./portGestures.ts";
import { connectorOverlaySvg, portTipsSvg, previewPoints, wirePreviewSvg, contactPoints } from "./wires.ts";

import type { Interaction } from "./interact.ts";
import { blockFromGesture, pageWidth } from "./creation.ts";
import { shapeFromGesture, handlesFor, cursorFor, tableFromTool, fmt } from "./interact.ts";
import { HANDLE_PX, ROT_OFFSET_PX, SVG_NS, type Gesture } from "./gesture.ts";

/** Calque d'interface : cadres de sélection, poignées, aperçus de création et de déplacement (SVG au-dessus des pages). */

/** Dessine sélection, poignées, guides, lasso et aperçu de création dans le calque de la page concernée. */
export function drawOverlay(ix: Interaction): void {
  const W = ix.ctx.workspace, doc = ix.ctx.doc();
  const g = ix.g;
  if (g?.kind === "move" && ix.moving?.layer.isConnected && !g.target) {
    drawMoving(ix, g);
    return;
  }
  ix.moving = null;
  document.querySelectorAll("svg.overlay").forEach(o => { if (o.childNodes.length) o.replaceChildren(); });
  if (!doc) return;
  const k = W.scale, px = (v: number) => v / k;
  const pageId = g && g.kind !== "pending" ? g.pageId : ix.pageId ?? ix.hover?.pageId ?? null;
  if (!pageId) return;
  const ov = W.overlayOf(pageId);
  if (!ov) return;
  let s = "";
  const sw = px(1);

  if (g?.kind === "marquee") {
    const r = rectFrom(g.x0, g.y0, g.x1, g.y1);
    s += `<rect class="marquee" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" stroke-width="${sw}"/>`;
  }
  if (g?.kind === "create") s += createPreview(ix, g, px);
  if (g?.kind === "wire") {
    if (g.moved && g.to) s += wirePreviewSvg(previewPoints(doc, g.pageId, g.from.end, g.to.end), g.to, px, "angle" in g.from.end || "angle" in g.to.end);
    if (g.from.kind !== "free") s += `<circle class="attach" cx="${g.from.x}" cy="${g.from.y}" r="${px(6)}" stroke-width="${px(1.5)}"/>`;
  }
  if (g?.kind === "rewire" && g.to) s += wirePreviewSvg([], g.to, px);
  // Noms des ports du bloc survolé (et de la cible d'un fil en cours).
  // Anneau d'un état survolé : une transition partira d'ici.
  const ringOf = !g && ix.hover?.ring && ix.hover.pageId === pageId ? doc.objects[ix.hover.ring] : undefined;
  // Points d'accroche de l'objet survolé (outil Sélection) : glisser depuis l'un d'eux tire une flèche.
  const linkOf = !g && ix.tool === "select" && ix.hover?.obj && ix.hover.pageId === pageId ? doc.objects[ix.hover.obj] : undefined;
  if (linkOf && !linkOf.locked) for (const cp of contactPoints(linkOf, ix.ctx.fonts())) {
    const p = resolveEnd(id => doc.objects[id], { obj: linkOf.id, anchor: cp });
    if (!p) continue;
    s += `<circle class="link-dot" data-handle="link:${cp.side}:${cp.t}" data-obj="${linkOf.id}" cx="${p.x}" cy="${p.y}" r="${px(4.5)}" stroke-width="${px(1.5)}"><title>Glisser pour tirer une flèche</title></circle>`;
  }
  // Fil en cours : points de contact de l'objet visé (l'extrémité s'y accroche).
  const aim = (g?.kind === "wire" || g?.kind === "rewire") && g.to?.kind === "anchor" && g.to.obj ? doc.objects[g.to.obj] : undefined;
  if (aim) for (const cp of contactPoints(aim, ix.ctx.fonts())) {
    const p = resolveEnd(id => doc.objects[id], { obj: aim.id, anchor: cp });
    if (p) s += `<path class="contact" d="M${p.x - px(3)} ${p.y - px(3)}L${p.x + px(3)} ${p.y + px(3)}M${p.x - px(3)} ${p.y + px(3)}L${p.x + px(3)} ${p.y - px(3)}" stroke-width="${px(1.5)}"/>`;
  }
  if (ringOf) { const c = circleOf(ringOf); s += `<circle class="state-ring" cx="${c.cx}" cy="${c.cy}" r="${c.r}" stroke-width="${px(5)}"><title>Glisser pour créer une transition (relâcher sur l'état lui-même : boucle)</title></circle>`; }
  const tipBlock = g?.kind === "wire" || g?.kind === "rewire" ? (g.to?.obj ?? null) : !g && ix.hover?.pageId === pageId ? ix.hover.block : null;
  const tipOf = tipBlock ? doc.objects[tipBlock] : undefined;
  if (tipOf?.type === "block") s += portTipsSvg(tipOf, id => doc.objects[id], px, (g?.kind === "wire" || g?.kind === "rewire") && g.to && "port" in g.to.end ? g.to.end.port : ix.hover?.port ?? null);

  let objs = ix.selectedObjects();
  if (objs.length && ix.pageId === pageId) {
    // Pendant un geste sur un objet, on dessine son état d'aperçu.
    if (g?.kind === "resize") objs = objs.map(o => (o.id === g.id ? { ...o, ...g.box } : o));
    if (g?.kind === "rotate") objs = objs.map(o => (o.id === g.id ? { ...o, rot: g.rot } : o));
    if (g?.kind === "endpoint") objs = objs.map(o => (o.id === g.id ? g.obj : o));
    if (g?.kind === "gscale") objs = objs.map(o => g.next.get(o.id) ?? o);
    const locked = objs.some(o => o.locked);
    if (objs.length === 1) s += singleOverlay(ix, objs[0]!, px, sw, locked, g);
    else {
      const boxes = objs.map(boundsOf);
      const u = union(boxes)!;
      for (const b of boxes) s += `<rect class="sel-item" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" stroke-width="${sw}"/>`;
      s += `<rect class="sel-box" x="${u.x}" y="${u.y}" width="${u.w}" height="${u.h}" stroke-width="${sw}"/>`;
      if (locked) s += `<text class="sel-lock" x="${u.x + u.w + px(4)}" y="${u.y + px(12)}" font-size="${px(12)}">🔒</text>`;
      if (g?.kind !== "move" && ix.ctx.editable() && objs.some(o => !o.locked)) s += groupHandles(u, px, sw);
    }
  }
  if (g?.kind === "move") {
    if (g.target) W.overlayOf(g.target)?.insertAdjacentHTML("beforeend", `<rect class="drop-page" x="0" y="0" width="100%" height="100%" stroke-width="${px(3)}"/>`);
    // Premier dessin du déplacement : la sélection (à sa position de départ) dans un calque translatable.
    if (!g.target) {
      const layer = document.createElementNS(SVG_NS, "g") as SVGGElement;
      const extra = document.createElementNS(SVG_NS, "g") as SVGGElement;
      ov.append(layer, extra);
      ix.moving = { layer, extra };
      drawMoving(ix, g, true);
      return;
    }
  }
  if (g?.kind === "portmove") s += portMoveOverlay(ix, g, px);
  ov.insertAdjacentHTML("beforeend", s);
}

/** Contour, poignées et étiquette de cote d'un objet seul (dans son repère tourné). */
export function singleOverlay(ix: Interaction, o: SpecObject, px: (v: number) => number, sw: number, locked: boolean, g: Gesture | null): string {
  if (o.type === "connector") return connectorOverlaySvg(o, px, !locked && g?.kind !== "move" && g?.kind !== "rewire" && g?.kind !== "segment" && g?.kind !== "bend");
  const it = { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot };
  const P = (u: number, v: number) => toPage(it, u, v);
  const linear = o.type === "shape" && shapeProps(o).shape === "line";
  let s = "";
  if (linear) {
    const [a, b] = lineEnds(o).map(q => P(q.x, q.y));
    s += `<line class="sel-line" x1="${a!.x}" y1="${a!.y}" x2="${b!.x}" y2="${b!.y}" stroke-width="${px(1)}"/>`;
  } else {
    const pts = [P(0, 0), P(o.w, 0), P(o.w, o.h), P(0, o.h)];
    s += `<polygon class="sel-box" points="${pts.map(p => `${p.x},${p.y}`).join(" ")}" stroke-width="${sw}"/>`;
  }
  if (locked) {
    const b = boundsOf(o);
    return s + `<text class="sel-lock" x="${b.x + b.w + px(4)}" y="${b.y + px(12)}" font-size="${px(12)}">🔒</text>`;
  }
  if (g?.kind === "move" || g?.kind === "portmove") return s; // les poignées cacheraient le port
  const hs = px(HANDLE_PX);
  for (const h of handlesFor(o)) {
    if (h === "rot") {
      const top = P(o.w / 2, 0), r = P(o.w / 2, -px(ROT_OFFSET_PX));
      s += `<line class="rot-stem" x1="${top.x}" y1="${top.y}" x2="${r.x}" y2="${r.y}" stroke-width="${sw}"/>`
        + `<circle class="handle rot" data-handle="rot" cx="${r.x}" cy="${r.y}" r="${hs * 0.6}" stroke-width="${sw}"><title>Rotation (Maj : pas de 15°)</title></circle>`;
      continue;
    }
    let q: Point;
    if (h === "p1" || h === "p2") { const [a, b] = lineEnds(o); q = P((h === "p1" ? a : b)!.x, (h === "p1" ? a : b)!.y); }
    else q = P(h.includes("w") ? 0 : h.includes("e") ? o.w : o.w / 2, h.includes("n") ? 0 : h.includes("s") ? o.h : o.h / 2);
    const shape = h === "p1" || h === "p2" ? `<circle class="handle end" data-handle="${h}" cx="${q.x}" cy="${q.y}" r="${hs * 0.6}" stroke-width="${sw}"/>`
      : `<rect class="handle h-${cursorFor(h as Handle, o.rot)}" data-handle="${h}" x="${q.x - hs / 2}" y="${q.y - hs / 2}" width="${hs}" height="${hs}" stroke-width="${sw}" transform="rotate(${o.rot} ${q.x} ${q.y})"/>`;
    s += shape;
  }
  if (o.type === "table") s += tableOverlay(ix, o, px, g);
  if (o.type === "timing") s += timingOverlay(ix, o, px);
  if (o.type === "bitfield") s += bitfieldOverlay(ix, o, px, g);
  if (o.type === "block" && !blockProps(o).symbol && !o.rot && !o.locked && ix.ctx.editable() && !g && ix.ids.length === 1) {
    // « + » au bout de chaque côté (loin des fils et des noms de ports, qui sont plutôt au milieu), à l'extérieur.
    const r = px(6), d = px(16), e = Math.min(o.h, o.w) * 0.12 + px(4);
    const plus = (side: string, x: number, y: number) => `<g><circle class="add-line" data-handle="addport:${side}" cx="${x}" cy="${y}" r="${r}" stroke-width="${px(1)}"><title>Ajouter un port ${side === "left" ? "à gauche (entrée)" : side === "right" ? "à droite (sortie)" : side === "top" ? "en haut" : "en bas"}</title></circle><text class="add-line-t" x="${x}" y="${y + px(4)}" font-size="${px(12)}" text-anchor="middle">+</text></g>`;
    s += plus("left", o.x - d, o.y + o.h - e) + plus("right", o.x + o.w + d, o.y + o.h - e) + plus("top", o.x + o.w - e, o.y - d) + plus("bottom", o.x + o.w - e, o.y + o.h + d);
  }
  if (g?.kind === "resize" || g?.kind === "rotate" || g?.kind === "endpoint") {
    const b = boundsOf(o);
    const label = g.kind === "rotate" ? `${String(o.rot).replace(".", ",")}°`
      : g.kind === "endpoint" ? `${fmt(Math.hypot(o.w, o.h))} mm · ${fmt(Math.atan2(o.h, o.w) * 180 / Math.PI)}°`
      : `${fmt(o.w)} × ${fmt(o.h)} mm`;
    const lw = px(label.length * 6.2 + 12), lh = px(18);
    s += `<g class="sel-dim"><rect x="${b.x + b.w / 2 - lw / 2}" y="${b.y + b.h + px(8)}" width="${lw}" height="${lh}" rx="${px(3)}"/>`
      + `<text x="${b.x + b.w / 2}" y="${b.y + b.h + px(8) + lh * 0.68}" font-size="${px(11)}" text-anchor="middle">${label}</text></g>`;
  }
  return s;
}

/** Champs de bits sélectionnés : bits choisis, poignées des frontières entre champs, « + » (un bit de plus). */
export function bitfieldOverlay(ix: Interaction, o: SpecObject, px: (v: number) => number, g: Gesture | null): string {
  const fonts = ix.ctx.fonts();
  if (!fonts) return "";
  const p = bitfieldProps(o);
  let s = "";
  if (ix.bsel?.id === o.id) for (const b of bitBoxes(p, fonts, ix.bsel.a, ix.bsel.b)) s += `<rect class="cell-sel" x="${o.x + b.x}" y="${o.y + b.y}" width="${b.w}" height="${b.h}" stroke-width="${px(2)}"/>`;
  if (o.locked || g?.kind === "move" || !ix.ctx.editable()) return s;
  const gw = px(7);
  for (const k of edges(p)) for (const e of edgeSpots(p, fonts, k)) {
    s += `<rect class="col-grip" data-handle="bfe:${k}" x="${o.x + e.x - gw / 2}" y="${o.y + e.y}" width="${gw}" height="${e.h}"><title>Glisser : déplacer la frontière</title></rect>`;
  }
  if (g?.kind === "bfedge" && g.id === o.id) for (const e of edgeSpots(p, fonts, g.n)) {
    s += `<line class="create" x1="${o.x + e.x}" y1="${o.y + e.y - px(4)}" x2="${o.x + e.x}" y2="${o.y + e.y + e.h + px(4)}" stroke-width="${px(2)}"/>`;
    const label = `${g.n} | ${g.n - 1}`, lw = px(label.length * 6.2 + 12), lh = px(18);
    s += `<g class="sel-dim"><rect x="${o.x + e.x - lw / 2}" y="${o.y + e.y - lh - px(6)}" width="${lw}" height="${lh}" rx="${px(3)}"/><text x="${o.x + e.x}" y="${o.y + e.y - px(6) - lh * 0.32}" font-size="${px(11)}" text-anchor="middle">${label}</text></g>`;
  }
  const ce = cellEdges(p), r = px(7), x = o.x - px(14), cy = o.y + ce.top + Math.min(ce.bottom - ce.top, 7 * (p.zoom ?? 1)) / 2;
  s += `<g><circle class="add-line" data-handle="bfadd" cx="${x}" cy="${cy}" r="${r}" stroke-width="${px(1)}"><title>Ajouter un bit (poids fort)</title></circle>`
    + `<text class="add-line-t" x="${x}" y="${cy + px(4.5)}" font-size="${px(13)}" text-anchor="middle">+</text></g>`;
  return s;
}

/** Chronogramme sélectionné : cycles choisis, boutons « + » signal et cycle. */
export function timingOverlay(ix: Interaction, o: SpecObject, px: (v: number) => number): string {
  const fonts = ix.ctx.fonts();
  if (!fonts) return "";
  const p = timingProps(o);
  let s = "";
  if (ix.tcell?.id === o.id) {
    const b = rangeBox(p, fonts, ix.tcell);
    s += `<rect class="cell-sel" x="${o.x + b.x * textScale(o)}" y="${o.y + b.y * textScale(o)}" width="${b.w * textScale(o)}" height="${b.h * textScale(o)}" stroke-width="${px(2)}"/>`;
  }
  if (o.locked || !ix.ctx.editable()) return s;
  const r = px(7);
  const plus = (id: string, x: number, y: number, title: string) =>
    `<g><circle class="add-line" data-handle="${id}" cx="${x}" cy="${y}" r="${r}" stroke-width="${px(1)}"><title>${title}</title></circle>`
    + `<text class="add-line-t" x="${x}" y="${y + px(4.5)}" font-size="${px(13)}" text-anchor="middle">+</text></g>`;
  s += plus("taddcyc", o.x + o.w + px(14), o.y + o.h / 2, "Ajouter un cycle");
  s += plus("taddsig", o.x + o.w / 2, o.y + o.h + px(14), "Ajouter un signal");
  return s;
}

/** Tableau sélectionné : cellules choisies, poignées des bordures de colonnes, boutons « + » ligne et colonne. */
export function tableOverlay(ix: Interaction, o: SpecObject, px: (v: number) => number, g: Gesture | null): string {
  const fonts = ix.ctx.fonts();
  if (!fonts) return "";
  const p = g?.kind === "colw" && g.id === o.id ? { ...tableProps(o), cols: g.cols } : tableProps(o);
  const l = layoutTable({ ...o, props: p as unknown as Record<string, unknown> }, fonts);
  let s = "";
  const c = ix.cell?.id === o.id ? ix.cell : null;
  if (c) {
    const boxes = l.cells.filter(b => b.r >= Math.min(c.r1, c.r2) && b.r <= Math.max(c.r1, c.r2) && b.c >= Math.min(c.c1, c.c2) && b.c <= Math.max(c.c1, c.c2));
    if (boxes.length) {
      const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y));
      const x1 = Math.max(...boxes.map(b => b.x + b.w)), y1 = Math.max(...boxes.map(b => b.y + b.h));
      s += `<rect class="cell-sel" x="${o.x + x0}" y="${o.y + y0}" width="${x1 - x0}" height="${y1 - y0}" stroke-width="${px(2)}"/>`;
    }
  }
  if (o.locked || g?.kind === "move" || !ix.ctx.editable()) return s;
  const gw = px(7);
  for (let i = 1; i < l.xs.length; i++) {
    s += `<rect class="col-grip" data-handle="col:${i}" x="${o.x + l.xs[i]! - gw / 2}" y="${o.y}" width="${gw}" height="${l.height}"><title>Glisser : largeur (Maj : la voisine compense). Double-clic : à la mesure du contenu</title></rect>`;
  }
  const r = px(7);
  const plus = (id: string, x: number, y: number, title: string) =>
    `<g><circle class="add-line" data-handle="${id}" cx="${x}" cy="${y}" r="${r}" stroke-width="${px(1)}"><title>${title}</title></circle>`
    + `<text class="add-line-t" x="${x}" y="${y + px(4.5)}" font-size="${px(13)}" text-anchor="middle">+</text></g>`;
  s += plus("addcol", o.x + l.width + px(14), o.y + l.height / 2, "Ajouter une colonne");
  s += plus("addrow", o.x + l.width / 2, o.y + l.height + px(14), "Ajouter une ligne");
  if (g?.kind === "colw") {
    const w = g.cols[g.i - 1]!, x = o.x + l.xs[g.i - 1]! + w / 2;
    const label = `${fmt(w)} mm`, lw = px(label.length * 6.2 + 12), lh = px(18);
    s += `<g class="sel-dim"><rect x="${x - lw / 2}" y="${o.y - lh - px(6)}" width="${lw}" height="${lh}" rx="${px(3)}"/><text x="${x}" y="${o.y - px(6) - lh * 0.32}" font-size="${px(11)}" text-anchor="middle">${label}</text></g>`;
  }
  return s;
}

/** Aperçu pendant la création (rectangle, trait, largeur de texte). */
export function createPreview(ix: Interaction, g: Extract<Gesture, { kind: "create" }>, px: (v: number) => number): string {
  const sw = px(1);
  if (g.tool === "text") {
    const w = g.moved ? Math.abs(g.x1 - g.x0) : 0;
    return `<line class="create" x1="${Math.min(g.x0, g.x1)}" y1="${g.y0}" x2="${Math.min(g.x0, g.x1) + w}" y2="${g.y0}" stroke-width="${px(2)}"/>`
      + `<line class="create" x1="${g.x0}" y1="${g.y0 - px(6)}" x2="${g.x0}" y2="${g.y0 + px(14)}" stroke-width="${sw}"/>`;
  }
  if (g.tool.startsWith("caption:") || g.tool.startsWith("toc:")) {
    const w = g.moved ? Math.abs(g.x1 - g.x0) : pageWidth(ix, g.pageId, g.x0), h = g.tool.startsWith("toc:") ? 24 : 6;
    return `<rect class="create-box" x="${Math.min(g.x0, g.moved ? g.x1 : g.x0)}" y="${g.y0}" width="${w}" height="${h}" stroke-width="${sw}"/>`;
  }
  if (g.tool === "plot") return `<rect class="create-box" x="${g.x0}" y="${g.y0}" width="90" height="60" stroke-width="${sw}"/>`;
  if (g.tool === "code" || g.tool === "math") {
    const w = g.tool === "code" ? (g.moved ? Math.abs(g.x1 - g.x0) : pageWidth(ix, g.pageId, g.x0)) : 40, h = g.tool === "code" ? 40 : 10;
    return `<rect class="create-box" x="${Math.min(g.x0, g.moved ? g.x1 : g.x0)}" y="${g.y0}" width="${w}" height="${h}" stroke-width="${sw}"/>`;
  }
  if (g.tool.startsWith("comp:")) {
    const def = ix.ctx.component(g.tool.slice(5));
    const w = def?.composite?.w ?? def?.block?.w ?? 20, h = def?.composite?.h ?? 20;
    return `<rect class="create-box" x="${g.x0}" y="${g.y0}" width="${w}" height="${h}" stroke-width="${sw}"/>`;
  }
  if (g.tool.startsWith("table:")) {
    const p = tableFromTool(g.tool, pageWidth(ix, g.pageId, g.x0));
    const w = p.cols.reduce((a, b) => a + b, 0), h = p.cells.length * 6.8;
    return `<rect class="create-box" x="${g.x0}" y="${g.y0}" width="${w}" height="${h}" stroke-width="${sw}"/>`;
  }
  if (g.tool === "state") return `<circle class="create-box" cx="${g.x0}" cy="${g.y0}" r="${STATE_D / 2}" stroke-width="${sw}"/>`;
  if (g.tool.startsWith("block:")) {
    const b = blockFromGesture(ix, g);
    return b ? `<rect class="create-box" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" stroke-width="${sw}"/>` : "";
  }
  if (!g.moved) return "";
  const preset = presetById(g.tool.slice(6));
  if (preset?.kind === "line" || preset?.kind === "separator") {
    const y1 = preset.kind === "separator" ? g.y0 : g.y1;
    return `<line class="create" x1="${g.x0}" y1="${g.y0}" x2="${g.x1}" y2="${y1}" stroke-width="${px(1.5)}"/>`;
  }
  const b = shapeFromGesture(preset!, g);
  return `<rect class="create-box" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" stroke-width="${sw}"/>`;
}

/** Mise à jour légère pendant un déplacement : translation du calque, guides et étiquette de position. */
export function drawMoving(ix: Interaction, g: Extract<Gesture, { kind: "move" }>, build = false): void {
  const m = ix.moving!, k = ix.ctx.workspace.scale, px = (v: number) => v / k, sw = px(1);
  if (build) {
    const doc = ix.ctx.doc()!;
    const boxes = g.ids.map(id => boundsOf(doc.objects[id]!)), u = union(boxes)!;
    let s = "";
    // Au-delà de 200 objets, seule la boîte englobante est dessinée (le contour de chacun n'apporte rien).
    if (boxes.length > 1 && boxes.length <= 200) for (const b of boxes) s += `<rect class="sel-item" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" stroke-width="${sw}"/>`;
    s += `<rect class="sel-box" x="${u.x}" y="${u.y}" width="${u.w}" height="${u.h}" stroke-width="${sw}"/>`;
    m.layer.innerHTML = s;
  }
  m.layer.setAttribute("transform", `translate(${g.dx} ${g.dy})`);
  const x = g.start.x + g.dx, y = g.start.y + g.dy, w = g.start.w, h = g.start.h;
  let s = "";
  for (const gd of g.gx) {
    const local = gd.kind === "edge" || gd.kind === "center";
    s += `<line class="guide" x1="${gd.at}" y1="${local ? Math.min(gd.from, y) - px(8) : 0}" x2="${gd.at}" y2="${local ? Math.max(gd.to, y + h) + px(8) : 1e4}" stroke-width="${sw}"/>`;
  }
  for (const gd of g.gy) {
    const local = gd.kind === "edge" || gd.kind === "center";
    s += `<line class="guide" y1="${gd.at}" x1="${local ? Math.min(gd.from, x) - px(8) : 0}" y2="${gd.at}" x2="${local ? Math.max(gd.to, x + w) + px(8) : 1e4}" stroke-width="${sw}"/>`;
  }
  // Écarts égaux : une cote par écart, avec ses deux butées.
  for (const p of g.gaps ?? []) {
    const t = px(4), seg = (a: number, b: number, c: number, d: number) => (p.axis === "x" ? `M${a} ${b}L${c} ${d}` : `M${b} ${a}L${d} ${c}`);
    s += `<path class="gap" d="${seg(p.from, p.at, p.to, p.at)}${seg(p.from, p.at - t, p.from, p.at + t)}${seg(p.to, p.at - t, p.to, p.at + t)}" stroke-width="${sw}"/>`;
  }
  const label = `x ${fmt(x)} · y ${fmt(y)} mm`, lw = px(label.length * 6.2 + 12), lh = px(18);
  s += `<g class="sel-dim"><rect x="${x + w / 2 - lw / 2}" y="${y + h + px(6)}" width="${lw}" height="${lh}" rx="${px(3)}"/>`
    + `<text x="${x + w / 2}" y="${y + h + px(6) + lh * 0.68}" font-size="${px(11)}" text-anchor="middle">${label}</text></g>`;
  m.extra.innerHTML = s;
}
