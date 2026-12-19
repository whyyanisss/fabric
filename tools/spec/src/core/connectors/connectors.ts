import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { KEEP_SLACK, follow } from "./follow.ts";
import { junctionDots, type WireEnd } from "./junctions.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM, textScale } from "../text/styles.ts";
import { HEAD_KINDS, dashPattern, headLength, headPaths, headTrim, type Dash, type Head, type ScenePath } from "../shapes/shapes.ts";
import { blockProps, portPlaces, type Side } from "../blocks/blocks.ts";
import { arcPoints, circleOf, loopPoints, onCircle } from "../fsm/fsm.ts";
import { bitfieldProps, cellEdges } from "../bitfield/bitfield.ts";
import { relayoutStateOutputs } from "../fsm/outputs.ts";

/**
 * Connexions (jalon J6) : fils, flèches et liens entre objets.
 *
 * Une connexion est un objet comme les autres (sélection, style, ordre, presse-papiers). Ses extrémités
 * référencent un PORT de bloc, une ANCRE sur le contour d'un objet (côté + position relative), ou un POINT libre.
 * Les références sont des identifiants stables : renommer un bloc ou un port ne casse rien.
 *
 * Le tracé est RECALCULÉ après chaque modification du document (`relayoutConnectors`) et ENREGISTRÉ dans l'objet
 * (`props.points`, repère local ; `x, y, w, h` = encombrement). Ainsi la scène d'une connexion ne dépend que de
 * l'objet lui-même : écran, vignettes, PDF et cache de rendu la traitent comme n'importe quel objet, et le fichier
 * reste lisible par un autre outil sans refaire le routage.
 */

export type End =
  | { obj: Id; port: string }
  | { obj: Id; anchor: { side: Side; t: number } }
  /** Sur le cercle d'un état (FSM) : angle en degrés, ou null = automatique (face à l'autre extrémité). */
  | { obj: Id; angle: number | null }
  | { x: number; y: number };

/** « arc » : transition de machine à états (arc à courbure réglable, ou boucle sur un même état). */
export type Route = "orthogonal" | "straight" | "curved" | "arc";

export interface ConnectorProps {
  from: End;
  to: End;
  route: Route;
  /** Coudes fixés par l'utilisateur (repère de la page) ; absents = routage automatique. */
  waypoints?: [number, number][];
  heads: { start: Head; end: Head };
  label?: string;
  /** Position de l'étiquette le long du tracé (0 → départ, 1 → arrivée). */
  labelT?: number;
  /** Tracé calculé (repère local de l'objet) : polyligne, ou [départ, contrôle 1, contrôle 2, arrivée] en courbe. */
  points: [number, number][];
  /** Largeur du bus (bits) déduite des ports reliés, si > 1. */
  bus?: number;
  /** Arc : décalage du milieu de l'arc (mm), à gauche du sens de parcours ; boucle : angle de la boucle (degrés). */
  bend?: number;
  /**
   * Sauts (calculés) : là où un segment horizontal croise un fil vertical dessiné AVANT lui, il passe par-dessus
   * en petit pont. [indice du segment, abscisse locale].
   */
  jumps?: [number, number][];
  /** Points de jonction à noircir (repère du fil), calculés avec les sauts (voir junctions.ts). */
  dots?: [number, number][];
  /** Pas de sauts sur ce fil. */
  noJumps?: boolean;
  /**
   * Courbe réglée à la main : décalage (mm) de chaque poignée par rapport à SON extrémité (départ, arrivée). La
   * courbe garde sa forme quand les objets bougent.
   */
  ctrl?: [[number, number], [number, number]];
  /** Angles d'un tracé brisé (comme draw.io) : vifs (défaut), arrondis, ou lissés (courbe passant par les coudes). */
  corners?: "round" | "smooth";
  /**
   * Décalages (calculés, mm) de la largeur de bus et de l'étiquette, pour qu'elles ne chevauchent ni un nom de port,
   * ni un autre texte, ni un objet (voir declutter.ts). Absents : position normale.
   */
  nudge?: { bus?: [number, number]; label?: [number, number] };
}

export interface ConnectorStyle {
  stroke: string;
  strokeWidth: number;
  dash: Dash;
  textColor: string;
  /** Taille des pointes (1 = normale). */
  headScale?: number;
}

export const DEFAULT_CONNECTOR_STYLE: ConnectorStyle = { stroke: "#1F2937", strokeWidth: 0.35, dash: "solid", textColor: "#1F2937" };

/** Longueur du départ perpendiculaire à un port ou à un bord (mm) : un fil ne longe jamais son bloc. */
export const STUB = 5;
const GRID = 5;

export const connectorProps = (o: { props: Record<string, unknown> }): ConnectorProps => o.props as unknown as ConnectorProps;
export function connectorStyle(o: { style: Record<string, unknown> }): ConnectorStyle {
  return { ...DEFAULT_CONNECTOR_STYLE, ...(o.style as Partial<ConnectorStyle>) };
}
export const isFree = (e: End): e is { x: number; y: number } => "x" in e;
export const endObject = (e: End): Id | null => ("obj" in e ? e.obj : null);

/* ---------- Extrémités ---------- */

export interface EndPoint {
  x: number;
  y: number;
  /** Direction de sortie (normale au bord, 0 pour un point libre). */
  nx: number;
  ny: number;
}

/** Point local (u, v) d'un objet → page, rotation comprise (autour du centre de la boîte). */
function local(o: SpecObject, u: number, v: number): { x: number; y: number } {
  if (!o.rot) return { x: o.x + u, y: o.y + v };
  const a = (o.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const du = u - o.w / 2, dv = v - o.h / 2;
  return { x: o.x + o.w / 2 + du * c - dv * s, y: o.y + o.h / 2 + du * s + dv * c };
}
function turn(o: SpecObject, nx: number, ny: number): { nx: number; ny: number } {
  if (!o.rot) return { nx, ny };
  const a = (o.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { nx: nx * c - ny * s, ny: nx * s + ny * c };
}

const NORMAL: Record<Side, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

/** Point d'une ancre (côté + t) sur la boîte d'un objet, dans son repère. */
export function anchorLocal(o: { w: number; h: number }, side: Side, t: number): { u: number; v: number } {
  const k = Math.max(0, Math.min(1, t));
  return side === "left" ? { u: 0, v: o.h * k } : side === "right" ? { u: o.w, v: o.h * k } : side === "top" ? { u: o.w * k, v: 0 } : { u: o.w * k, v: o.h };
}

/** Position et direction d'une extrémité ; null si la référence est cassée (objet ou port disparu). */
export function resolveEnd(get: (id: Id) => SpecObject | undefined, e: End): EndPoint | null {
  if (isFree(e)) return { x: e.x, y: e.y, nx: 0, ny: 0 };
  const o = get(e.obj);
  if (!o) return null;
  if ("angle" in e) {
    if (o.type !== "state") return null;
    return onCircle(o, e.angle ?? 0);
  }
  if ("port" in e) {
    if (o.type !== "block") return null;
    const pl = portPlaces(o).find(p => p.port.id === e.port);
    if (!pl) return null;
    return { ...local(o, pl.x, pl.y), ...turn(o, pl.nx, pl.ny) };
  }
  let { u, v } = anchorLocal(o, e.anchor.side, e.anchor.t);
  // Champs de bits : en haut et en bas, le fil touche les cases (les indices sont dans la boîte).
  if (o.type === "bitfield" && (e.anchor.side === "top" || e.anchor.side === "bottom")) v = cellEdges(bitfieldProps(o))[e.anchor.side];
  const [nx, ny] = NORMAL[e.anchor.side] ?? [0, 0];
  return { ...local(o, u, v), ...turn(o, nx, ny) };
}

/* ---------- Routage ---------- */

type Pt = { x: number; y: number };
const snap = (v: number) => Math.round(v / GRID) * GRID;
const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** Retire les points doublons et les points intermédiaires alignés. */
export function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) if (!out.length || !same(out[out.length - 1]!, p)) out.push(p);
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1]!, b = out[i]!, c = out[i + 1]!;
    if ((Math.abs(a.x - b.x) < 1e-6 && Math.abs(b.x - c.x) < 1e-6) || (Math.abs(a.y - b.y) < 1e-6 && Math.abs(b.y - c.y) < 1e-6)) out.splice(i, 1);
  }
  return out;
}

