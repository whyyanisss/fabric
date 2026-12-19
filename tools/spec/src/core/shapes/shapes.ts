import { textScale } from "../text/styles.ts";
import type { SpecObject } from "../model/types.ts";
import type { Align, RtDoc } from "../text/richtext.ts";
import { validateRichText } from "../text/richtext.ts";

/**
 * Formes géométriques et annotations (objets de type `shape`).
 *
 * - `props.shape` : nature de la forme ; `props.label` : texte riche facultatif (étiquette) ; `props.from` : coin de
 *   départ d'un trait (le trait va du coin `from` au coin opposé de la boîte, ce qui fixe le sens des flèches) ;
 *   `props.heads` : extrémités d'un trait.
 * - `style` : apparence (couleurs #rrggbb ou null = aucune, épaisseur en mm, trait, arrondi, opacités).
 *
 * Les TRACÉS sont produits ici, en mm et en coordonnées locales (origine = coin haut-gauche de l'objet), sous forme
 * de chemins SVG limités à M/L/C/Z : l'écran et le PDF dessinent exactement les mêmes chemins. Les pointes de
 * flèches sont des triangles réels (pas de marqueurs SVG), pour la même raison.
 */

export type ShapeKind = "rect" | "ellipse" | "diamond" | "line" | "zone" | "container" | "separator" | "note";
export const SHAPE_KINDS: ShapeKind[] = ["rect", "ellipse", "diamond", "line", "zone", "container", "separator", "note"];

export type Dash = "solid" | "dashed" | "dotted";
export type Head = "none" | "arrow" | "open" | "dot" | "circle" | "diamond" | "diamondOpen" | "tee";
export const HEAD_LABELS: [Head, string][] = [
  ["none", "Aucune"], ["arrow", "Flèche pleine"], ["open", "Flèche ouverte"], ["dot", "Point"],
  ["circle", "Rond vide"], ["diamond", "Losange plein"], ["diamondOpen", "Losange vide"], ["tee", "Barre ⊣"]
];
export const HEAD_KINDS = HEAD_LABELS.map(([k]) => k);
export type Corner = "tl" | "tr" | "bl" | "br";

export interface ShapeStyle {
  fill: string | null;
  fillOpacity: number;
  stroke: string | null;
  strokeWidth: number;
  dash: Dash;
  radius: number;
  opacity: number;
  /** Couleur du texte de l'étiquette (null = couleur des styles de texte). */
  textColor: string | null;
}

export interface ShapeProps {
  shape: ShapeKind;
  label?: RtDoc;
  from?: Corner;
  heads?: { start: Head; end: Head };
}

/** Épaisseurs proposées (mm) : série normalisée du dessin technique. */
export const STROKE_WIDTHS = [0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4];

const BASE: ShapeStyle = { fill: "#FFFFFF", fillOpacity: 1, stroke: "#1F2937", strokeWidth: 0.35, dash: "solid", radius: 0, opacity: 1, textColor: null };

export const DEFAULT_STYLES: Record<ShapeKind, ShapeStyle> = {
  rect: { ...BASE },
  ellipse: { ...BASE },
  diamond: { ...BASE },
  line: { ...BASE, fill: null },
  zone: { ...BASE, fill: "#1D4ED8", fillOpacity: 0.07, stroke: "#1D4ED8", strokeWidth: 0.25, dash: "dashed", radius: 1 },
  container: { ...BASE, fill: "#FFFFFF", fillOpacity: 0, stroke: "#64748B", strokeWidth: 0.35, textColor: "#FFFFFF" },
  separator: { ...BASE, fill: null, stroke: "#CDD2D9", strokeWidth: 0.35 },
  note: { ...BASE, fill: "#FEF3C7", stroke: "#D97706", strokeWidth: 0.25 }
};

export const KIND_LABEL: Record<ShapeKind, string> = {
  rect: "Rectangle", ellipse: "Ellipse", diamond: "Losange", line: "Trait", zone: "Zone colorée",
  container: "Conteneur", separator: "Séparateur", note: "Note"
};

/** Taille par défaut (clic sans glisser), en mm. */
export const DEFAULT_SIZE: Record<ShapeKind, { w: number; h: number }> = {
  rect: { w: 40, h: 24 }, ellipse: { w: 40, h: 24 }, diamond: { w: 36, h: 24 }, line: { w: 40, h: 0 },
  zone: { w: 80, h: 50 }, container: { w: 90, h: 60 }, separator: { w: 120, h: 0 }, note: { w: 50, h: 30 }
};

/** Hauteur du bandeau de titre d'un conteneur (mm). */
export const CONTAINER_HEADER = 6;

export const shapeProps = (o: SpecObject): ShapeProps => o.props as unknown as ShapeProps;

