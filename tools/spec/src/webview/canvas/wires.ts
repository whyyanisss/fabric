import { textScale } from "../../core/text/styles.ts";
import type { Id, SpecDocument, SpecObject } from "../../core/model/types.ts";
import { blockProps, portPlaces, type Side } from "../../core/blocks/blocks.ts";
import {
  connectorProps, createConnector, isFree, relayoutConnector, resolveEnd, type End, labelPoint, polyRound, polySmooth } from "../../core/connectors/connectors.ts";
import { shapeProps } from "../../core/shapes/shapes.ts";
import { angleTo, circleOf } from "../../core/fsm/fsm.ts";
import { layoutTable } from "../../core/tables/tables.ts";
import { ROW_H, timingProps } from "../../core/timing/timing.ts";
import { bitfieldProps, cellEdges, layoutBitfield, bitWidth } from "../../core/bitfield/bitfield.ts";
import type { FontSet } from "../../core/text/fonts.ts";

/** Point de contact d'un objet (comme draw.io) : un côté et une position le long de ce côté (0 → 1). */
export interface ContactPoint { side: Side; t: number }

/**
 * Points de contact du contour d'un objet : un quart, la moitié et trois quarts de chaque côté ; les milieux seuls
 * pour les ellipses, losanges et blocs (ces derniers ont leurs ports) ; en face de chaque ligne (côtés gauche et
 * droit) et de chaque colonne (haut et bas) pour un tableau ; en face de chaque signal pour un chronogramme.
 */
export function contactPoints(o: SpecObject, fonts: FontSet | null): ContactPoint[] {
  const sides: Side[] = ["top", "right", "bottom", "left"];
  if (centeredOnly(o) || o.type === "block") return sides.map(side => ({ side, t: 0.5 }));
  const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
  if (o.type === "table" && fonts && o.h > 0 && o.w > 0) {
    const l = layoutTable(o, fonts), out: ContactPoint[] = [];
    for (let r = 0; r + 1 < l.ys.length; r++) {
      const c = (l.ys[r]! + l.ys[r + 1]!) / 2;
      if (c > o.h) break; // tableau scindé : lignes de sa première partie
      out.push({ side: "left", t: r4(c / o.h) }, { side: "right", t: r4(c / o.h) });
    }
    for (let k = 0; k + 1 < l.xs.length; k++) { const c = (l.xs[k]! + l.xs[k + 1]!) / 2 / o.w; out.push({ side: "top", t: r4(c) }, { side: "bottom", t: r4(c) }); }
    return out;
  }
  if (o.type === "bitfield" && fonts && o.w > 0 && o.h > 0) {
    // Une accroche en haut et en bas de chaque case (première et dernière rangée), et au milieu des côtés.
    const p = bitfieldProps(o), l = layoutBitfield(p, fonts), bw = bitWidth(p), e = cellEdges(p), out: ContactPoint[] = [];
    const at = (lane: (typeof l.lanes)[number], side: Side) => { for (const c of lane.pieces) out.push({ side, t: r4((l.busW + (lane.msb - c.msb) * bw + (c.msb - c.lsb + 1) * bw / 2) / o.w) }); };
    at(l.lanes[0]!, "top"); at(l.lanes[l.lanes.length - 1]!, "bottom");
    const mid = r4((e.top + l.cellH / 2) / o.h);
    return [...out, { side: "left", t: mid }, { side: "right", t: mid }];
  }
  if (o.type === "timing" && o.h > 0) {
    const p = timingProps(o), top0 = p.numbers ? 4 : 0, out: ContactPoint[] = [];
    p.signals.forEach((s, r) => { if (!s.name && !s.wave) return; const t = r4(((top0 + r * ROW_H + ROW_H / 2) * textScale(o)) / o.h); out.push({ side: "left", t }, { side: "right", t }); });
    return [...out, { side: "top", t: 0.5 }, { side: "bottom", t: 0.5 }];
  }
  return sides.flatMap(side => [0.25, 0.5, 0.75].map(t => ({ side, t })));
}

/**
 * Interaction propre aux connexions : où s'accroche un fil sous le pointeur (port, ancre sur un bord, point libre),
 * aperçu du tracé pendant le geste, poignées d'une connexion sélectionnée, noms des ports au survol.
 */

export interface Attach {
  end: End;
  /** Position (page, mm). */
  x: number;
  y: number;
  kind: "port" | "anchor" | "state" | "free";
  /** Objet visé et nom du port (affichage). */
  obj?: Id;
  label?: string;
  /** Sens du port visé (pour orienter le fil d'une sortie vers une entrée). */
  dir?: "in" | "out" | "inout";
}