interface Rect { x: number; y: number; w: number; h: number }

/** Le segment orthogonal (a, b) traverse-t-il l'intérieur du rectangle (bords exclus) ? */
function crosses(a: Pt, b: Pt, r: Rect): boolean {
  const e = 0.01;
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x1 > r.x + e && x0 < r.x + r.w - e && y1 > r.y + e && y0 < r.y + r.h - e;
}

function crossesAny(a: Pt, b: Pt, rects: Rect[]): boolean {
  return rects.some(r => crosses(a, b, r));
}

/**
 * Position du coude d'un tracé en Z, sur l'axe k : au milieu des deux départs de 5 mm, sur la grille. Quand les deux
 * ports sont trop proches pour que les départs tiennent entre eux, le coude se met au milieu de l'écart réel (un coude
 * entre les ports, jamais derrière l'un d'eux).
 */
function joint(k: "x" | "y", a: EndPoint, b: EndPoint, A: Pt, B: Pt, A2: Pt, B2: Pt): number {
  const m = snap((A2[k] + B2[k]) / 2), lo = Math.min(A[k], B[k]), hi = Math.max(A[k], B[k]);
  const na = k === "x" ? a.nx : a.ny, nb = k === "x" ? b.nx : b.ny;
  const facing = na * (B[k] - A[k]) > 0 && nb * (A[k] - B[k]) > 0;
  if (!facing || hi - lo > 2 * STUB) return m;
  const g = snap((lo + hi) / 2);
  return g >= lo + 2 && g <= hi - 2 ? g : (lo + hi) / 2;
}

/**
 * Fil orthogonal automatique de A à B. A et B partent perpendiculairement à leur bord (départ de 5 mm) ; on essaie
 * les tracés en L, en Z et en U, et l'on garde le plus court qui ne revient pas dans un bloc relié, avec le moins de
 * coudes. Deux ports face à face à la même hauteur donnent un fil droit.
 * `prev` : le tracé actuel. Il est GARDÉ tant qu'il reste valable et à peu près aussi bon qu'un neuf : un fil ne
 * change pas de chemin parce qu'un bloc a bougé à côté.
 */
export function orthogonal(a: EndPoint, b: EndPoint, avoid: Rect[] = [], prev: Pt[] = []): Pt[] {
  const A: Pt = { x: a.x, y: a.y }, B: Pt = { x: b.x, y: b.y };
  const A2: Pt = { x: a.x + a.nx * STUB, y: a.y + a.ny * STUB }, B2: Pt = { x: b.x + b.nx * STUB, y: b.y + b.ny * STUB };
  // Face à face, alignés : fil direct (sauf s'il traverserait un bloc : on le contourne).
  if (!crossesAny(A, B, avoid) && ((Math.abs(A.y - B.y) < 1e-6 && a.ny === 0 && b.ny === 0 && (a.nx === 0 || Math.sign(B.x - A.x) === a.nx) && (b.nx === 0 || Math.sign(A.x - B.x) === b.nx))
    || (Math.abs(A.x - B.x) < 1e-6 && a.nx === 0 && b.nx === 0 && (a.ny === 0 || Math.sign(B.y - A.y) === a.ny) && (b.ny === 0 || Math.sign(A.y - B.y) === b.ny)))) return [A, B];
  const mx = joint("x", a, b, A, B, A2, B2), my = joint("y", a, b, A, B, A2, B2);
  const far = (k: "x" | "y", s: number) => (s > 0 ? Math.max(A2[k], B2[k]) : Math.min(A2[k], B2[k]));
  const cands: Pt[][] = [
    [A2, { x: B2.x, y: A2.y }, B2],
    [A2, { x: A2.x, y: B2.y }, B2],
    [A2, { x: mx, y: A2.y }, { x: mx, y: B2.y }, B2],
    [A2, { x: A2.x, y: my }, { x: B2.x, y: my }, B2]
  ];
  // Tracés en U (contourner par l'extérieur), pour des ports orientés dans le même sens.
  if (a.nx && a.nx === b.nx) { const x = far("x", a.nx); cands.push([A2, { x, y: A2.y }, { x, y: B2.y }, B2]); }
  if (a.ny && a.ny === b.ny) { const y = far("y", a.ny); cands.push([A2, { x: A2.x, y }, { x: B2.x, y }, B2]); }
  // Détours : passer au-dessus, au-dessous ou à côté de chaque obstacle (à un départ de distance, sur la grille).
  for (const r of avoid) {
    for (const y of [snap(r.y - STUB), snap(r.y + r.h + STUB)]) cands.push([A2, { x: A2.x, y }, { x: B2.x, y }, B2]);
    for (const x of [snap(r.x - STUB), snap(r.x + r.w + STUB)]) cands.push([A2, { x, y: A2.y }, { x, y: B2.y }, B2]);
  }
  let best: Pt[] | null = null, bestScore = Infinity;
  for (const c of cands) {
    const pts = simplify([A, ...c, B]);
    let len = 0, back = 0, hit = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1]!, q = pts[i]!;
      len += Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
      for (const r of avoid) if (crosses(p, q, r)) hit++;
    }
    // Premier et dernier segments : dans le sens de sortie du port (sinon le fil repasse dans le bloc).
    const s0 = pts[1]!, s1 = pts[pts.length - 2]!;
    if ((a.nx || a.ny) && (s0.x - A.x) * a.nx + (s0.y - A.y) * a.ny < -1e-6) back++;
    if ((b.nx || b.ny) && (s1.x - B.x) * b.nx + (s1.y - B.y) * b.ny < -1e-6) back++;
    // Un tronçon de moins de 2 mm entre deux coudes est un décrochement inutile.
    let tiny = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i]!.x - pts[i - 1]!.x) + Math.abs(pts[i]!.y - pts[i - 1]!.y) < 2 - 1e-6) tiny++;
    const score = len + (pts.length - 2) * 2 + back * 1000 + hit * 200 + tiny * 3;
    if (score < bestScore) { bestScore = score; best = pts; }
  }
  const kept = follow(prev, a, b);
  if (kept) {
    const measure = (pts: Pt[]) => {
      let len = 0, hit = 0;
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1]!, q = pts[i]!;
        len += Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
        for (const r of avoid) if (crosses(p, q, r)) hit++;
      }
      return { len, hit };
    };
    const old = measure(kept), neu = measure(best!);
    if (old.hit <= neu.hit && kept.length <= best!.length && old.len <= neu.len + KEEP_SLACK) return kept;
  }
  return best!;
}