/** Style complet : valeurs par défaut de la forme, puis réglages de l'objet. */
export function shapeStyle(o: SpecObject): ShapeStyle {
  return { ...DEFAULT_STYLES[shapeProps(o).shape] ?? BASE, ...(o.style as Partial<ShapeStyle>) };
}

export const isLinear = (k: ShapeKind) => k === "line" || k === "separator";

/* ---------- Traits : extrémités ---------- */

export interface Point { x: number; y: number }

/** Extrémités locales d'un trait. */
export function lineEnds(o: { w: number; h: number; props: Record<string, unknown> }): [Point, Point] {
  const from = ((o.props as unknown as ShapeProps).from ?? "tl") as Corner;
  const c: Record<Corner, Point> = { tl: { x: 0, y: 0 }, tr: { x: o.w, y: 0 }, bl: { x: 0, y: o.h }, br: { x: o.w, y: o.h } };
  const opp: Record<Corner, Corner> = { tl: "br", br: "tl", tr: "bl", bl: "tr" };
  return [c[from], c[opp[from]]];
}

/** Boîte et coin de départ d'un trait passant par deux points (repère de la page). */
export function lineFromPoints(a: Point, b: Point): { x: number; y: number; w: number; h: number; from: Corner } {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  const from: Corner = `${a.y <= b.y ? "t" : "b"}${a.x <= b.x ? "l" : "r"}` as Corner;
  return { x, y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), from };
}

/** Contrainte Maj : angle multiple de 45°, longueur conservée. */
export function snapAngle45(a: Point, b: Point): Point {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: a.x + len * Math.cos(ang), y: a.y + len * Math.sin(ang) };
}

/* ---------- Tracés ---------- */

export interface ScenePath {
  /** Chemin SVG (M, L, C, Z uniquement), mm, coordonnées locales. */
  d: string;
  fill: string | null;
  fillOpacity: number;
  stroke: string | null;
  width: number;
  /** Motif de trait en mm (null = plein). */
  dash: number[] | null;
  cap: "butt" | "round";
  opacity: number;
  /** Marqueur de port : montré à l'écran au survol seulement, jamais exporté. */
  role?: "port";
}

const f = (n: number) => +n.toFixed(3);

/** Recul du trait sous une pointe : base d'une flèche pleine, bord d'un rond ou d'un losange (rien sinon). */
export function headTrim(kind: Head | undefined, L: number, sw: number): number {
  if (kind === "arrow") return L * 0.9;
  if (kind === "diamond" || kind === "diamondOpen") return L * 1.4;
  if (kind === "circle") return 2 * Math.max(0.7, sw * 2.2, L * 0.3);
  return 0;
}

/**
 * Pointe d'extrémité (fils et flèches-formes) : pointe en `tip`, direction d'arrivée (dx, dy) unitaire, longueur L.
 * `mk` fabrique un tracé au style du trait (couleur, épaisseur) en remplaçant les champs donnés.
 */
export function headPaths(tip: { x: number; y: number }, dx: number, dy: number, kind: Head | undefined, L: number, sw: number, color: string,
  mk: (d: string, extra: Partial<ScenePath>) => ScenePath): ScenePath[] {
  if (!kind || kind === "none") return [];
  const bx = tip.x - dx * L, by = tip.y - dy * L, nx = -dy * L * 0.38, ny = dx * L * 0.38;
  switch (kind) {
    case "dot": { const r = Math.max(0.6, sw * 2); return [mk(ellipsePath(2 * r, 2 * r, tip.x - r, tip.y - r), { fill: color })]; }
    case "circle": { const r = Math.max(0.7, sw * 2.2, L * 0.3); return [mk(ellipsePath(2 * r, 2 * r, tip.x - dx * r - r, tip.y - dy * r - r), { fill: "#FFFFFF" })]; }
    case "open": return [mk(`M${f(bx + nx)} ${f(by + ny)}L${f(tip.x)} ${f(tip.y)}L${f(bx - nx)} ${f(by - ny)}`, { fill: null })];
    case "tee": {
      // Barre un peu en retrait de la pointe : sur un bord d'objet, elle resterait sinon confondue avec lui.
      const k = 1.25, tx = tip.x - dx * L * 0.4, ty = tip.y - dy * L * 0.4;
      return [mk(`M${f(tx + nx * k)} ${f(ty + ny * k)}L${f(tx - nx * k)} ${f(ty - ny * k)}`, { fill: null })];
    }
    case "diamond": case "diamondOpen": {
      const mx = tip.x - dx * L * 0.7, my = tip.y - dy * L * 0.7, ex = tip.x - dx * L * 1.4, ey = tip.y - dy * L * 1.4, k = 0.85;
      const d = `M${f(tip.x)} ${f(tip.y)}L${f(mx + nx * k)} ${f(my + ny * k)}L${f(ex)} ${f(ey)}L${f(mx - nx * k)} ${f(my - ny * k)}Z`;
      return [mk(d, kind === "diamond" ? { fill: color } : { fill: "#FFFFFF" })];
    }
    default: return [mk(`M${f(tip.x)} ${f(tip.y)}L${f(bx + nx)} ${f(by + ny)}L${f(bx - nx)} ${f(by - ny)}Z`, { fill: color, stroke: null })];
  }
}
const K = 0.5522847498; // approximation d'un quart de cercle par une courbe de Bézier cubique