type Lookup = (id: Id) => SpecObject | undefined;

/** Point page → repère local d'un objet (rotation inverse autour du centre). */
function toLocal(o: SpecObject, x: number, y: number): { u: number; v: number } {
  if (!o.rot) return { u: x - o.x, v: y - o.y };
  const a = (-o.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const dx = x - (o.x + o.w / 2), dy = y - (o.y + o.h / 2);
  return { u: o.w / 2 + dx * c - dy * s, v: o.h / 2 + dx * s + dy * c };
}

/** Objet auquel un fil peut s'accrocher par un bord (pas les traits ni les connexions). */
/** Objets qui acceptent une flèche sur leur bord : tous, sauf les fils, les traits et les états (cercle à part). */
function anchorable(o: SpecObject): boolean {
  if (o.hidden || o.type === "connector" || o.type === "state") return false;
  if (o.type === "shape") { const k = shapeProps(o).shape; return k !== "line" && k !== "separator"; }
  return true;
}

/** Formes dont seuls les milieux des côtés sont sur le contour. */
function centeredOnly(o: SpecObject): boolean {
  if (o.type === "shape") { const k = shapeProps(o).shape; return k === "ellipse" || k === "diamond"; }
  return o.type === "block" && blockProps(o).form === "const";
}

/**
 * Accroche sous le point (x, y) d'une page : un PORT proche (tolérance `tolPort`), sinon le BORD de l'objet survolé
 * (côté le plus proche, position arrondie au pas de la grille), sinon un point libre (aimanté par `snap`).
 */
export function attachAt(doc: SpecDocument, pageId: Id, x: number, y: number, tolPort: number, opts: { snap?: (p: { x: number; y: number }) => { x: number; y: number }; exclude?: Id; get?: Lookup; portsOnly?: boolean; fine?: boolean; fonts?: FontSet | null; contactTol?: number } = {}): Attach | null {
  const page = doc.pages.find(p => p.id === pageId);
  if (!page) return null;
  const get: Lookup = opts.get ?? (id => doc.objects[id]);
  let best: Attach | null = null, bestD = tolPort;
  for (let i = page.order.length - 1; i >= 0; i--) {
    const o = get(page.order[i]!);
    if (!o || o.hidden || o.type !== "block" || o.id === opts.exclude) continue;
    for (const pl of portPlaces(o)) {
      const e = resolveEnd(get, { obj: o.id, port: pl.port.id })!;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d <= bestD) { bestD = d; best = { end: { obj: o.id, port: pl.port.id }, x: e.x, y: e.y, kind: "port", obj: o.id, label: pl.port.name, dir: pl.port.dir }; }
    }
  }
  if (best || opts.portsOnly) return best;
  // État de machine à états : on s'accroche à son cercle (angle automatique, face à l'autre extrémité).
  for (let i = page.order.length - 1; i >= 0; i--) {
    const o = get(page.order[i]!);
    if (!o || o.hidden || o.type !== "state" || o.id === opts.exclude) continue;
    const c = circleOf(o), d = Math.hypot(x - c.cx, y - c.cy);
    if (d > c.r + tolPort) continue;
    const k = d ? c.r / d : 0;
    return { end: { obj: o.id, angle: null }, x: c.cx + (x - c.cx) * k, y: c.cy + (y - c.cy) * k, kind: "state", obj: o.id, label: String(o.props.name ?? "") };
  }
  for (let i = page.order.length - 1; i >= 0; i--) {
    const o = get(page.order[i]!);
    if (!o || !anchorable(o) || o.id === opts.exclude) continue;
    const { u, v } = toLocal(o, x, y);
    const m = 0.5; // un peu de marge autour du bord
    if (u < -m || v < -m || u > o.w + m || v > o.h + m) continue;
    const dists: [Side, number][] = [["left", Math.abs(u)], ["right", Math.abs(o.w - u)], ["top", Math.abs(v)], ["bottom", Math.abs(o.h - v)]];
    let side = dists.sort((a, b) => a[1] - b[1])[0]![0];
    const along = side === "left" || side === "right" ? v : u, len = side === "left" || side === "right" ? o.h : o.w;
    let t = 0.5;
    if (!centeredOnly(o) && len > 0) {
      // Par défaut : pas de 2,5 mm depuis le coin, et le milieu attire (à moins de 2 mm). Alt : position libre.
      t = opts.fine ? along / len : Math.abs(along - len / 2) < 2 ? 0.5 : Math.round(along / 2.5) * 2.5 / len;
      t = Math.max(0, Math.min(1, t));
    }
    // Point de contact le plus proche (à moins de `contactTol` mm) : il attire l'extrémité. Alt : position libre.
    if (!opts.fine) {
      let bestC: ContactPoint | null = null, dC = opts.contactTol ?? 3;
      for (const cp of contactPoints(o, opts.fonts ?? null)) {
        const q = resolveEnd(get, { obj: o.id, anchor: cp });
        if (!q) continue;
        const dd = Math.hypot(q.x - x, q.y - y);
        if (dd < dC) { dC = dd; bestC = cp; }
      }
      if (bestC) { side = bestC.side; t = bestC.t; }
    }
    const e = resolveEnd(get, { obj: o.id, anchor: { side, t } })!;
    return { end: { obj: o.id, anchor: { side, t: Math.round(t * 1e4) / 1e4 } }, x: e.x, y: e.y, kind: "anchor", obj: o.id };
  }
  const p = opts.snap ? opts.snap({ x, y }) : { x, y };
  return { end: { x: p.x, y: p.y }, x: p.x, y: p.y, kind: "free" };
}