/**
 * Fil orthogonal passant par des coudes fixés (posés à la main). Chaque raccord entre deux points non alignés se fait
 * par un coude, horizontal d'abord ou vertical d'abord : on essaie toutes les combinaisons et l'on garde celle qui a le
 * moins de coudes, le moins de longueur, sans repartir en arrière dans le bloc. Un bloc déplacé ne laisse donc pas de
 * décrochements : les segments se recollent.
 */
export function orthogonalVia(a: EndPoint, b: EndPoint, wps: Pt[]): Pt[] {
  const A: Pt = { x: a.x, y: a.y }, B: Pt = { x: b.x, y: b.y };
  const chain: Pt[] = [A];
  if (a.nx || a.ny) chain.push({ x: a.x + a.nx * STUB, y: a.y + a.ny * STUB });
  chain.push(...wps);
  if (b.nx || b.ny) chain.push({ x: b.x + b.nx * STUB, y: b.y + b.ny * STUB });
  chain.push(B);
  const free: number[] = [];
  for (let i = 1; i < chain.length; i++) if (Math.abs(chain[i - 1]!.x - chain[i]!.x) > 1e-6 && Math.abs(chain[i - 1]!.y - chain[i]!.y) > 1e-6) free.push(i);
  const build = (mask: number): Pt[] => {
    const out: Pt[] = [chain[0]!];
    let k = 0;
    for (let i = 1; i < chain.length; i++) {
      const p = chain[i - 1]!, q = chain[i]!;
      if (free[k] === i) { out.push((mask >> k) & 1 ? { x: p.x, y: q.y } : { x: q.x, y: p.y }); k++; }
      out.push(q);
    }
    return simplify(out);
  };
  const score = (pts: Pt[]): number => {
    let len = 0, back = 0;
    for (let i = 1; i < pts.length; i++) len += Math.abs(pts[i]!.x - pts[i - 1]!.x) + Math.abs(pts[i]!.y - pts[i - 1]!.y);
    if (pts.length > 2) {
      if ((a.nx || a.ny) && (pts[1]!.x - A.x) * a.nx + (pts[1]!.y - A.y) * a.ny < -1e-6) back++;
      const e = pts[pts.length - 2]!;
      if ((b.nx || b.ny) && (e.x - B.x) * b.nx + (e.y - B.y) * b.ny < -1e-6) back++;
    }
    // Chaque coude posé à la main reste sur le tracé.
    let missed = 0;
    for (const w of wps) if (!pts.some((q, i) => i > 0 && w.x >= Math.min(q.x, pts[i - 1]!.x) - 1e-6 && w.x <= Math.max(q.x, pts[i - 1]!.x) + 1e-6 && w.y >= Math.min(q.y, pts[i - 1]!.y) - 1e-6 && w.y <= Math.max(q.y, pts[i - 1]!.y) + 1e-6)) missed++;
    // De préférence, les coudes posés restent des coudes (sans quoi un point de passage devenu inutile est absorbé).
    let notBend = 0;
    for (const w of wps) if (!pts.some(q => Math.abs(q.x - w.x) < 1e-6 && Math.abs(q.y - w.y) < 1e-6)) notBend++;
    return len + (pts.length - 2) * 3 + back * 1000 + missed * 500 + notBend * 4;
  };
  if (free.length > 12) return build(0); // beaucoup de points de passage : tracé simple
  let best: Pt[] | null = null, bestScore = Infinity;
  for (let mask = 0; mask < 1 << free.length; mask++) {
    const pts = build(mask), sc = score(pts);
    if (sc < bestScore - 1e-9) { best = pts; bestScore = sc; }
  }
  return best!;
}

/** Courbe : départ et arrivée tangents à leur bord (ou dirigés l'un vers l'autre pour un point libre). */
export function curve(a: EndPoint, b: EndPoint): Pt[] {
  const d = Math.max(8, Math.hypot(b.x - a.x, b.y - a.y) / 2.2);
  const dir = (e: EndPoint, o: EndPoint) => (e.nx || e.ny ? { x: e.nx, y: e.ny } : (() => { const l = Math.hypot(o.x - e.x, o.y - e.y) || 1; return { x: (o.x - e.x) / l, y: (o.y - e.y) / l }; })());
  const da = dir(a, b), db = dir(b, a);
  return [{ x: a.x, y: a.y }, { x: a.x + da.x * d, y: a.y + da.y * d }, { x: b.x + db.x * d, y: b.y + db.y * d }, { x: b.x, y: b.y }];
}

/** Tracé (repère de la page) d'une connexion. */
export function routePoints(get: (id: Id) => SpecObject | undefined, c: ConnectorProps, obstacles: Rect[] = [], prev: Pt[] = []): { pts: Pt[]; a: EndPoint; b: EndPoint } | null {
  const a = resolveEnd(get, c.from), b = resolveEnd(get, c.to);
  if (!a || !b) return null;
  const wps = (c.waypoints ?? []).map(([x, y]) => ({ x, y }));
  let pts: Pt[];
  if (c.route === "arc" || "angle" in c.from || "angle" in c.to) pts = arcRoute(get, c, a, b);
  else if (c.route === "curved") {
    pts = curve(a, b);
    if (c.ctrl) { pts[1] = { x: a.x + c.ctrl[0][0], y: a.y + c.ctrl[0][1] }; pts[2] = { x: b.x + c.ctrl[1][0], y: b.y + c.ctrl[1][1] }; }
  }
  else if (c.route === "straight") pts = [{ x: a.x, y: a.y }, ...wps, { x: b.x, y: b.y }];
  else if (wps.length) pts = orthogonalVia(a, b, wps);
  else {
    const avoid: Rect[] = [];
    for (const e of [c.from, c.to]) { const id = endObject(e), o = id ? get(id) : undefined; if (o && !o.rot) avoid.push({ x: o.x, y: o.y, w: o.w, h: o.h }); }
    // Obstacles voisins : seulement ceux qui touchent la zone entre les deux extrémités (coût borné).
    const m = 2 * STUB, xs = [a.x, b.x, ...prev.map(p => p.x)], ys = [a.y, b.y, ...prev.map(p => p.y)];
    const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, y0 = Math.min(...ys) - m, y1 = Math.max(...ys) + m;
    for (const r of obstacles) if (r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0 && !avoid.some(q => q.x === r.x && q.y === r.y && q.w === r.w && q.h === r.h)) avoid.push(r);
    pts = orthogonal(a, b, avoid, prev);
  }
  return { pts, a, b };
}

/**
 * Transition de machine à états : boucle si les deux extrémités sont sur le même état, sinon arc. Une extrémité
 * automatique (angle null) se place sur le cercle, dans la direction de l'arc.
 */
function arcRoute(get: (id: Id) => SpecObject | undefined, c: ConnectorProps, a: EndPoint, b: EndPoint): Pt[] {
  const side = (e: End, p: EndPoint) => {
    if ("angle" in e) {
      const o = get(e.obj)!;
      return e.angle === null ? { p: null, c: circleOf(o) } : { p: { x: p.x, y: p.y }, c: null };
    }
    return { p: { x: p.x, y: p.y }, c: null };
  };
  if ("angle" in c.from && "angle" in c.to && c.from.obj === c.to.obj) {
    const o = get(c.from.obj)!;
    return loopPoints(o, c.bend ?? -90);
  }
  return arcPoints(side(c.from, a), side(c.to, b), c.bend ?? 0);
}

