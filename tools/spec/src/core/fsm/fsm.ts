import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM, textScale } from "../text/styles.ts";
import { ellipsePath, type ScenePath } from "../shapes/shapes.ts";

/**
 * Machines à états (jalon J7) : états et transitions.
 *
 * - Un ÉTAT (`type: "state"`) est un cercle portant son nom en gras. L'état initial (et l'état final) est un
 *   DOUBLE cercle. Les sorties de Moore sont écrites À L'EXTÉRIEUR de la bulle, contre elle, dans la direction
 *   choisie (`outAt`) : seules les sorties actives dans l'état sont notées, une par ligne.
 * - Une TRANSITION est une connexion (`connector`) dont les extrémités s'accrochent à un état par un ANGLE sur son
 *   cercle (`{obj, angle}`, `angle: null` = automatique, face à l'autre état). Son tracé est un ARC dont la
 *   courbure (`bend`, mm) se règle à la souris ; une transition d'un état vers lui-même est une BOUCLE.
 *   Le routage est fait dans `connectors.ts` (`arcRoute`), qui appelle les fonctions géométriques d'ici.
 */

export interface StateProps {
  name: string;
  initial?: boolean;
  final?: boolean;
  /** Sorties de Moore actives dans l'état, une par ligne (ex. « busy
load »). */
  outputs?: string;
  /** Côté où sont écrites les sorties : angle en degrés (0 = droite, 90 = bas) ; absent = automatique. */
  outAt?: number;
  /** Côté calculé quand `outAt` est absent (automatique, voir `outputs.ts`). */
  outAuto?: number;
}

/** Directions proposées pour les sorties (panneau). */
export const OUTPUT_SIDES: { deg: number; label: string }[] = [
  { deg: -90, label: "Haut" }, { deg: -45, label: "Haut droite" }, { deg: 0, label: "Droite" }, { deg: 45, label: "Bas droite" },
  { deg: 90, label: "Bas" }, { deg: 135, label: "Bas gauche" }, { deg: 180, label: "Gauche" }, { deg: -135, label: "Haut gauche" }
];
export const DEFAULT_OUT_AT = 45;
/** Écart entre la bulle et ses sorties (mm). */
const OUT_GAP = 1.2;