export function rectPath(x: number, y: number, w: number, h: number, r: number): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (r < 1e-6) return `M${f(x)} ${f(y)}L${f(x + w)} ${f(y)}L${f(x + w)} ${f(y + h)}L${f(x)} ${f(y + h)}Z`;
  const c = r * (1 - K);
  return `M${f(x + r)} ${f(y)}L${f(x + w - r)} ${f(y)}C${f(x + w - c)} ${f(y)} ${f(x + w)} ${f(y + c)} ${f(x + w)} ${f(y + r)}`
    + `L${f(x + w)} ${f(y + h - r)}C${f(x + w)} ${f(y + h - c)} ${f(x + w - c)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)}`
    + `L${f(x + r)} ${f(y + h)}C${f(x + c)} ${f(y + h)} ${f(x)} ${f(y + h - c)} ${f(x)} ${f(y + h - r)}`
    + `L${f(x)} ${f(y + r)}C${f(x)} ${f(y + c)} ${f(x + c)} ${f(y)} ${f(x + r)} ${f(y)}Z`;
}

/** Ellipse inscrite dans la boîte (x, y, w, h), en quatre arcs de Bézier. */
export function ellipsePath(w: number, h: number, x = 0, y = 0): string {
  const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry, kx = rx * K, ky = ry * K, r = x + w, b = y + h;
  return `M${f(cx)} ${f(y)}C${f(cx + kx)} ${f(y)} ${f(r)} ${f(cy - ky)} ${f(r)} ${f(cy)}`
    + `C${f(r)} ${f(cy + ky)} ${f(cx + kx)} ${f(b)} ${f(cx)} ${f(b)}`
    + `C${f(cx - kx)} ${f(b)} ${f(x)} ${f(cy + ky)} ${f(x)} ${f(cy)}`
    + `C${f(x)} ${f(cy - ky)} ${f(cx - kx)} ${f(y)} ${f(cx)} ${f(y)}Z`;
}

export function dashPattern(dash: Dash, sw: number): number[] | null {
  if (dash === "dashed") return [Math.max(1.5, 6 * sw), Math.max(1, 3 * sw)];
  if (dash === "dotted") return [0.001, Math.max(0.8, 2.5 * sw)];
  return null;
}

/** Longueur d'une pointe de flèche (mm) selon l'épaisseur du trait. */
export const headLength = (sw: number) => Math.max(2.2, 6 * sw);

/** Tracés d'une forme (coordonnées locales). */
export function shapePaths(o: { w: number; h: number; props: Record<string, unknown>; style: Record<string, unknown> }): ScenePath[] {
  const p = o.props as unknown as ShapeProps, s = { ...DEFAULT_STYLES[p.shape] ?? BASE, ...(o.style as Partial<ShapeStyle>) };
  const { w, h } = o;
  const base = (d: string, extra: Partial<ScenePath> = {}): ScenePath => ({
    d, fill: s.fill, fillOpacity: s.fillOpacity, stroke: s.stroke, width: s.strokeWidth,
    dash: dashPattern(s.dash, s.strokeWidth), cap: s.dash === "dotted" ? "round" : "butt", opacity: s.opacity, ...extra
  });
  switch (p.shape) {
    case "rect":
    case "zone":
      return [base(rectPath(0, 0, w, h, s.radius))];
    case "ellipse":
      return [base(ellipsePath(w, h))];
    case "diamond":
      return [base(`M${f(w / 2)} 0L${f(w)} ${f(h / 2)}L${f(w / 2)} ${f(h)}L0 ${f(h / 2)}Z`)];
    case "note": {
      const c = Math.min(6, w / 4, h / 4);
      return [
        base(`M0 0L${f(w - c)} 0L${f(w)} ${f(c)}L${f(w)} ${f(h)}L0 ${f(h)}Z`),
        base(`M${f(w - c)} 0L${f(w - c)} ${f(c)}L${f(w)} ${f(c)}Z`, { fill: s.stroke, fillOpacity: 0.25 })
      ];
    }
    case "container": {
      const hh = Math.min(CONTAINER_HEADER * textScale(o), h); // le bandeau grandit avec son texte
      return [
        base(rectPath(0, 0, w, h, s.radius)),
        base(rectPath(0, 0, w, hh, 0), { fill: s.stroke, fillOpacity: 1 })
      ];
    }
    case "separator":
      return [base(`M0 ${f(h / 2)}L${f(w)} ${f(h / 2)}`, { fill: null })];
    case "line": {
      const [a, b] = lineEnds(o);
      const heads = p.heads ?? { start: "none", end: "none" };
      const out: ScenePath[] = [];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) return [base(`M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}`, { fill: null })];
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      const L = Math.min(headLength(s.strokeWidth), len / 2);
      // Le trait s'arrête à la base d'une pointe pleine, ou au bord d'un rond ou d'un losange.
      const Ls = L * ((s as { headScale?: number }).headScale ?? 1);
      const trimA = headTrim(heads.start, Ls, s.strokeWidth), trimB = headTrim(heads.end, Ls, s.strokeWidth);
      out.push(base(`M${f(a.x + ux * trimA)} ${f(a.y + uy * trimA)}L${f(b.x - ux * trimB)} ${f(b.y - uy * trimB)}`, { fill: null }));
      const mk = (d: string, extra: Partial<ScenePath>) => base(d, { fillOpacity: 1, dash: null, ...extra });
      out.push(...headPaths(b, ux, uy, heads.end, Ls, s.strokeWidth, s.stroke!, mk));
      out.push(...headPaths(a, -ux, -uy, heads.start, Ls, s.strokeWidth, s.stroke!, mk));
      return out;
    }
  }
  return [];
}

