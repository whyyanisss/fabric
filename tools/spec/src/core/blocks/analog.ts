import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM, textScale } from "../text/styles.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import type { BlockProps, PortPlace, Side } from "./blocks.ts";

/**
 * Composants analogiques : un bloc dont le corps est un symbole de schéma. Chaque symbole est décrit droit, dans une
 * boîte en mm ; ses bornes sont sur le bord, à des multiples du pas, et restent sur la grille une fois tourné.
 * `turn` tourne le dessin et les bornes (quart de tour horaire), les textes restent horizontaux. `flip` inverse les
 * bornes : entrées − et + d'un amplificateur, miroir du dessin pour les autres.
 */

/** `tag` : nom écrit à côté de la borne (alimentations d'un amplificateur). */
interface Pin { name: string; x: number; y: number; side: Side; tag?: string }
interface Symbol_ {
  w: number;
  h: number;
  /** Dans l'ordre des ports du bloc. */
  pins: Pin[];
  /** Traits fins (M, L, C, Z uniquement, coordonnées absolues). */
  lines: string;
  /** Traits épais : armatures, grille et canal, base, barre d'alimentation. */
  bold?: string;
  /** Surfaces pleines (flèches). */
  fills?: string;
  /** Emprise du dessin sans les fils de sortie [x0, y0, x1, y1] : les textes se rangent autour. */
  core: [number, number, number, number];
  /** Place imposée du nom, symbole droit. */
  label?: [number, number];
  /** Signes + et − : écrits en texte, ils restent lisibles quand le symbole tourne. */
  signs?: [number, number, string][];
  /** Pattes d'alimentation (amplificateurs) : masquables. */
  supply?: string;
}

const pin = (name: string, x: number, y: number, side: Side, tag?: string): Pin => ({ name, x, y, side, ...(tag ? { tag } : {}) });
const two = (a = "1", b = "2"): Pin[] => [pin(a, 0, 5, "left"), pin(b, 10, 5, "right")];
const vert = (a: string, b: string): Pin[] => [pin(a, 5, 0, "top"), pin(b, 5, 10, "bottom")];