/**
 * Bord d'un état sous le point (anneau de ± `tol` mm autour du cercle) : c'est de là que part une transition, le
 * centre de l'état servant à le déplacer.
 */
export function stateRingAt(doc: SpecDocument, pageId: Id, x: number, y: number, tol: number): SpecObject | null {
  const page = doc.pages.find(p => p.id === pageId);
  if (!page) return null;
  for (let i = page.order.length - 1; i >= 0; i--) {
    const o = doc.objects[page.order[i]!];
    if (!o || o.hidden || o.type !== "state") continue;
    const c = circleOf(o), d = Math.hypot(x - c.cx, y - c.cy);
    if (Math.abs(d - c.r) <= tol) return o;
    if (d < c.r) return null; // à l'intérieur d'un état plus haut : pas d'anneau
  }
  return null;
}

/** Extrémité d'une transition ré-accrochée sur un état : angle fixé (au pas de 15°) là où l'utilisateur l'a posée. */
export function fixedAngle(doc: SpecDocument, a: Attach, x: number, y: number): Attach {
  if (a.kind !== "state" || !a.obj) return a;
  const o = doc.objects[a.obj]!, angle = angleTo(o, x, y);
  const c = circleOf(o), r = (angle * Math.PI) / 180;
  return { ...a, end: { obj: o.id, angle }, x: c.cx + c.r * Math.cos(r), y: c.cy + c.r * Math.sin(r) };
}

/** Courbure d'un arc (mm) ou angle d'une boucle (degrés) pour un point visé par la poignée centrale. */
export function bendFor(doc: SpecDocument, o: SpecObject, x: number, y: number, free: boolean): number {
  const c = connectorProps(o);
  if ("angle" in c.from && "angle" in c.to && c.from.obj === c.to.obj) return angleTo(doc.objects[c.from.obj]!, x, y, free ? 1 : 15);
  const p = pagePoints(o), a = p[0]!, b = p[p.length - 1]!;
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
  const v = (x - (a.x + b.x) / 2) * n.x + (y - (a.y + b.y) / 2) * n.y;
  return free ? Math.round(v * 10) / 10 : Math.round(v);
}

/** Deux accroches identiques (même port, même ancre ou même point) ? */
export const sameAttach = (a: Attach, b: Attach) => JSON.stringify(a.end) === JSON.stringify(b.end);

/** Points (page) du fil qui relierait deux accroches. */
export function previewPoints(doc: SpecDocument, page: Id, from: End, to: End, route: "orthogonal" | "straight" | "curved" = "orthogonal"): { x: number; y: number }[] {
  const c = createConnector(doc, "o_apercu", page, from, to, { route });
  return connectorProps(c).points.map(([x, y]) => ({ x: x + c.x, y: y + c.y }));
}

/** Points (page) d'une connexion. */
export const pagePoints = (o: SpecObject) => (connectorProps(o).points ?? []).map(([x, y]) => ({ x: x + o.x, y: y + o.y }));

/** Connexion recalculée avec des objets modifiés (aperçu pendant un déplacement ou un redimensionnement). */
export function rerouted(doc: SpecDocument, c: SpecObject, overrides: Map<Id, SpecObject>): SpecObject {
  const tmp = { ...c };
  relayoutConnector(doc, tmp, id => overrides.get(id) ?? doc.objects[id]);
  const { dots: _dots, ...props } = tmp.props; // les points de jonction sont recalculés à la fin du geste
  tmp.props = props;
  return tmp;
}