/** Largeur de bus portée par la connexion (port de départ, sinon d'arrivée). */
function busOf(get: (id: Id) => SpecObject | undefined, c: ConnectorProps): number {
  for (const e of [c.from, c.to]) {
    if (!("port" in e)) continue;
    const o = get(e.obj);
    const pt = o?.type === "block" ? blockProps(o).ports.find(p => p.id === e.port) : undefined;
    if (pt) return pt.width;
  }
  return 1;
}

/** Largeurs des deux ports reliés (contrôle de cohérence affiché dans le panneau), si les deux sont des ports. */
export function portWidths(doc: SpecDocument, o: SpecObject): [number, number] | null {
  const c = connectorProps(o), w: number[] = [];
  for (const e of [c.from, c.to]) {
    if (!("port" in e)) return null;
    const b = doc.objects[e.obj];
    const pt = b?.type === "block" ? blockProps(b).ports.find(p => p.id === e.port) : undefined;
    if (!pt) return null;
    w.push(pt.width);
  }
  return [w[0]!, w[1]!];
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;

/**
 * Recalcule le tracé d'une connexion à partir du document (positions des objets reliés). Une référence cassée
 * (objet supprimé, port retiré, objet passé sur une autre page) devient un point libre à sa dernière position :
 * le document reste valide. Les propriétés ne sont REMPLACÉES que si le tracé a changé (cache de rendu).
 */
export function relayoutConnector(doc: SpecDocument, o: SpecObject, get: (id: Id) => SpecObject | undefined = id => doc.objects[id], obstacles?: Rect[]): boolean {
  let c = connectorProps(o);
  const onPage = (id: Id) => { const t = get(id); return t && t.page === o.page && t.type !== "connector" ? t : undefined; };
  let changed = false;
  for (const k of ["from", "to"] as const) {
    const e = c[k];
    if (isFree(e) || resolveEnd(onPage, e)) continue;
    // Référence cassée : point libre à la dernière extrémité connue.
    const p = c.points[k === "from" ? 0 : c.points.length - 1] ?? [0, 0];
    c = { ...c, [k]: { x: r4(o.x + p[0]), y: r4(o.y + p[1]) } };
    changed = true;
  }
  const prev = c.points.map(([x, y]) => ({ x: o.x + x, y: o.y + y }));
  const r = routePoints(onPage, c, obstacles ?? obstaclesOf(doc, o.page, get), prev);
  if (!r) return false;
  const xs = r.pts.map(p => p.x), ys = r.pts.map(p => p.y);
  const x = r4(Math.min(...xs)), y = r4(Math.min(...ys));
  const points = r.pts.map(p => [r4(p.x - x), r4(p.y - y)] as [number, number]);
  const bus = busOf(onPage, c);
  const w = r4(Math.max(...xs) - x), h = r4(Math.max(...ys) - y);
  const same = JSON.stringify(points) === JSON.stringify(c.points) && (c.bus ?? 1) === bus;
  if (same && !changed && o.x === x && o.y === y && o.w === w && o.h === h) return false;
  const next: ConnectorProps = { ...c, points };
  if (bus > 1) next.bus = bus; else delete next.bus;
  o.props = next as unknown as Record<string, unknown>;
  o.x = x; o.y = y; o.w = w; o.h = h; o.rot = 0;
  return true;
}

/** Obstacles d'une page pour le routage : blocs, formes pleines et textes (pas les traits ni les fils). */
function obstaclesOf(doc: SpecDocument, page: Id, get: (id: Id) => SpecObject | undefined): Rect[] {
  const p = doc.pages.find(q => q.id === page), out: Rect[] = [];
  if (!p) return out;
  for (const id of p.order) {
    const o = get(id);
    if (!o || o.hidden || o.rot || o.type === "connector" || o.type === "text") continue;
    if (o.type === "shape") {
      const k = (o.props as { shape?: string }).shape;
      if (k === "line" || k === "separator" || k === "zone" || k === "container") continue; // on peut passer dedans
    }
    out.push({ x: o.x, y: o.y, w: o.w, h: o.h });
  }
  return out;
}

/* ---------- Recalcul incrémental ---------- */

/** Identifiant d'un objet de propriétés (remplacé à chaque modification, jamais muté). */
const propsIds = new WeakMap<object, number>();
let nextPropsId = 1;
const propsId = (p: object) => { let n = propsIds.get(p); if (!n) { n = nextPropsId++; propsIds.set(p, n); } return n; };

/** Clé de routage d'un fil : tout ce dont son tracé dépend. Inchangée → tracé inchangé, rien à recalculer. */
const routeKeys = new WeakMap<SpecObject, string>();
function routeKey(o: SpecObject, get: (id: Id) => SpecObject | undefined, obstaclesKey: () => string): string {
  const c = connectorProps(o);
  // Les propriétés d'un fil sont remplacées (jamais mutées) à chaque modification : leur identité suffit.
  let k = `${o.page}|${propsId(o.props)}|${o.x},${o.y},${o.w},${o.h}`;
  for (const e of [c.from, c.to]) {
    const id = endObject(e), t = id ? get(id) : undefined;
    k += t ? `|${t.page}:${t.x},${t.y},${t.w},${t.h},${t.rot},${t.hidden ? 1 : 0},${t.type === "block" || t.type === "state" ? propsId(t.props) : ""}` : "|-";
  }
  // Fil orthogonal automatique : il contourne les obstacles de sa page, qui entrent donc dans la clé.
  if (c.route === "orthogonal" && !c.waypoints?.length) k += `|${obstaclesKey()}`;
  return k;
}

/** Fils présents sur chaque page lors du dernier recalcul (les sauts dépendent de tous les fils de la page). */
const wiresSeen = new WeakMap<SpecDocument, Map<Id, string>>();

/**
 * Recalcule les connexions après une modification. Incrémental : un fil n'est re-routé que si lui-même, l'un des
 * objets qu'il relie ou (fil orthogonal automatique) un obstacle de sa page a changé ; les sauts ne sont refaits que
 * sur les pages dont un fil a changé. Sur 300 fils, une modification locale ne coûte plus que quelques dixièmes de ms.
 */
export function relayoutConnectors(doc: SpecDocument): number {
  let n = 0;
  const get = (id: Id) => doc.objects[id];
  const obstacles = new Map<Id, Rect[]>(), obstacleKeys = new Map<Id, string>();
  const obsOf = (page: Id) => { let r = obstacles.get(page); if (!r) { r = obstaclesOf(doc, page, get); obstacles.set(page, r); } return r; };
  const obsKey = (page: Id) => { let k = obstacleKeys.get(page); if (k === undefined) { k = obsOf(page).map(r => `${r.x},${r.y},${r.w},${r.h}`).join(";"); obstacleKeys.set(page, k); } return k; };
  const dirty = new Set<Id>();
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector") continue;
    const key = routeKey(o, get, () => obsKey(o.page));
    if (routeKeys.get(o) === key) continue;
    if (relayoutConnector(doc, o, get, obsOf(o.page))) n++;
    dirty.add(o.page); // fil modifié (tracé, sauts permis ou non) : sauts de sa page à refaire
    routeKeys.set(o, routeKey(o, get, () => obsKey(o.page)));
  }
  // Pages dont la liste des fils a changé (ajout, suppression, ordre) : sauts à refaire aussi.
  let seen = wiresSeen.get(doc);
  if (!seen) { seen = new Map(); wiresSeen.set(doc, seen); }
  for (const page of doc.pages) {
    const ids = page.order.filter(id => doc.objects[id]?.type === "connector").join(",");
    if (seen.get(page.id) !== ids) { dirty.add(page.id); seen.set(page.id, ids); }
  }
  if (dirty.size) computeJumps(doc, dirty);
  relayoutStateOutputs(doc); // côté automatique des sorties des états (suit les tracés)
  return n;
}