const K = 0.5523;
const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}C${cx - r} ${cy - r * K} ${cx - r * K} ${cy - r} ${cx} ${cy - r}C${cx + r * K} ${cy - r} ${cx + r} ${cy - r * K} ${cx + r} ${cy}`
  + `C${cx + r} ${cy + r * K} ${cx + r * K} ${cy + r} ${cx} ${cy + r}C${cx - r * K} ${cy + r} ${cx - r} ${cy + r * K} ${cx - r} ${cy}Z`;

/** Pointe de flèche pleine, d'extrémité (x, y), dirigée selon (dx, dy). */
function arrow(x: number, y: number, dx: number, dy: number, len = 2, half = 0.9): string {
  const n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n, bx = x - ux * len, by = y - uy * len;
  const f = (v: number) => +v.toFixed(2);
  return `M${f(x)} ${f(y)}L${f(bx - uy * half)} ${f(by + ux * half)}L${f(bx + uy * half)} ${f(by - ux * half)}Z`;
}

const DIODE = "M0 5L3.3 5M6.7 5L10 5M3.3 3.3L6.7 5L3.3 6.7Z";
const DIODE_BAR = "M6.7 3.3L6.7 6.7";
const DIODE_CORE: Symbol_["core"] = [3.3, 3.3, 6.7, 6.7];
const SOURCE = `M5 0L5 2M5 8L5 10${circle(5, 5, 3)}`;
const SOURCE_CORE: Symbol_["core"] = [2, 2, 8, 8];
// Transistors MOS : grille et canal épais, drain et source coudés, flèche sur la source.
const FET = "M0 5L2.5 5M3.4 3.25L5 3.25L5 0M3.4 6.75L5 6.75L5 10";
const FET_BOLD = "M2.5 3.25L2.5 6.75M3.4 2.5L3.4 7.5";
const BJT = "M0 5L2.75 5M2.75 4.2L5 2.5L5 0M2.75 5.8L5 7.5L5 10";
const BJT_BOLD = "M2.75 2.75L2.75 7.25";
const AMP = "M0 5L5 5M0 15L5 15M16 10L20 10M5 2.5L16 10L5 17.5Z";
const AMP_PINS = [pin("-", 0, 5, "left"), pin("+", 0, 15, "left"), pin("s", 20, 10, "right"), pin("VCC", 10, 0, "top", "VCC"), pin("VSS", 10, 20, "bottom", "VSS")];
const amp = (lines: string): Symbol_ => ({ w: 20, h: 20, pins: AMP_PINS, lines, supply: "M10 0L10 5.9M10 20L10 14.1", core: [5, 2.5, 16, 17.5], label: [13.5, 5], signs: [[6.8, 5, "−"], [6.8, 15, "+"]] });
/** Tension entre deux bornes ouvertes : flèche vers le +, signes et nom. `x` : colonne des bornes, `end` : bord câblé. */
const voltage = (x: number, end: number, side: Side, signX: number): Symbol_ => ({
  w: 10, h: 10, pins: [pin("+", end, 0, side), pin("-", end, 10, side)], core: [x, 1.3, x, 8.6],
  lines: `${circle(x, 0, 0.6)}${circle(x, 10, 0.6)}M${x + Math.sign(end - x) * 0.6} 0L${end} 0M${x + Math.sign(end - x) * 0.6} 10L${end} 10M${x} 8.6L${x} 2.4`,
  fills: arrow(x, 1.3, 0, -1, 1.4, 0.6), signs: [[signX, 2, "+"], [signX, 8.2, "−"]]
});
const mos = (top: string, bottom: string) => [pin("G", 0, 5, "left"), pin(top, 5, 0, "top"), pin(bottom, 5, 10, "bottom")];
const bjt = (top: string, bottom: string) => [pin("B", 0, 5, "left"), pin(top, 5, 0, "top"), pin(bottom, 5, 10, "bottom")];

export const ANALOG_SYMBOLS = {
  resistor: { w: 10, h: 10, pins: two(), core: [2, 3.8, 8, 6.2], lines: "M0 5L2 5L2.5 3.8L3.5 6.2L4.5 3.8L5.5 6.2L6.5 3.8L7.5 6.2L8 5L10 5" },
  capacitor: { w: 10, h: 10, pins: two(), core: [4.3, 2.8, 5.7, 7.2], lines: "M0 5L4.3 5M5.7 5L10 5", bold: "M4.3 2.8L4.3 7.2M5.7 2.8L5.7 7.2" },
  inductor: { w: 10, h: 10, pins: two(), core: [2, 3.7, 8, 5], lines: "M0 5L2 5C2 3.3 4 3.3 4 5C4 3.3 6 3.3 6 5C6 3.3 8 3.3 8 5L10 5" },
  diode: { w: 10, h: 10, pins: two("A", "K"), core: DIODE_CORE, lines: DIODE, bold: DIODE_BAR },
  zener: { w: 10, h: 10, pins: two("A", "K"), core: DIODE_CORE, lines: DIODE, bold: "M7.4 3.3L6.7 3.3L6.7 6.7L6 6.7" },
  led: { w: 10, h: 10, pins: two("A", "K"), core: [3.3, 1.9, 8.5, 6.7], lines: `${DIODE}M5.2 3.6L6.4 2.4M6.7 4.3L7.9 3.1`, bold: DIODE_BAR, fills: arrow(6.9, 1.9, 1, -1, 1, 0.45) + arrow(8.4, 2.6, 1, -1, 1, 0.45) },
  switch: { w: 10, h: 10, pins: two(), core: [2.6, 3, 7.4, 5.4], lines: `M0 5L2.6 5M7.4 5L10 5${circle(3, 5, 0.4)}${circle(7, 5, 0.4)}M3.4 4.7L7 3` },
  vdc: { w: 10, h: 10, pins: vert("+", "-"), core: SOURCE_CORE, lines: `${SOURCE}M4.1 3.7L5.9 3.7M5 2.8L5 4.6M4.1 6.5L5.9 6.5` },
  vac: { w: 10, h: 10, pins: vert("+", "-"), core: SOURCE_CORE, lines: `${SOURCE}M3.2 5C3.7 3.3 4.5 3.3 5 5C5.5 6.7 6.3 6.7 6.8 5` },
  isource: { w: 10, h: 10, pins: vert("+", "-"), core: SOURCE_CORE, lines: `${SOURCE}M5 6.9L5 4.3`, fills: arrow(5, 3, 0, -1, 1.5, 0.7) },
  ground: { w: 10, h: 10, pins: [pin("0", 5, 0, "top")], core: [2.5, 4, 7.5, 6.6], lines: "M5 0L5 4", bold: "M2.5 4L7.5 4M3.5 5.3L6.5 5.3M4.5 6.6L5.5 6.6" },
  vdd: { w: 10, h: 10, pins: [pin("v", 5, 10, "bottom")], core: [2.5, 5, 7.5, 5], lines: "M5 10L5 5", bold: "M2.5 5L7.5 5" },
  nmos: { w: 10, h: 10, pins: mos("D", "S"), core: [2.5, 2.5, 5, 7.5], lines: FET, bold: FET_BOLD, fills: arrow(4.7, 6.75, 1, 0, 1.2, 0.55) },
  pmos: { w: 10, h: 10, pins: mos("S", "D"), core: [2.5, 2.5, 5, 7.5], lines: FET, bold: FET_BOLD, fills: arrow(3.5, 3.25, -1, 0, 1.2, 0.55) },
  npn: { w: 10, h: 10, pins: bjt("C", "E"), core: [2.75, 2.5, 5, 7.5], lines: BJT, bold: BJT_BOLD, fills: arrow(4.7, 7.27, 4.5, 3.4, 1.3, 0.6) },
  pnp: { w: 10, h: 10, pins: bjt("E", "C"), core: [2.75, 2.5, 5, 7.5], lines: BJT, bold: BJT_BOLD, fills: arrow(3.15, 3.9, -4.5, 3.4, 1.3, 0.6) },
  terminal: { w: 10, h: 10, pins: [pin("1", 10, 5, "right")], core: [3.3, 4.3, 4.7, 5.7], lines: `${circle(4, 5, 0.7)}M4.7 5L10 5` },
  pad: { w: 10, h: 10, pins: [pin("1", 10, 5, "right")], core: [3.3, 4.3, 4.7, 5.7], lines: "M3.3 4.3L4.7 4.3L4.7 5.7L3.3 5.7ZM4.7 5L10 5" },
  vee: { w: 10, h: 10, pins: [pin("v", 5, 0, "top")], core: [3.4, 4, 6.6, 6], lines: "M5 0L5 6M3.4 4L5 6L6.6 4" },
  vin: voltage(5, 10, "right", 7.5),
  vout: voltage(5, 0, "left", 2.5),
  opamp: amp(AMP),
  comparator: amp(`${AMP}M9 11L10.5 11L10.5 9L12 9`)
} satisfies Record<string, Symbol_>;

export type AnalogKind = keyof typeof ANALOG_SYMBOLS;
export type Turn = 0 | 90 | 180 | 270;

export const isAnalogKind = (k: unknown): k is AnalogKind => typeof k === "string" && Object.hasOwn(ANALOG_SYMBOLS, k);

const NEXT_SIDE: Record<Side, Side> = { left: "top", top: "right", right: "bottom", bottom: "left" };

const MIRROR: Record<"x" | "y", Partial<Record<Side, Side>>> = { x: { left: "right", right: "left" }, y: { top: "bottom", bottom: "top" } };

/** Symbole inversé puis tourné : dimensions, bornes et transformation des points du dessin. */
function turned(p: Pick<BlockProps, "symbol" | "turn" | "flip" | "hideSupply">) {
  const s: Symbol_ = ANALOG_SYMBOLS[p.symbol!], turn = p.turn ?? 0;
  let { w, h } = s, pins = s.pins, signs = s.signs ?? [], map = (x: number, y: number): [number, number] => [x, y];
  if (p.flip && s.supply) {
    // Amplificateur : seules les deux entrées échangent leur place, les alimentations ne bougent pas.
    const at = (q: Pin, o: Pin): Pin => ({ ...q, x: o.x, y: o.y });
    pins = [at(pins[0]!, pins[1]!), at(pins[1]!, pins[0]!), ...pins.slice(2)];
    signs = [[signs[0]![0], signs[0]![1], signs[1]![2]], [signs[1]![0], signs[1]![1], signs[0]![2]]];
  } else if (p.flip) {
    // Miroir le long des bornes d'un dipôle debout, de gauche à droite sinon.
    const axis = pins.length === 2 && pins.every(q => q.side === "top" || q.side === "bottom") ? "y" : "x";
    map = axis === "x" ? (x, y) => [w0 - x, y] : (x, y) => [x, h0 - y];
    const w0 = s.w, h0 = s.h;
    pins = pins.map(q => { const [x, y] = map(q.x, q.y); return { ...q, x, y, side: MIRROR[axis][q.side] ?? q.side }; });
  }
  for (let t = 0; t < turn; t += 90) {
    const H = h, m = map;
    map = (x, y) => { const [a, b] = m(x, y); return [H - b, a]; };
    pins = pins.map(q => ({ ...q, x: H - q.y, y: q.x, side: NEXT_SIDE[q.side] }));
    [w, h] = [h, w];
  }
  const a = map(s.core[0], s.core[1]), b = map(s.core[2], s.core[3]);
  const core = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
  const supply = s.supply && !p.hideSupply ? s.supply : "";
  return { w, h, pins, map, core, signs, label: turn ? undefined : s.label, lines: s.lines + supply, bold: s.bold ?? "", fills: s.fills ?? "" };
}

/** Borne d'alimentation masquée : ni dessinée ni câblable. */
export const hiddenPin = (p: BlockProps, i: number): boolean => !!p.hideSupply && !!(ANALOG_SYMBOLS[p.symbol!] as Symbol_).pins[i]?.tag;

/** Taille du symbole (mm), orientation comprise. */
export function analogSize(p: BlockProps): { w: number; h: number } {
  const t = turned(p);
  return { w: t.w, h: t.h };
}

/** Bornes d'un symbole neuf, dans l'ordre : nom et côté. */
export const analogPins = (kind: AnalogKind): { name: string; side: Side }[] =>
  ANALOG_SYMBOLS[kind].pins.map(p => ({ name: p.name, side: p.side }));

export function analogPlaces(o: { w: number; h: number; props: Record<string, unknown> }): PortPlace[] {
  const p = o.props as unknown as BlockProps, t = turned(p), kx = o.w / t.w, ky = o.h / t.h;
  return p.ports.map((port, i) => {
    const q = t.pins[i];
    // Port ajouté à la main, au-delà des bornes du symbole : au milieu de son côté.
    const side = q?.side ?? port.side;
    const x = q ? q.x * kx : side === "left" ? 0 : side === "right" ? o.w : o.w / 2;
    const y = q ? q.y * ky : side === "top" ? 0 : side === "bottom" ? o.h : o.h / 2;
    return { port, x, y, nx: side === "left" ? -1 : side === "right" ? 1 : 0, ny: side === "top" ? -1 : side === "bottom" ? 1 : 0 };
  }).filter((_, i) => !hiddenPin(p, i));
}

/** Symboles de même famille, au choix dans le panneau : une seule entrée du catalogue pour les deux. */
export const SYMBOL_VARIANTS: { id: AnalogKind; label: string; title: string }[][] = [
  [{ id: "terminal", label: "Borne ronde", title: "v_in" }, { id: "pad", label: "Borne carrée", title: "X" }],
  [{ id: "vin", label: "Tension v_in (flèche vers le +)", title: "v_in" }, { id: "vout", label: "Tension v_out (miroir)", title: "v_out" }],
  [{ id: "vdd", label: "VDD (vers le haut)", title: "VDD" }, { id: "vee", label: "VEE (flèche vers le bas)", title: "V_EE" }]
];
export const symbolVariants = (kind: unknown) => SYMBOL_VARIANTS.find(g => g.some(v => v.id === kind));

/** Change le symbole en gardant l'orientation, la couleur et le nom (sauf s'il était celui du symbole d'origine). */
export function setSymbol(o: SpecObject, kind: AnalogKind): void {
  const p = o.props as unknown as BlockProps, group = symbolVariants(p.symbol);
  if (!p.symbol || !group || !group.some(v => v.id === kind) || kind === p.symbol) return;
  const from = group.find(v => v.id === p.symbol)!, to = group.find(v => v.id === kind)!;
  o.props = { ...o.props, symbol: kind, ...(p.title === from.title ? { title: to.title } : {}) };
  orientAnalog(o, ((p.turn ?? 0) as Turn), !!p.flip);
}

/** Quart de tour horaire autour du coin haut-gauche : la boîte pivote, les fils suivent les bornes. */
export function turnAnalog(o: SpecObject): void {
  const p = o.props as unknown as BlockProps;
  if (!p.symbol) return;
  const turn = (((p.turn ?? 0) + 90) % 360) as Turn;
  o.props = { ...o.props, turn, ports: p.ports.map(pt => ({ ...pt, side: NEXT_SIDE[pt.side] })) };
  [o.w, o.h] = [o.h, o.w];
}

/**
 * Place le composant dans une orientation donnée (sans le fixer : le redressement automatique garde la main).
 * Les bornes changent de côté, la boîte pivote si le quart de tour la couche ou la dresse.
 */
export function orientAnalog(o: SpecObject, turn: Turn, flip: boolean): void {
  const p = o.props as unknown as BlockProps;
  if (!p.symbol) return;
  const swap = (p.turn ?? 0) % 180 !== turn % 180;
  const { flip: _f, turn: _t, ...rest } = o.props, pins = turned({ ...p, turn, flip }).pins;
  o.props = { ...rest, ...(turn ? { turn } : {}), ...(flip ? { flip } : {}), ports: p.ports.map((pt, i) => ({ ...pt, side: pins[i]?.side ?? pt.side })) };
  if (swap) [o.w, o.h] = [o.h, o.w];
}

/** Fils branchés sur une borne d'alimentation masquée de l'un de ces composants. */
export function supplyWires(doc: SpecDocument, ids: Id[]): Id[] {
  const hidden = new Set(ids.flatMap(id => {
    const o = doc.objects[id], p = o?.props as unknown as BlockProps | undefined;
    return o?.type === "block" && p?.symbol ? p.ports.filter((_, i) => hiddenPin(p, i)).map(pt => `${id}/${pt.id}`) : [];
  }));
  const on = (e: unknown) => { const end = e as { obj?: Id; port?: Id }; return hidden.has(`${end.obj}/${end.port}`); };
  return Object.values(doc.objects).filter(o => o.type === "connector" && (on(o.props.from) || on(o.props.to))).map(o => o.id);
}

/** Inverse (ou rétablit) les bornes ; les fils suivent. */
export function flipAnalog(o: SpecObject): void {
  const p = o.props as unknown as BlockProps;
  if (!p.symbol) return;
  const { flip: _f, ...rest } = o.props, flip = !p.flip, pins = turned({ ...p, flip }).pins;
  o.props = { ...rest, ...(flip ? { flip } : {}), ports: p.ports.map((pt, i) => ({ ...pt, side: pins[i]?.side ?? pt.side })) };
}

/** Applique une transformation aux couples de coordonnées d'un tracé M/L/C/Z. */
export const mapPath = (d: string, map: (x: number, y: number) => [number, number]) =>
  d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => map(Number(x), Number(y)).map(v => +v.toFixed(3)).join(" "));

const path = (d: string, fill: string | null, stroke: string | null, extra: Partial<ScenePath> = {}): ScenePath =>
  ({ d, fill, fillOpacity: 1, stroke, width: 0.35, dash: null, cap: "round", opacity: 1, ...extra });

// Écriture des manuels : nom en italique (indice après « _ »), valeur en dessous.
const NAME_SIZE = 7.5 * PT_MM, INDEX_SIZE = 5.3 * PT_MM, VALUE_SIZE = 6.3 * PT_MM, TAG_SIZE = 5 * PT_MM, SIGN_SIZE = 9 * PT_MM;
const INK = "#111827";

/** « R3 » reste entier ; « V_out » → V avec « out » en indice. */
export function splitName(title: string): [string, string] {
  const m = /^([^_]+)_(.+)$/.exec(title);
  return m ? [m[1]!, m[2]!] : [title, ""];
}

export function analogScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const k = textScale(o);
  if (k === 1) return drawAnalog(o, fonts);
  // Le dessin suit la taille de la boîte : les textes placés sur une boîte réduite de k, puis agrandis de k, gardent leur place.
  const small = drawAnalog({ ...o, w: o.w / k, h: o.h / k }, fonts);
  return { paths: drawAnalog(o, fonts).paths, fragments: small.fragments.map(f => ({ ...f, x: f.x * k, y: f.y * k, size: f.size * k })) };
}

type Point = [number, number];

/**
 * Bornes et tensions étirées : les ronds, le carré et la pointe de flèche gardent leur taille ; seuls le trait de la
 * borne et la hampe de la flèche s'allongent. `map` : repère droit du symbole → boîte.
 */
function rigidEnds(kind: AnalogKind, map: (x: number, y: number) => Point): { lines: string; fills: string; core?: { x0: number; y0: number; x1: number; y1: number } } | null {
  const n = (v: number) => +v.toFixed(3), at = (p: Point) => `${n(p[0])} ${n(p[1])}`;
  /** Point à `d` mm de `a` en direction de `b`. */
  const go = (a: Point, b: Point, d: number): Point => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [a[0] + ((b[0] - a[0]) / l) * d, a[1] + ((b[1] - a[1]) / l) * d];
  };
  const ring = (c: Point, r: number) => circle(n(c[0]), n(c[1]), r);
  if (kind === "terminal" || kind === "pad") {
    const far = map(0, 5), end = map(10, 5), len = Math.hypot(end[0] - far[0], end[1] - far[1]);
    const c = go(far, end, Math.min(4, len / 2)), r = 0.7;
    const mark = kind === "terminal" ? ring(c, r) : `M${n(c[0] - r)} ${n(c[1] - r)}L${n(c[0] + r)} ${n(c[1] - r)}L${n(c[0] + r)} ${n(c[1] + r)}L${n(c[0] - r)} ${n(c[1] + r)}Z`;
    return { lines: `${mark}M${at(go(c, end, r))}L${at(end)}`, fills: "", core: { x0: c[0] - r, y0: c[1] - r, x1: c[0] + r, y1: c[1] + r } };
  }
  if (kind !== "vin" && kind !== "vout") return null;
  const end = kind === "vin" ? 10 : 0, r = 0.6;
  let lines = "";
  for (const y of [0, 10]) {
    const c = map(5, y), e = map(end, y);
    lines += `${ring(c, r)}M${at(go(c, e, r))}L${at(e)}`;
  }
  const tail = map(5, 8.6), tip = map(5, 1.3);
  const len = Math.hypot(tip[0] - tail[0], tip[1] - tail[1]) || 1;
  lines += `M${at(tail)}L${at(go(tip, tail, Math.min(1.1, len / 2)))}`;
  return { lines, fills: arrow(tip[0], tip[1], tip[0] - tail[0], tip[1] - tail[1], 1.4, 0.6) };
}

function drawAnalog(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const p = o.props as unknown as BlockProps, t = turned(p), kx = o.w / t.w, ky = o.h / t.h;
  const ink = typeof o.style.color === "string" ? o.style.color : INK;
  const map = (x: number, y: number): [number, number] => { const [a, b] = t.map(x, y); return [a * kx, b * ky]; };
  // Fond invisible : toute la boîte reste cliquable.
  const paths: ScenePath[] = [path(`M0 0L${o.w} 0L${o.w} ${o.h}L0 ${o.h}Z`, "#FFFFFF", null, { fillOpacity: 0 })];
  const rigid = rigidEnds(p.symbol!, map);
  paths.push(path(rigid?.lines ?? mapPath(t.lines, map), null, ink));
  if (t.bold) paths.push(path(mapPath(t.bold, map), null, ink, { width: 0.7 }));
  const fills = rigid ? rigid.fills : mapPath(t.fills, map);
  if (fills) paths.push(path(fills, ink, null));
  for (const pl of analogPlaces(o)) {
    paths.push(path(circle(+pl.x.toFixed(3), +pl.y.toFixed(3), 0.7), "#FFFFFF", ink, { width: 0.25, role: "port" }));
  }

  const fragments: TextFragment[] = [];
  const measure = (s: string, font: FontKey, size: number) => (fonts[font].advance(s) / fonts[font].unitsPerEm) * size;
  const text = (s: string, font: FontKey, size: number, x: number, y: number) => fragments.push({ text: s, font, size, color: ink, x, y });
  /** Nom avec indice ; `align` : 0 à droite de x, 0.5 centré sur x. */
  const name = (x: number, y: number, align: number) => {
    // Une alimentation se lit comme un mot (VDD), un composant comme une grandeur (R3, en italique).
    const supply = p.symbol === "vdd" && !p.title.includes("_");
    const [main, index] = supply ? [p.title, ""] : splitName(p.title);
    if (!main) return;
    const font: FontKey = supply ? "sans-semibold" : "sans-italic", size = supply ? VALUE_SIZE : NAME_SIZE;
    const mw = measure(main, font, size), x0 = x - (mw + (index ? measure(index, "sans-regular", INDEX_SIZE) + 0.2 : 0)) * align;
    text(main, font, size, x0, y);
    if (index) text(index, "sans-regular", INDEX_SIZE, x0 + mw + 0.2, y + 0.7);
  };
  const value = (x: number, y: number, align: number) => {
    if (p.subtitle) text(p.subtitle, "sans-regular", VALUE_SIZE, x - measure(p.subtitle, "sans-regular", VALUE_SIZE) * align, y);
  };

  for (const [sx, sy, sign] of t.signs) {
    const [x, y] = map(sx, sy);
    text(sign, "sans-regular", SIGN_SIZE, x - measure(sign, "sans-regular", SIGN_SIZE) / 2, y + SIGN_SIZE * 0.34);
  }

  // Noms des alimentations, à côté de leur borne.
  for (const q of t.pins) {
    if (!q.tag || p.hideSupply) continue;
    const w = measure(q.tag, "sans-regular", TAG_SIZE), x = q.x * kx, y = q.y * ky;
    const at = q.side === "top" ? [x + 0.6, y + 2.3] : q.side === "bottom" ? [x + 0.6, y - 0.7] : q.side === "left" ? [x + 0.5, y - 0.8] : [x - w - 0.5, y - 0.8];
    text(q.tag, "sans-regular", TAG_SIZE, at[0]!, at[1]!);
  }

  const c = rigid?.core ?? { x0: t.core.x0 * kx, y0: t.core.y0 * ky, x1: t.core.x1 * kx, y1: t.core.y1 * ky };
  if (p.symbol === "ground") return { paths, fragments };
  if (p.symbol === "vdd") name(o.w / 2, c.y0 - 1.2, 0.5);
  else if (p.symbol === "vee") {
    name(o.w / 2, c.y1 + 3.6, 0.5);
    value(o.w / 2, c.y1 + 6.8, 0.5);
  } else if (p.symbol === "pad" || p.symbol === "terminal" || p.symbol === "vin" || p.symbol === "vout") {
    // Borne ou tension : le nom est du côté opposé au fil.
    const side = t.pins[0]!.side, mx = (c.x0 + c.x1) / 2, my = (c.y0 + c.y1) / 2 + 1.1;
    if (side === "right") name(c.x0 - 1.2, my, 1);
    else if (side === "left") name(c.x1 + 1.2, my, 0);
    else name(mx, side === "top" ? c.y1 + 3.8 : c.y0 - 1.6, 0.5);
  } else if (t.label) name(t.label[0] * kx, t.label[1] * ky, 0);
  else if (t.pins.length === 2 && t.pins[0]!.side !== "top" && t.pins[0]!.side !== "bottom") {
    // Dipôle couché : nom au-dessus, valeur au-dessous.
    name((c.x0 + c.x1) / 2, c.y0 - 1, 0.5);
    value((c.x0 + c.x1) / 2, c.y1 + 2.7, 0.5);
  } else {
    // Dipôle debout ou composant à trois bornes : à droite du dessin, à gauche si une borne sort à droite.
    const left = t.pins.some(q => q.side === "right"), top = t.pins.filter(q => q.side === "top").map(q => q.x * kx);
    const x = left ? Math.min(c.x0, ...top) - 1 : Math.max(c.x1, ...top) + 1, y = (c.y0 + c.y1) / 2;
    name(x, p.subtitle ? y - 0.4 : y + 1, left ? 1 : 0);
    value(x, y + 2.7, left ? 1 : 0);
  }
  return { paths, fragments };
}

/** Vignette du symbole pour les menus, à la couleur du texte. */
export function analogIcon(kind: AnalogKind): string {
  const s: Symbol_ = ANALOG_SYMBOLS[kind];
  return `<svg viewBox="-1 -1 ${s.w + 2} ${s.h + 2}" width="18" height="14" fill="none" stroke="currentColor" stroke-width="1.3">`
    + `<path d="${s.lines}${s.supply ?? ""}"/>${s.bold ? `<path d="${s.bold}" stroke-width="2.4"/>` : ""}${s.fills ? `<path d="${s.fills}" fill="currentColor" stroke="none"/>` : ""}</svg>`;
}