const pathD = (pts: { x: number; y: number }[], curved: boolean) => curved && pts.length === 4
  ? `M${pts[0]!.x} ${pts[0]!.y}C${pts[1]!.x} ${pts[1]!.y} ${pts[2]!.x} ${pts[2]!.y} ${pts[3]!.x} ${pts[3]!.y}`
  : pts.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join("");

/** Aperçu d'un fil en cours de tracé, et cible visée. */
export function wirePreviewSvg(pts: { x: number; y: number }[], target: Attach | null, px: (v: number) => number, curved = false): string {
  let s = `<path class="wire-preview" d="${pathD(pts, curved)}" stroke-width="${px(1.5)}"/>`;
  if (target && target.kind !== "free") s += `<circle class="attach" cx="${target.x}" cy="${target.y}" r="${px(6)}" stroke-width="${px(1.5)}"/>`;
  if (target?.label) s += tip(target.x, target.y, target.label, px);
  return s;
}

/** Étiquette d'interface (nom de port) près d'un point. */
function tip(x: number, y: number, text: string, px: (v: number) => number, side: Side = "right"): string {
  const fs = px(10.5), w = px(text.length * 6.4 + 8), h = px(15);
  const tx = side === "left" ? x - w - px(8) : side === "right" ? x + px(8) : x - w / 2;
  const ty = side === "top" ? y - h - px(8) : side === "bottom" ? y + px(8) : y - h / 2;
  const esc = text.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  return `<g class="port-tip"><rect x="${tx}" y="${ty}" width="${w}" height="${h}" rx="${px(3)}"/><text x="${tx + px(4)}" y="${ty + h * 0.72}" font-size="${fs}">${esc}</text></g>`;
}

/**
 * Noms des ports d'un bloc, au survol : indispensable pour un bloc compact (ports sans nom), utile aussi pour viser
 * un port avec l'outil Connexion. Le port survolé est mis en évidence.
 */
export function portTipsSvg(o: SpecObject, get: Lookup, px: (v: number) => number, hot: string | null): string {
  let s = "";
  for (const pl of portPlaces(o)) {
    const e = resolveEnd(get, { obj: o.id, port: pl.port.id });
    if (!e) continue;
    const isHot = pl.port.id === hot;
    s += `<circle class="port-hot${isHot ? " on" : ""}" cx="${e.x}" cy="${e.y}" r="${px(isHot ? 6 : 4.5)}" stroke-width="${px(1.5)}"/>`;
    const side: Side = Math.abs(e.nx) >= Math.abs(e.ny) ? (e.nx < 0 ? "left" : "right") : (e.ny < 0 ? "top" : "bottom");
    s += tip(e.x, e.y, `${pl.port.name}${pl.port.width > 1 ? ` [${pl.port.width - 1}:0]` : ""}`, px, side);
  }
  return s;
}