export const JUMP_R = 1.1;

/**
 * Sauts aux croisements : pour chaque page, dans l'ordre d'empilement, un segment horizontal qui croise (à
 * l'intérieur, pas à une extrémité) un segment vertical d'un fil placé plus bas passe au-dessus en petit pont.
 * Les fils courbes ne sautent pas et ne font pas sauter. Résultat enregistré dans le fil (`jumps`).
 */
export function computeJumps(doc: SpecDocument, only?: Set<Id>): void {
  const eps = 1e-6, m = JUMP_R + 0.4;
  for (const page of doc.pages) {
    if (only && !only.has(page.id)) continue;
    const wires = page.order.map(id => doc.objects[id]).filter((o): o is SpecObject => !!o && o.type === "connector" && !o.hidden);
    const verticals: { x: number; y0: number; y1: number }[] = [];
    for (const o of wires) {
      const c = connectorProps(o), straight = c.route === "orthogonal" || c.route === "straight";
      const pts = straight ? (c.points ?? []).map(([x, y]) => ({ x: x + o.x, y: y + o.y })) : [];
      const jumps: [number, number][] = [];
      if (!c.noJumps) for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k]!, b = pts[k + 1]!;
        if (Math.abs(a.y - b.y) > eps) continue;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
        for (const v of verticals) {
          if (v.x > x0 + m && v.x < x1 - m && a.y > v.y0 + 0.3 && a.y < v.y1 - 0.3 && !jumps.some(([kk, xx]) => kk === k && Math.abs(xx - (v.x - o.x)) < 2 * JUMP_R)) jumps.push([k, r4(v.x - o.x)]);
        }
      }
      jumps.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      if (JSON.stringify(jumps) !== JSON.stringify(c.jumps ?? [])) {
        const { jumps: _j, ...rest } = o.props;
        o.props = jumps.length ? { ...rest, jumps } : rest;
      }
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k]!, b = pts[k + 1]!;
        if (Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) > eps) verticals.push({ x: a.x, y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) });
      }
    }
    computeDots(doc, wires);
  }
}

/** Points de jonction des fils sans pointe (schémas) d'une page, enregistrés dans les fils (`dots`). */
function computeDots(doc: SpecDocument, wires: SpecObject[]): void {
  const plain = wires.filter(o => { const c = connectorProps(o); return (c.route === "orthogonal" || c.route === "straight") && c.heads?.start === "none" && c.heads?.end === "none"; });
  const end = (e: End): WireEnd => {
    if (isFree(e)) return { key: null, lead: null };
    const p = "port" in e ? resolveEnd(id => doc.objects[id], e) : null;
    // La patte du composant part de la borne vers l'intérieur : à l'opposé de la normale.
    return { key: JSON.stringify(e), lead: p ? { x: -p.nx, y: -p.ny } : null };
  };
  const dots = junctionDots(plain.map(o => {
    const c = connectorProps(o);
    return { pts: (c.points ?? []).map(([x, y]) => ({ x: x + o.x, y: y + o.y })), ends: [end(c.from), end(c.to)] };
  }));
  for (const o of wires) {
    const next = (dots[plain.indexOf(o)] ?? []).map(p => [r4(p.x - o.x), r4(p.y - o.y)] as [number, number]);
    if (JSON.stringify(next) === JSON.stringify(connectorProps(o).dots ?? [])) continue;
    const { dots: _d, ...rest } = o.props;
    o.props = next.length ? { ...rest, dots: next } : rest;
  }
}

/** Connexions reliées à l'un des objets donnés. */
export function connectorsOf(doc: SpecDocument, ids: Iterable<Id>): SpecObject[] {
  const set = new Set(ids), out: SpecObject[] = [];
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector" || set.has(o.id)) continue;
    const c = connectorProps(o);
    if ([c.from, c.to].some(e => { const id = endObject(e); return id !== null && set.has(id); })) out.push(o);
  }
  return out;
}

/** Nouvelle connexion (tracé calculé immédiatement). */
export function createConnector(doc: SpecDocument, id: Id, page: Id, from: End, to: End, opts: { route?: Route; heads?: { start: Head; end: Head }; bend?: number } = {}): SpecObject {
  const o: SpecObject = {
    id, page, type: "connector", x: 0, y: 0, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null,
    props: { from, to, route: opts.route ?? "orthogonal", heads: opts.heads ?? { start: "none", end: "arrow" }, ...(opts.bend !== undefined ? { bend: opts.bend } : {}), points: [] } as unknown as Record<string, unknown>,
    style: {}
  };
  // Points de départ pour une référence immédiatement cassée.
  const pa = resolveEnd(id2 => doc.objects[id2], from), pb = resolveEnd(id2 => doc.objects[id2], to);
  (o.props as unknown as ConnectorProps).points = [[pa?.x ?? 0, pa?.y ?? 0], [pb?.x ?? 0, pb?.y ?? 0]];
  relayoutConnector(doc, o);
  return o;
}

/** Décale les points libres et les coudes d'une connexion (déplacement, collage). */
export function shiftConnector(o: SpecObject, dx: number, dy: number): void {
  const c = connectorProps(o);
  const mv = (e: End): End => (isFree(e) ? { x: r4(e.x + dx), y: r4(e.y + dy) } : e);
  o.props = { ...c, from: mv(c.from), to: mv(c.to), ...(c.waypoints ? { waypoints: c.waypoints.map(([x, y]) => [r4(x + dx), r4(y + dy)]) } : {}) } as unknown as Record<string, unknown>;
}

/* ---------- Scène ---------- */

const f = (n: number) => +n.toFixed(3);
const LABEL_FONT: FontKey = "mono-regular";
const LABEL_SIZE = 7 * PT_MM;
/** Demi-longueur de la barre de condition d'une transition (mm). */
const TICK = 1.6;

/** Point et direction à la fraction t de la longueur d'une polyligne. */
/** Tracé d'une connexion dans le repère de la page (courbe échantillonnée). */
export function wireLine(o: SpecObject): Pt[] {
  const c = connectorProps(o), pts = (c.points ?? []).map(([x, y]) => ({ x: x + o.x, y: y + o.y }));
  return (c.route === "curved" || c.route === "arc") && pts.length === 4 ? bezier(pts) : pts;
}

/** Point de l'étiquette (repère de la page). */
export function labelPoint(o: SpecObject): Pt | null {
  const line = wireLine(o);
  return line.length < 2 ? null : along(line, connectorProps(o).labelT ?? 0.5);
}