/** Lignes de sorties (lignes vides et espaces superflus retirés). */
export const outputLines = (p: StateProps): string[] => (p.outputs ?? "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);

export interface StateStyle {
  fill: string;
  stroke: string;
  textColor: string;
}

export const DEFAULT_STATE_STYLE: StateStyle = { fill: "#FFFFFF", stroke: "#1F2937", textColor: "#111827" };
/** Diamètre par défaut (mm) : petite bulle, les sorties sont écrites dehors. */
export const STATE_D = 10;
const STROKE = 0.5;
const NAME_FONT: FontKey = "sans-semibold", OUT_FONT: FontKey = "mono-regular";
const NAME_SIZE = 9 * PT_MM, OUT_SIZE = 7 * PT_MM;
const OUT_LINE = OUT_SIZE * 1.25;

const COLOR = /^#[0-9a-fA-F]{6}$/;

export const stateProps = (o: { props: Record<string, unknown> }): StateProps => o.props as unknown as StateProps;
export function stateStyle(o: { style: Record<string, unknown> }): StateStyle {
  return { ...DEFAULT_STATE_STYLE, ...(o.style as Partial<StateStyle>) };
}

/* ---------- Géométrie ---------- */

/** Centre et rayon d'un état (page). */
export const circleOf = (o: { x: number; y: number; w: number; h: number }) => ({ cx: o.x + o.w / 2, cy: o.y + o.h / 2, r: Math.min(o.w, o.h) / 2 });

/** Point du cercle à un angle (degrés, 0 = droite, sens horaire à l'écran). */
export function onCircle(o: { x: number; y: number; w: number; h: number }, deg: number): { x: number; y: number; nx: number; ny: number } {
  const { cx, cy, r } = circleOf(o), a = (deg * Math.PI) / 180, nx = Math.cos(a), ny = Math.sin(a);
  return { x: cx + r * nx, y: cy + r * ny, nx, ny };
}

/** Angle (degrés) du point (x, y) vu du centre de l'état, arrondi à `step`. */
export function angleTo(o: { x: number; y: number; w: number; h: number }, x: number, y: number, step = 15): number {
  const { cx, cy } = circleOf(o);
  const a = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  return ((Math.round(a / step) * step) % 360 + 360) % 360;
}

type Pt = { x: number; y: number };
const unit = (dx: number, dy: number) => { const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };

/**
 * Arc entre deux points (ou deux états) : cubique équivalente à la quadratique dont le milieu est décalé de `bend`
 * mm perpendiculairement à la corde (vers la gauche du sens de parcours). Les extrémités automatiques sont prises
 * sur les cercles, dans la direction du point de contrôle : la flèche arrive « droit » sur l'état.
 */
export function arcPoints(a: { p: Pt | null; c: { cx: number; cy: number; r: number } | null }, b: { p: Pt | null; c: { cx: number; cy: number; r: number } | null }, bend: number): Pt[] {
  const ca = a.p ?? { x: a.c!.cx, y: a.c!.cy }, cb = b.p ?? { x: b.c!.cx, y: b.c!.cy };
  const d = unit(cb.x - ca.x, cb.y - ca.y), n = { x: -d.y, y: d.x };
  const ctrl = (p: Pt, q: Pt) => ({ x: (p.x + q.x) / 2 + n.x * 2 * bend, y: (p.y + q.y) / 2 + n.y * 2 * bend });
  const q0 = ctrl(ca, cb);
  const ends = (side: typeof a, q: Pt): Pt => {
    if (side.p) return side.p;
    const u = unit(q.x - side.c!.cx, q.y - side.c!.cy);
    return { x: side.c!.cx + side.c!.r * u.x, y: side.c!.cy + side.c!.r * u.y };
  };
  const A = ends(a, q0), B = ends(b, q0);
  const Q = ctrl(A, B);
  return [A, { x: A.x + (2 / 3) * (Q.x - A.x), y: A.y + (2 / 3) * (Q.y - A.y) }, { x: B.x + (2 / 3) * (Q.x - B.x), y: B.y + (2 / 3) * (Q.y - B.y) }, B];
}

/** Boucle sur un état, centrée sur l'angle `deg` (par défaut en haut) : départ et arrivée à ±28° de part et d'autre. */
export function loopPoints(o: { x: number; y: number; w: number; h: number }, deg = -90): Pt[] {
  const { r } = circleOf(o), spread = 28;
  const A = onCircle(o, deg - spread), B = onCircle(o, deg + spread);
  const k = Math.max(10, r * 1.5);
  return [{ x: A.x, y: A.y }, { x: A.x + A.nx * k, y: A.y + A.ny * k }, { x: B.x + B.nx * k, y: B.y + B.ny * k }, { x: B.x, y: B.y }];
}

/* ---------- Taille ---------- */

const width = (fonts: FontSet, key: FontKey, size: number, t: string) => (fonts[key].advance(t) / fonts[key].unitsPerEm) * size;

/** Diamètre minimal : le nom tient dans le cercle (multiple de 5 mm, au moins 10). Les sorties sont dehors. */
export function stateMinD(o: { props: Record<string, unknown>; style?: Record<string, unknown> }, fonts: FontSet): number {
  const name = width(fonts, NAME_FONT, NAME_SIZE * textScale({ style: o.style ?? {} }), stateProps(o).name || "");
  return Math.ceil(Math.max(STATE_D, name + 3) / 5) * 5;
}

/** Agrandit l'état si son nom ne tient plus (jamais de rétrécissement). */
export function fitState(o: SpecObject, fonts: FontSet): void {
  const d = stateMinD(o, fonts);
  if (o.w < d - 1e-6 || o.h < d - 1e-6) {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, nd = Math.max(d, o.w, o.h);
    o.w = o.h = nd;
    o.x = cx - nd / 2; o.y = cy - nd / 2;
  }
}

/* ---------- Scène ---------- */

const base = (d: string, fill: string | null, stroke: string | null, width = STROKE): ScenePath =>
  ({ d, fill, fillOpacity: 1, stroke, width, dash: null, cap: "butt", opacity: 1 });

export function stateScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const p = stateProps(o), st = stateStyle(o), d = Math.min(o.w, o.h), r = d / 2, cx = o.w / 2, cy = o.h / 2;
  const paths: ScenePath[] = [base(ellipsePath(d, d, cx - r, cy - r), st.fill, st.stroke)];
  if (p.initial || p.final) {
    const g = Math.min(1.4, r * 0.15);
    paths.push(base(ellipsePath(d - 2 * g, d - 2 * g, cx - r + g, cy - r + g), null, st.stroke, 0.35));
  }
  const k = textScale(o), nameSize = NAME_SIZE * k, outSize = OUT_SIZE * k, outLine = OUT_LINE * k;
  const fragments: TextFragment[] = [];
  /** Fragment dont la ligne de base centre le texte verticalement sur `y` ; `x` est son bord gauche. */
  const text = (t: string, key: FontKey, size: number, x: number, y: number) => {
    const m = fonts[key];
    fragments.push({ text: t, font: key, size, color: st.textColor, x, y: y + ((m.ascent - m.descent) / 2 / m.unitsPerEm) * size * 0.84 });
  };
  const nameW = width(fonts, NAME_FONT, nameSize, p.name);
  text(p.name, NAME_FONT, nameSize, cx - nameW / 2, cy);
  // Sorties : bloc de lignes posé contre la bulle, du côté choisi, aligné vers elle.
  const lines = outputLines(p);
  if (lines.length) {
    const a = ((p.outAt ?? p.outAuto ?? DEFAULT_OUT_AT) * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
    const ax = cx + (r + OUT_GAP) * ux, ay = cy + (r + OUT_GAP) * uy;
    const ws = lines.map(l => width(fonts, OUT_FONT, outSize, l)), W = Math.max(...ws), H = lines.length * outLine;
    const align = ux > 0.3 ? "left" : ux < -0.3 ? "right" : "center";
    const top = uy > 0.3 ? ay : uy < -0.3 ? ay - H : ay - H / 2;
    const left = align === "left" ? ax : align === "right" ? ax - W : ax - W / 2;
    lines.forEach((l, i) => {
      const x = align === "left" ? left : align === "right" ? left + W - ws[i]! : left + (W - ws[i]!) / 2;
      text(l, OUT_FONT, outSize, x, top + (i + 0.5) * outLine);
    });
  }
  return { paths, fragments };
}

/* ---------- Création ---------- */

/** Prochain nom libre « S0 », « S1 »… parmi les états du document. */
export function nextStateName(doc: SpecDocument | null): string {
  const used = new Set<string>();
  if (doc) for (const o of Object.values(doc.objects)) if (o.type === "state") used.add(stateProps(o).name);
  let n = 0;
  while (used.has(`S${n}`)) n++;
  return `S${n}`;
}

/** Nouvel état centré en (cx, cy) ; le premier état d'une page est initial. */
export function createState(doc: SpecDocument | null, page: Id, cx: number, cy: number, fonts: FontSet, opts: { final?: boolean } = {}): SpecObject {
  const first = !doc || !Object.values(doc.objects).some(o => o.type === "state" && o.page === page);
  const props: StateProps = { name: nextStateName(doc), ...(first ? { initial: true } : {}), ...(opts.final ? { final: true } : {}) };
  const d = stateMinD({ props: props as unknown as Record<string, unknown> }, fonts);
  return {
    id: newId("o"), page, type: "state", x: cx - d / 2, y: cy - d / 2, w: d, h: d, rot: 0,
    locked: false, hidden: false, group: null, props: props as unknown as Record<string, unknown>, style: {}
  };
}

/** Sépare « condition / action » (la première barre oblique entourée d'espaces). */
export function splitTransition(label: string | undefined): { cond: string; action: string } {
  const s = label ?? "", i = s.indexOf(" / ");
  return i < 0 ? { cond: s, action: "" } : { cond: s.slice(0, i), action: s.slice(i + 3) };
}
export const joinTransition = (cond: string, action: string) => (action.trim() ? `${cond.trim()} / ${action.trim()}` : cond.trim());

/* ---------- Validation ---------- */

export function validateState(o: { props: Record<string, unknown>; style: Record<string, unknown>; w: number; h: number }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (typeof p.name !== "string") e.push(`${path}.props.name : texte attendu`);
  for (const k of ["initial", "final"]) if (p[k] !== undefined && typeof p[k] !== "boolean") e.push(`${path}.props.${k} : booléen attendu`);
  if (p.outputs !== undefined && typeof p.outputs !== "string") e.push(`${path}.props.outputs : texte attendu`);
  for (const k of ["outAt", "outAuto"]) if (p[k] !== undefined && (typeof p[k] !== "number" || !Number.isFinite(p[k]))) e.push(`${path}.props.${k} : angle attendu`);
  for (const k of ["fill", "stroke", "textColor"]) { const v = o.style[k]; if (v !== undefined && !COLOR.test(String(v))) e.push(`${path}.style.${k} : couleur #rrggbb attendue`); }
  return e;
}