/** Poignées d'une connexion sélectionnée : extrémités (ré-accrocher) et segments intérieurs (déplacer). */
export function connectorOverlaySvg(o: SpecObject, px: (v: number) => number, withHandles: boolean): string {
  const c = connectorProps(o), pts = pagePoints(o);
  if (pts.length < 2) return "";
  const curved = c.route === "curved" || c.route === "arc";
  const d = curved ? pathD(pts, true) : c.corners === "smooth" ? polySmooth(pts) : c.corners === "round" ? polyRound(pts) : pathD(pts, false);
  let s = `<path class="sel-wire" d="${d}" stroke-width="${px(1.5)}"/>`;
  if (!withHandles) return s;
  const hs = px(8);
  if (c.route === "arc" && pts.length === 4) {
    // Poignée de courbure, au milieu de l'arc (ou au sommet de la boucle).
    const m = { x: (pts[0]!.x + 3 * pts[1]!.x + 3 * pts[2]!.x + pts[3]!.x) / 8, y: (pts[0]!.y + 3 * pts[1]!.y + 3 * pts[2]!.y + pts[3]!.y) / 8 };
    s += `<circle class="handle bend" data-handle="bend" cx="${m.x}" cy="${m.y}" r="${hs * 0.55}" stroke-width="${px(1)}"><title>Courbure (Alt : sans pas)</title></circle>`;
  }
  if (c.route === "straight") {
    // Tracé libre : chaque coude se déplace (double-clic : le supprimer) ; le « + » au milieu d'un segment en ajoute un.
    for (let i = 1; i < pts.length - 1; i++) {
      s += `<circle class="handle wp" data-handle="wp:${i - 1}" cx="${pts[i]!.x}" cy="${pts[i]!.y}" r="${hs * 0.55}" stroke-width="${px(1)}"><title>Déplacer le coude (double-clic : le supprimer)</title></circle>`;
    }
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) < px(26)) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, r = hs * 0.45;
      s += `<g class="handle mid" data-handle="mid:${i}"><circle cx="${mx}" cy="${my}" r="${r}" stroke-width="${px(1)}"/><path d="M${mx - r * 0.55} ${my}L${mx + r * 0.55} ${my}M${mx} ${my - r * 0.55}L${mx} ${my + r * 0.55}" stroke-width="${px(1.2)}"/><title>Tirer pour ajouter un coude</title></g>`;
    }
  }
  if (c.route === "curved" && pts.length === 4) {
    // Courbe : deux poignées, reliées à leur extrémité.
    for (const [k, i, j] of [["c1", 1, 0], ["c2", 2, 3]] as const) {
      s += `<path class="ctrl-line" d="M${pts[j]!.x} ${pts[j]!.y}L${pts[i]!.x} ${pts[i]!.y}" stroke-width="${px(1)}"/>`;
      s += `<circle class="handle ctrl" data-handle="${k}" cx="${pts[i]!.x}" cy="${pts[i]!.y}" r="${hs * 0.5}" stroke-width="${px(1)}"><title>Plier la courbe</title></circle>`;
    }
  }
  if (c.route === "orthogonal") {
    // Tous les segments, y compris ceux qui touchent une extrémité (comme draw.io) : un fil en L se règle aussi.
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!, b = pts[i + 1]!, horizontal = Math.abs(a.y - b.y) < 1e-6;
      if (Math.hypot(b.x - a.x, b.y - a.y) < px(16)) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const w = horizontal ? hs * 1.6 : hs * 0.7, h = horizontal ? hs * 0.7 : hs * 1.6;
      s += `<rect class="handle seg ${horizontal ? "h" : "v"}" data-handle="seg:${i}" x="${mx - w / 2}" y="${my - h / 2}" width="${w}" height="${h}" rx="${px(2)}" stroke-width="${px(1)}"><title>Déplacer ce segment</title></rect>`;
    }
  }
  // Étiquette : poignée pour la faire glisser le long du fil.
  const lp = c.label ? labelPoint(o) : null;
  if (lp) s += `<rect class="handle lab" data-handle="lab" x="${lp.x - hs * 0.45}" y="${lp.y - hs * 0.45}" width="${hs * 0.9}" height="${hs * 0.9}" rx="${px(2)}" transform="rotate(45 ${lp.x} ${lp.y})" stroke-width="${px(1)}"><title>Glisser l'étiquette le long du fil</title></rect>`;
  for (const [which, p] of [["cfrom", pts[0]!], ["cto", pts[pts.length - 1]!]] as const) {
    const end = which === "cfrom" ? c.from : c.to;
    s += `<circle class="handle cend${isFree(end) ? " free" : ""}" data-handle="${which}" cx="${p.x}" cy="${p.y}" r="${hs * 0.6}" stroke-width="${px(1)}"><title>Glisser pour accrocher ailleurs</title></circle>`;
  }
  return s;
}

/**
 * Coudes après le déplacement du segment i (points i et i+1) de `d` mm perpendiculairement. Les coudes intérieurs
 * deviennent fixes ; les départs perpendiculaires aux ports sont recalculés par le routage.
 */
export function moveSegment(pts: { x: number; y: number }[], i: number, d: number): [number, number][] {
  const p = pts.map(q => ({ ...q }));
  const horizontal = Math.abs(p[i]!.y - p[i + 1]!.y) < 1e-6;
  for (const j of [i, i + 1]) { if (horizontal) p[j]!.y += d; else p[j]!.x += d; }
  // Coudes = points intérieurs. Les deux départs perpendiculaires (points 1 et n−2) sont laissés au routage, sauf
  // s'ils appartiennent au segment déplacé : ainsi le fil suit encore ses blocs quand ils bougent.
  const n = p.length;
  return p.filter((_, j) => j > 0 && j < n - 1 && !(j === 1 && i > 1) && !(j === n - 2 && i + 1 < n - 2)).map(q => [Math.round(q.x * 1e4) / 1e4, Math.round(q.y * 1e4) / 1e4] as [number, number]);
}