/** Position (0 → départ, 1 → arrivée) du point du tracé le plus proche de (x, y). */
export function nearestT(o: SpecObject, x: number, y: number): number {
  const line = wireLine(o);
  let total = 0, best = Infinity, bestAt = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    const k = l ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (l * l))) : 0;
    const d = Math.hypot(a.x + (b.x - a.x) * k - x, a.y + (b.y - a.y) * k - y);
    if (d < best) { best = d; bestAt = total + l * k; }
    total += l;
  }
  return total ? Math.round((bestAt / total) * 1000) / 1000 : 0.5;
}

function along(pts: Pt[], t: number): { x: number; y: number; dx: number; dy: number } {
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y); segs.push(l); total += l; }
  let d = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < segs.length; i++) {
    const l = segs[i]!;
    if (d <= l || i === segs.length - 1) {
      const a = pts[i]!, b = pts[i + 1]!, k = l ? Math.min(1, d / l) : 0;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, dx: l ? (b.x - a.x) / l : 1, dy: l ? (b.y - a.y) / l : 0 };
    }
    d -= l;
  }
  return { x: pts[0]?.x ?? 0, y: pts[0]?.y ?? 0, dx: 1, dy: 0 };
}

/** Échantillonne une courbe de Bézier cubique (étiquette, longueur). */
function bezier(p: Pt[], n = 24): Pt[] {
  const [a, b, c, d] = p as [Pt, Pt, Pt, Pt];
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return { x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y };
  });
}

export function connectorScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const labelSize = LABEL_SIZE * textScale(o);
  const c = connectorProps(o), s = connectorStyle(o);
  const pts = (c.points ?? []).map(([x, y]) => ({ x, y }));
  if (pts.length < 2) return { paths: [], fragments: [] };
  const curved = (c.route === "curved" || c.route === "arc") && pts.length === 4;
  const base = (d: string, extra: Partial<ScenePath> = {}): ScenePath =>
    ({ d, fill: null, fillOpacity: 1, stroke: s.stroke, width: s.strokeWidth, dash: dashPattern(s.dash, s.strokeWidth), cap: s.dash === "dotted" ? "round" : "butt", opacity: 1, ...extra });
  const L = headLength(s.strokeWidth) * (s.headScale ?? 1);
  // Direction d'arrivée sur chaque extrémité (dernier segment, ou tangente de la courbe).
  const first = pts[0]!, last = pts[pts.length - 1]!;
  const dirTo = (from: Pt, to: Pt) => { const l = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: (to.x - from.x) / l, y: (to.y - from.y) / l }; };
  const dEnd = dirTo(pts[pts.length - 2]!, last), dStart = dirTo(pts[1]!, first);
  const trim = (k: Head) => headTrim(k, L, s.strokeWidth);
  const P = pts.map(p => ({ ...p }));
  const tS = trim(c.heads?.start ?? "none"), tE = trim(c.heads?.end ?? "none");
  P[0] = { x: first.x - dStart.x * tS, y: first.y - dStart.y * tS };
  P[P.length - 1] = { x: last.x - dEnd.x * tE, y: last.y - dEnd.y * tE };
  const d = curved
    ? `M${f(P[0]!.x)} ${f(P[0]!.y)}C${f(P[1]!.x)} ${f(P[1]!.y)} ${f(P[2]!.x)} ${f(P[2]!.y)} ${f(P[3]!.x)} ${f(P[3]!.y)}`
    : c.corners === "smooth" ? polySmooth(P) : c.corners === "round" ? polyRound(P) : polyWithJumps(P, c.jumps ?? []);
  // Le tracé du fil est TOUJOURS le premier : c'est lui qui sert de zone de clic.
  const paths: ScenePath[] = [base(d)];
  const head = (tip: Pt, dx: number, dy: number, kind: Head) => {
    paths.push(...headPaths(tip, dx, dy, kind, L, s.strokeWidth, s.stroke, (d, extra) => base(d, { dash: null, ...extra })));
  };
  head(last, dEnd.x, dEnd.y, c.heads?.end ?? "none");
  head(first, dStart.x, dStart.y, c.heads?.start ?? "none");

  const fragments: TextFragment[] = [];
  const line = curved ? bezier(pts) : pts;
  const m = fonts[LABEL_FONT], adv = (t: string, size: number) => (m.advance(t) / m.unitsPerEm) * size;
  const ascent = (m.ascent / m.unitsPerEm) * labelSize, descent = (m.descent / m.unitsPerEm) * labelSize;
  // Notation de bus : petite barre oblique et largeur, loin des ports (dont les noms sont écrits près du fil) : au
  // milieu du plus long tronçon INTÉRIEUR (qui ne touche aucun bout), sinon sur le plus long tronçon. Deux fils qui
  // partent du même port ne superposent pas leurs marques.
  if (c.bus && c.bus > 1) {
    const len = (j: number) => Math.hypot(line[j]!.x - line[j - 1]!.x, line[j]!.y - line[j - 1]!.y);
    let i = 1, best = -1, inner = false;
    if (!curved) for (let j = 2; j < line.length - 1; j++) if (len(j) >= 4 && len(j) > best) { best = len(j); i = j; inner = true; }
    if (!inner) for (let j = 1; j < line.length; j++) if (len(j) > best) { best = len(j); i = j; }
    const a = line[i - 1]!, b = line[i]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // Tronçon touchant un port : à 40 % de sa longueur depuis le départ (l'étiquette du fil est au milieu) mais à 5 mm
    // au moins de chaque bout, là où sont les noms des ports.
    const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, at = inner ? l / 2 : Math.min(Math.max(l * 0.4, Math.min(5, l / 2)), Math.max(l / 2, l - 5));
    const cx = a.x + ux * at, cy = a.y + uy * at, k = 1.3;
    // Barre à 60° de l'axe du fil.
    const sx = (ux * 0.5 - uy * 0.866) * k, sy = (uy * 0.5 + ux * 0.866) * k;
    paths.push(base(`M${f(cx - sx)} ${f(cy - sy)}L${f(cx + sx)} ${f(cy + sy)}`, { dash: null }));
    // Largeur écrite du côté opposé aux noms des ports (ceux-ci sont au-dessus d'un fil horizontal, à droite d'un fil
    // vertical) : dessous, ou à gauche. Le nombre ne chevauche jamais le nom du port d'où part le fil.
    const t = String(c.bus), size = labelSize * 0.8, cap = (m.ascent / m.unitsPerEm) * size * 0.72;
    const horizontal = Math.abs(ux) >= Math.abs(uy);
    const [bx, bY] = c.nudge?.bus ?? [0, 0];
    fragments.push({ text: t, font: LABEL_FONT, size, color: s.textColor, x: (horizontal ? cx - adv(t, size) / 2 : cx - 1.2 - adv(t, size)) + bx, y: (horizontal ? cy + 1.3 + cap : cy + cap / 2) + bY, role: "bus" });
  }
  // Arc courbé ou boucle : l'étiquette se place À CÔTÉ de la courbe, du côté extérieur (deux transitions
  // opposées ont ainsi leurs étiquettes de part et d'autre, sans se chevaucher).
  const outward = (() => {
    if (c.route !== "arc" || pts.length !== 4) return null;
    const loop = "angle" in c.from && "angle" in c.to && c.from.obj === c.to.obj;
    if (loop) { const r = ((c.bend ?? -90) * Math.PI) / 180; return { x: Math.cos(r), y: Math.sin(r) }; }
    if (!c.bend) return null;
    const A = pts[0]!, B = pts[3]!, l = Math.hypot(B.x - A.x, B.y - A.y) || 1, k = Math.sign(c.bend);
    return { x: (-(B.y - A.y) / l) * k, y: ((B.x - A.x) / l) * k };
  })();
  // Transition à condition : petite barre en travers de la flèche, condition (et « / action ») écrite au bout de la
  // barre, du côté extérieur de l'arc (convention de l'utilisateur).
  const [lx, ly] = c.nudge?.label ?? [0, 0];
  const cond = c.label && c.route === "arc" && "angle" in c.from && "angle" in c.to && pts.length === 4 ? c.label.split(" / ")[0]!.trim() : "";
  if (cond) {
    const at = along(line, c.labelT ?? 0.5), nx = -at.dy, ny = at.dx, tw = adv(c.label!.trim(), labelSize);
    // Côté du texte : l'extérieur de l'arc (ou de la boucle) ; flèche droite : vers le haut, sinon vers la droite.
    let ox = outward?.x ?? nx, oy = outward?.y ?? ny;
    if (!outward && (oy > 1e-6 || (Math.abs(oy) <= 1e-6 && ox < 0))) { ox = -ox; oy = -oy; }
    const proj = ox * nx + oy * ny, sx = proj >= 0 ? nx : -nx, sy = proj >= 0 ? ny : -ny;
    paths.push(base(`M${f(at.x - sx * TICK)} ${f(at.y - sy * TICK)}L${f(at.x + sx * TICK)} ${f(at.y + sy * TICK)}`, { dash: null }));
    const px = at.x + sx * (TICK + 0.7), py = at.y + sy * (TICK + 0.7);
    const x = sx > 0.3 ? px : sx < -0.3 ? px - tw : px - tw / 2;
    const by = sy > 0.3 ? py + ascent : sy < -0.3 ? py - descent : py + (ascent - descent) / 2;
    fragments.push({ text: c.label!.trim(), font: LABEL_FONT, size: labelSize, color: s.textColor, x: x + lx, y: by + ly, role: "label" });
  } else if (c.label && outward) {
    const at = along(line, c.labelT ?? 0.5), tw = adv(c.label, labelSize), gap = 1.2;
    let x: number, by: number;
    if (Math.abs(outward.x) >= Math.abs(outward.y)) { x = outward.x > 0 ? at.x + gap : at.x - gap - tw; by = at.y + (ascent - descent) / 2; }
    else { x = at.x - tw / 2; by = outward.y > 0 ? at.y + gap + ascent : at.y - gap - descent; }
    fragments.push({ text: c.label, font: LABEL_FONT, size: labelSize, color: s.textColor, x: x + lx, y: by + ly, role: "label" });
  } else if (c.label) {
    const at = along(line, c.labelT ?? 0.5), tw = adv(c.label, labelSize), pad = 0.6;
    const x = at.x - tw / 2 + lx, by = at.y + (ascent - descent) / 2 + ly;
    // Fond blanc qui coupe le trait sous l'étiquette (convention de la conception).
    paths.push({ d: `M${f(x - pad)} ${f(by - ascent - pad / 2)}L${f(x + tw + pad)} ${f(by - ascent - pad / 2)}L${f(x + tw + pad)} ${f(by + descent + pad / 2)}L${f(x - pad)} ${f(by + descent + pad / 2)}Z`, fill: "#FFFFFF", fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
    fragments.push({ text: c.label, font: LABEL_FONT, size: labelSize, color: s.textColor, x, y: by, role: "label" });
  }
  for (const [x, y] of c.dots ?? []) {
    const r = Math.max(0.75, s.strokeWidth * 2.2), k = r * 0.5523;
    paths.push(base(`M${f(x - r)} ${f(y)}C${f(x - r)} ${f(y - k)} ${f(x - k)} ${f(y - r)} ${f(x)} ${f(y - r)}C${f(x + k)} ${f(y - r)} ${f(x + r)} ${f(y - k)} ${f(x + r)} ${f(y)}C${f(x + r)} ${f(y + k)} ${f(x + k)} ${f(y + r)} ${f(x)} ${f(y + r)}C${f(x - k)} ${f(y + r)} ${f(x - r)} ${f(y + k)} ${f(x - r)} ${f(y)}Z`, { fill: s.stroke, stroke: null, dash: null }));
  }
  return { paths, fragments };
}

/** Angles arrondis : chaque coude devient un quart de courbe de rayon ≤ 4 mm (moitié des segments voisins au plus). */
export function polyRound(P: Pt[]): string {
  let d = `M${f(P[0]!.x)} ${f(P[0]!.y)}`;
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1]!, b = P[i]!, c = P[i + 1]!;
    const la = Math.hypot(b.x - a.x, b.y - a.y), lc = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(4, la / 2, lc / 2);
    if (r < 0.05) { d += `L${f(b.x)} ${f(b.y)}`; continue; }
    const p = { x: b.x - ((b.x - a.x) / la) * r, y: b.y - ((b.y - a.y) / la) * r }, q = { x: b.x + ((c.x - b.x) / lc) * r, y: b.y + ((c.y - b.y) / lc) * r };
    // Quadratique (p, b, q) écrite en cubique : contrôles aux 2/3 vers le coude.
    d += `L${f(p.x)} ${f(p.y)}C${f(p.x + (b.x - p.x) * 2 / 3)} ${f(p.y + (b.y - p.y) * 2 / 3)} ${f(q.x + (b.x - q.x) * 2 / 3)} ${f(q.y + (b.y - q.y) * 2 / 3)} ${f(q.x)} ${f(q.y)}`;
  }
  const z = P[P.length - 1]!;
  return d + `L${f(z.x)} ${f(z.y)}`;
}