/* ---------- Étiquette ---------- */

export interface LabelFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  valign: "top" | "middle";
  align: Align;
}

/** Zone de l'étiquette (coordonnées locales) : rectangle inscrit, bandeau du conteneur, intérieur de la note. */
export function labelFrame(o: { w: number; h: number; props: Record<string, unknown>; style?: Record<string, unknown> }): LabelFrame | null {
  const k = (o.props as unknown as ShapeProps).shape, { w, h } = o, pad = 2;
  switch (k) {
    case "rect":
    case "zone":
      return { x: pad, y: pad, w: Math.max(4, w - 2 * pad), h: Math.max(0, h - 2 * pad), valign: "middle", align: "center" };
    case "ellipse": {
      const iw = w * Math.SQRT1_2, ih = h * Math.SQRT1_2;
      return { x: (w - iw) / 2, y: (h - ih) / 2, w: Math.max(4, iw), h: ih, valign: "middle", align: "center" };
    }
    case "diamond":
      return { x: w / 4, y: h / 4, w: Math.max(4, w / 2), h: h / 2, valign: "middle", align: "center" };
    case "container":
      return { x: pad, y: 0, w: Math.max(4, w - 2 * pad), h: Math.min(CONTAINER_HEADER * textScale({ style: o.style ?? {} }), h), valign: "middle", align: "left" };
    case "note":
      return { x: 3, y: 3, w: Math.max(4, w - 6 - Math.min(6, w / 4)), h: Math.max(0, h - 6), valign: "top", align: "left" };
    default:
      return null;
  }
}

/* ---------- Validation ---------- */

const COLOR = /^#[0-9a-fA-F]{6}$/;

export function validateShape(o: { props: Record<string, unknown>; style: Record<string, unknown> }, path: string): string[] {
  const errors: string[] = [];
  const p = o.props, s = o.style;
  if (!SHAPE_KINDS.includes(p.shape as ShapeKind)) errors.push(`${path}.props.shape : forme inconnue "${String(p.shape)}"`);
  if (p.label !== undefined) errors.push(...validateRichText(p.label, `${path}.props.label`));
  if (p.from !== undefined && !["tl", "tr", "bl", "br"].includes(p.from as string)) errors.push(`${path}.props.from : coin inconnu`);
  if (p.heads !== undefined) {
    const h = p.heads as Record<string, unknown>;
    for (const k of ["start", "end"]) if (!HEAD_KINDS.includes(h?.[k] as Head)) errors.push(`${path}.props.heads.${k} : extrémité inconnue`);
  }
  for (const k of ["fill", "stroke", "textColor"]) {
    const v = s[k];
    if (v !== undefined && v !== null && !COLOR.test(String(v))) errors.push(`${path}.style.${k} : couleur #rrggbb ou null attendue`);
  }
  for (const [k, lo, hi] of [["strokeWidth", 0, 20], ["radius", 0, 1000], ["opacity", 0, 1], ["fillOpacity", 0, 1]] as const) {
    const v = s[k];
    if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi)) errors.push(`${path}.style.${k} : nombre entre ${lo} et ${hi} attendu`);
  }
  if (s.dash !== undefined && !["solid", "dashed", "dotted"].includes(s.dash as string)) errors.push(`${path}.style.dash : trait inconnu`);
  return errors;
}