/** Lissé : courbe de Catmull-Rom passant par tous les points (départ, coudes, arrivée), écrite en cubiques. */
export function polySmooth(P: Pt[]): string {
  if (P.length < 3) return P.map((p, i) => `${i ? "L" : "M"}${f(p.x)} ${f(p.y)}`).join("");
  let d = `M${f(P[0]!.x)} ${f(P[0]!.y)}`;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] ?? P[i]!, p1 = P[i]!, p2 = P[i + 1]!, p3 = P[i + 2] ?? p2;
    d += `C${f(p1.x + (p2.x - p0.x) / 6)} ${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)} ${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d;
}

/** Polyligne M/L ; sur les segments horizontaux, un demi-cercle (Bézier) par-dessus chaque fil croisé. */
function polyWithJumps(P: Pt[], jumps: [number, number][]): string {
  let d = `M${f(P[0]!.x)} ${f(P[0]!.y)}`;
  const r = JUMP_R, k = r * 1.33;
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1]!, b = P[i]!, dir = Math.sign(b.x - a.x);
    const here = dir ? jumps.filter(([s]) => s === i - 1).map(([, x]) => x).sort((p, q) => (p - q) * dir) : [];
    for (const x of here) {
      if ((x - a.x) * dir < r || (b.x - x) * dir < r) continue;
      const s = x - r * dir, e = x + r * dir;
      d += `L${f(s)} ${f(a.y)}C${f(s)} ${f(a.y - k)} ${f(e)} ${f(a.y - k)} ${f(e)} ${f(a.y)}`;
    }
    d += `L${f(b.x)} ${f(b.y)}`;
  }
  return d;
}

/* ---------- Validation ---------- */

const COLOR = /^#[0-9a-fA-F]{6}$/;
const HEADS: string[] = HEAD_KINDS;

function validEnd(e: unknown, path: string, objects: Record<string, unknown> | null, errs: string[]): void {
  if (!e || typeof e !== "object") return void errs.push(`${path} : extrémité attendue`);
  const x = e as Record<string, unknown>;
  if ("obj" in x) {
    if (typeof x.obj !== "string" || (objects && !(x.obj in objects))) errs.push(`${path}.obj : objet inexistant`);
    if ("port" in x) { if (typeof x.port !== "string") errs.push(`${path}.port : identifiant attendu`); }
    else if ("angle" in x) { if (x.angle !== null && (typeof x.angle !== "number" || !Number.isFinite(x.angle))) errs.push(`${path}.angle : nombre ou null attendu`); }
    else if ("anchor" in x) {
      const a = x.anchor as Record<string, unknown> | null;
      if (!a || !["left", "right", "top", "bottom"].includes(a.side as string) || typeof a.t !== "number" || a.t < 0 || a.t > 1) errs.push(`${path}.anchor : { side, t ∈ [0, 1] } attendu`);
    } else errs.push(`${path} : "port", "anchor" ou "angle" attendu`);
  } else if (typeof x.x !== "number" || typeof x.y !== "number" || !Number.isFinite(x.x) || !Number.isFinite(x.y)) errs.push(`${path} : point { x, y } attendu`);
}

export function validateConnector(o: { props: Record<string, unknown>; style: Record<string, unknown> }, path: string, objects: Record<string, unknown> | null): string[] {
  const e: string[] = [], p = o.props;
  validEnd(p.from, `${path}.props.from`, objects, e);
  validEnd(p.to, `${path}.props.to`, objects, e);
  if (!["orthogonal", "straight", "curved", "arc"].includes(p.route as string)) e.push(`${path}.props.route : "orthogonal", "straight", "curved" ou "arc" attendu`);
  if (p.bend !== undefined && (typeof p.bend !== "number" || !Number.isFinite(p.bend))) e.push(`${path}.props.bend : nombre attendu`);
  const h = p.heads as Record<string, unknown> | undefined;
  if (!h || !HEADS.includes(h.start as string) || !HEADS.includes(h.end as string)) e.push(`${path}.props.heads : { start, end } attendu`);
  const pts = (v: unknown) => Array.isArray(v) && v.every(q => Array.isArray(q) && q.length === 2 && q.every(n => typeof n === "number" && Number.isFinite(n)));
  if (!pts(p.points)) e.push(`${path}.props.points : liste de points [x, y] attendue`);
  if (p.waypoints !== undefined && !pts(p.waypoints)) e.push(`${path}.props.waypoints : liste de points [x, y] attendue`);
  if (p.label !== undefined && typeof p.label !== "string") e.push(`${path}.props.label : texte attendu`);
  if (p.labelT !== undefined && (typeof p.labelT !== "number" || p.labelT < 0 || p.labelT > 1)) e.push(`${path}.props.labelT : nombre entre 0 et 1 attendu`);
  if (p.bus !== undefined && !Number.isInteger(p.bus)) e.push(`${path}.props.bus : entier attendu`);
  const nd = p.nudge as Record<string, unknown> | undefined, pair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(n => typeof n === "number" && Number.isFinite(n));
  if (nd !== undefined && (typeof nd !== "object" || nd === null || Object.entries(nd).some(([k, v]) => !["bus", "label"].includes(k) || !pair(v)))) e.push(`${path}.props.nudge : { bus?, label? } de couples de nombres attendu`);
  for (const k of ["stroke", "textColor"]) { const v = o.style[k]; if (v !== undefined && !COLOR.test(String(v))) e.push(`${path}.style.${k} : couleur #rrggbb attendue`); }
  const sw = o.style.strokeWidth;
  if (sw !== undefined && (typeof sw !== "number" || sw <= 0 || sw > 20)) e.push(`${path}.style.strokeWidth : nombre attendu`);
  if (o.style.dash !== undefined && !["solid", "dashed", "dotted"].includes(o.style.dash as string)) e.push(`${path}.style.dash : trait inconnu`);
  const ct = p.ctrl as unknown;
  if (ct !== undefined && !(Array.isArray(ct) && ct.length === 2 && ct.every(q => Array.isArray(q) && q.length === 2 && q.every(v => typeof v === "number" && Number.isFinite(v))))) e.push(`${path}.props.ctrl : deux décalages [x, y] attendus`);
  if (p.corners !== undefined && p.corners !== "round" && p.corners !== "smooth") e.push(`${path}.props.corners : "round" ou "smooth" attendu`);
  return e;
}

/** Courbure par défaut de deux transitions opposées (A→B et B→A), pour qu'elles ne se superposent pas (mm). */
export const OPPOSED_BEND = 6;

/**
 * Nouvelle transition entre deux états (ou d'un état vers lui-même : boucle). Si la transition inverse existe et
 * est droite, les deux sont courbées en sens opposés (même `bend`, sens de parcours inverse).
 */
export function createTransition(doc: SpecDocument, id: Id, page: Id, from: Id, to: Id, label?: string): SpecObject {
  const loop = from === to;
  const reverse = loop ? undefined : Object.values(doc.objects).find(o => {
    if (o.type !== "connector") return false;
    const c = connectorProps(o);
    return "angle" in c.from && "angle" in c.to && c.from.obj === to && c.to.obj === from;
  });
  if (reverse && !connectorProps(reverse).bend) {
    reverse.props = { ...reverse.props, bend: OPPOSED_BEND };
    relayoutConnector(doc, reverse);
  }
  const c = createConnector(doc, id, page, { obj: from, angle: null }, { obj: to, angle: null }, { route: "arc", bend: loop ? freeLoopAngle(doc, from) : reverse ? OPPOSED_BEND : 0 });
  if (label) { c.props = { ...c.props, label }; relayoutConnector(doc, c); }
  return c;
}

/**
 * Angle de la boucle d'un état : la direction (au pas de 45°, le haut d'abord) la plus éloignée des autres
 * transitions de cet état, pour que la boucle ne recouvre pas une flèche.
 */
export function freeLoopAngle(doc: SpecDocument, stateId: Id): number {
  const s = doc.objects[stateId];
  if (!s) return -90;
  const c = circleOf(s), used: number[] = [];
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector") continue;
    const p = connectorProps(o);
    if (!("angle" in p.from) || !("angle" in p.to)) continue;
    const other = p.from.obj === stateId ? p.to.obj : p.to.obj === stateId ? p.from.obj : null;
    if (!other || other === stateId) continue;
    const t = doc.objects[other];
    if (t) { const k = circleOf(t); used.push((Math.atan2(k.cy - c.cy, k.cx - c.cx) * 180) / Math.PI); }
  }
  if (!used.length) return -90;
  const dist = (a: number, b: number) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };
  let best = -90, bestD = -1;
  for (const a of [-90, 90, 0, 180, -45, -135, 45, 135]) {
    const d = Math.min(...used.map(u => dist(a, u)));
    if (d > bestD + 1e-9) { bestD = d; best = a; }
  }
  return best;
}
