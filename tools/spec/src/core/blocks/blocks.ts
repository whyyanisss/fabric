import type { SpecObject } from "../model/types.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM } from "../text/styles.ts";
import { rectPath, type ScenePath } from "../shapes/shapes.ts";

/**
 * Blocs fonctionnels (jalon J5) : un titre, un sous-titre, une catégorie (couleur), une variante (plein / document),
 * une forme (rectangle / multiplexeur) et des ports.
 *
 * Règle de placement héritée de Venturi : les ports sont espacés d'un PAS fixe (5 mm, la grille par défaut) à partir
 * de positions elles-mêmes multiples du pas. Un bloc posé sur la grille a donc tous ses ports sur la grille, et deux
 * ports à la même hauteur se relient par un fil parfaitement droit. Un port n'a pas de position libre : il a un côté
 * et un rang sur ce côté (l'ordre de la liste). Le bloc grandit tout seul pour contenir ses ports et leurs noms.
 *
 * Tout est décrit dans le repère du bloc (mm) et produit des tracés M/L/C/Z et des fragments de texte : l'écran et le
 * PDF les consomment tels quels, comme les formes.
 */

export type PortDir = "in" | "out" | "inout";
export type Side = "left" | "right" | "top" | "bottom";
export type Category =
  | "processing" | "arithmetic" | "memory" | "sequential" | "control" | "logic" | "compare" | "shift" | "bits"
  | "interface" | "io" | "constant" | "custom" | "subsystem";
export type Variant = "solid" | "document";
/**
 * Forme du bloc : rectangle, multiplexeur (trapèze), registre (rectangle à chevron), entrée / sortie de schéma
 * (flèche pentagonale), constante (disque). Reprises du vocabulaire de Venturi.
 */
export type BlockForm = "rect" | "mux" | "reg" | "input" | "output" | "const";
export const BLOCK_FORMS: BlockForm[] = ["rect", "mux", "reg", "input", "output", "const"];

export interface Port {
  /** Identifiant stable, unique dans le bloc : les connexions (J6) le référencent ; renommer le port ne les casse pas. */
  id: string;
  name: string;
  dir: PortDir;
  /** Largeur du bus en bits (1 = fil simple). */
  width: number;
  side: Side;
  /** Entrée d'horloge : triangle ▷ sur le bord. */
  clock?: boolean;
  /** Sortie d'un bloc d'extraction de bits : plage [haut, bas] prise dans l'entrée. */
  bits?: [number, number];
  /**
   * Position choisie le long de son côté (mm depuis le haut, ou depuis la gauche pour les côtés haut et bas), au lieu
   * de la répartition automatique : port déplacé à la main ou aligné sur le port d'en face pour un fil droit.
   */
  at?: number;
}

/** Couleurs des sorties d'un bloc d'extraction (panneau et marqueurs des ports), dans l'ordre des sorties. */
export const SLICE_COLORS = ["#3B82F6", "#22C55E", "#F59E0B", "#A855F7", "#EC4899", "#14B8A6", "#EF4444", "#84CC16"];

export interface BlockProps {
  title: string;
  subtitle?: string;
  category: Category;
  variant: Variant;
  form: BlockForm;
  ports: Port[];
  /**
   * Bloc compact (style Venturi) : aplat, symbole au centre, nom en bas avec la largeur en indice, ports sans nom
   * (affichés au survol). Les entrées, sorties et constantes sont toujours compactes.
   */
  compact?: boolean;
  /** Symbole d'un bloc compact (« + », « × », « & », « == », « <<1 », « [:] »…). */
  glyph?: string;
  /** Modèle du catalogue d'origine (information ; le bloc est autonome). */
  preset?: string;
  /** Bloc compact : noms des ports masqués (affichés par défaut, à l'extérieur du bloc). */
  hidePortNames?: boolean;
  /**
   * Forme de porte logique (option) : le bloc compact est dessiné avec le symbole normalisé (ET en D, OU en ogive,
   * OU exclusif à double arc, triangle du NON) ; NAND, NOR, XNOR et NON ont la bulle d'inversion en sortie.
   */
  gate?: GateKind;
}

export type GateKind = "and" | "nand" | "or" | "nor" | "xor" | "xnor" | "not" | "buf";
export const GATES: [GateKind, string][] = [
  ["and", "ET"], ["nand", "NON-ET"], ["or", "OU"], ["nor", "NON-OU"], ["xor", "OU exclusif"], ["xnor", "NON-OU exclusif"], ["not", "NON (inverseur)"], ["buf", "Tampon"]
];

export const CATEGORIES: Record<Category, { label: string; color: string }> = {
  processing: { label: "Traitement", color: "#1D4ED8" },
  arithmetic: { label: "Arithmétique", color: "#C2410C" },
  memory: { label: "Mémoire", color: "#B45309" },
  sequential: { label: "Séquentiel", color: "#15803D" },
  control: { label: "Contrôle", color: "#6D28D9" },
  logic: { label: "Logique", color: "#7C3AED" },
  compare: { label: "Comparaison", color: "#0891B2" },
  shift: { label: "Décalage", color: "#CA8A04" },
  bits: { label: "Bits (tranche, concat.)", color: "#DB2777" },
  interface: { label: "Interface", color: "#0F766E" },
  io: { label: "Entrée / sortie", color: "#0D9488" },
  constant: { label: "Constante", color: "#64748B" },
  custom: { label: "Personnalisé", color: "#B91C1C" },
  subsystem: { label: "Sous-système", color: "#64748B" }
};
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];
export const SIDES: Side[] = ["left", "right", "top", "bottom"];

/** Pas des ports (mm). */
export const PITCH = 5;
/** Bandeau du titre (mm), forme rectangle. */
export const HEADER = 10;
/** Retrait des noms de ports depuis le bord (mm). */
const INSET = 1.8;
/** Taille du triangle d'horloge (mm, profondeur). */
const CLOCK = 1.6;
const PORT_R = 0.9;
const STROKE = 0.35;

const PORT_FONT: FontKey = "mono-regular";
const TITLE_FONT: FontKey = "sans-semibold";
const SUB_FONT: FontKey = "sans-regular";
const PORT_SIZE = 6.5 * PT_MM, TITLE_SIZE = 9 * PT_MM, SUB_SIZE = 7 * PT_MM, SUP_SIZE = PORT_SIZE * 0.72;

const COLOR = /^#[0-9a-fA-F]{6}$/;
const f = (n: number) => +n.toFixed(3);

export const blockProps = (o: { props: Record<string, unknown> }): BlockProps => o.props as unknown as BlockProps;

/* ---------- Couleurs ---------- */

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const hex = (c: number[]) => "#" + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();

/** Mélange : t = 0 → a, t = 1 → b. */
export const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i]! - v) * t)); };

/** Luminance relative (WCAG). */
function luminance(c: string): number {
  const [r, g, b] = rgb(c).map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * Texte posé sur un aplat de couleur : toujours BLANC (choix de l'utilisateur, comme Venturi). La variante document
 * garde un texte sombre sur son corps clair, seul cas où le blanc serait illisible.
 */
export const BLOCK_INK = "#FFFFFF";

/** Contraste automatique noir / blanc (WCAG) : conservé pour d'autres usages, plus pour le texte des blocs. */
export function ink(bg: string): string {
  const L = luminance(bg);
  return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? "#111827" : "#FFFFFF";
}

/** Couleur du bloc : réglage `style.color`, sinon couleur de la catégorie. */
export function blockColor(o: { props: Record<string, unknown>; style: Record<string, unknown> }): string {
  const c = o.style.color;
  return typeof c === "string" && COLOR.test(c) ? c.toUpperCase() : CATEGORIES[blockProps(o).category]?.color ?? CATEGORIES.custom.color;
}

/* ---------- Géométrie des ports ---------- */

const portsOn = (p: BlockProps, side: Side) => p.ports.filter(pt => pt.side === side);
const snapUp = (v: number) => Math.ceil(v / PITCH - 1e-9) * PITCH;
const snapNear = (v: number) => Math.round(v / PITCH) * PITCH;

/** Bloc compact : choisi, ou imposé par la forme. */
export const isCompact = (p: BlockProps) => !!p.compact || !!p.gate || p.form === "input" || p.form === "output" || p.form === "const";

/** Retrait du haut (une rangée de ports en haut) et hauteur du bandeau de titre. */
function frame(p: BlockProps): { top: number; header: number; bottom: number } {
  if (isCompact(p)) return { top: 0, header: 0, bottom: 0 };
  return { top: portsOn(p, "top").length ? PITCH : 0, header: p.form === "mux" ? 0 : HEADER, bottom: portsOn(p, "bottom").length ? PITCH : 0 };
}

/**
 * Rectangle « mince » : trop bas pour le bandeau de titre et ses rangées de ports. Les ports sont alors centrés sur
 * toute la hauteur et le titre est au milieu du bloc, sans filet.
 */
function slim(p: BlockProps, h: number): boolean {
  if (isCompact(p) || p.form === "mux") return false;
  const fr = frame(p), n = Math.max(portsOn(p, "left").length, portsOn(p, "right").length);
  // Le bandeau reste tant qu'il laisse au moins 2,5 mm par port (et un pas) dessous.
  return fr.top + fr.header + fr.bottom + Math.max(PITCH, n * 2.5) > h + 1e-6;
}

/** Biseau du multiplexeur : décalage vertical des coins droits. */
export const muxSlant = (w: number, h: number) => Math.min(h * 0.2, w * 0.35);

/** Ordonnée du bord haut (`top`) ou bas d'un multiplexeur à l'abscisse x. */
function edgeY(p: BlockProps, w: number, h: number, x: number, side: "top" | "bottom"): number {
  if (p.form !== "mux") return side === "top" ? 0 : h;
  const s = muxSlant(w, h) * (x / w);
  return side === "top" ? s : h - s;
}

/**
 * Bloc compact : ports symétriques autour du milieu du côté (dont la longueur est un multiple de 2 pas).
 * Écart de 2 pas pour un nombre pair (±5, ±15 mm), de 1 ou 2 pas pour un nombre impair : tout reste sur la grille,
 * et la sortie unique d'un opérateur tombe au milieu, en face de l'entrée du bloc suivant.
 */
function symmetric(n: number, len: number): number[] {
  const s = (n - 1) * 2 * PITCH + 2 * PITCH <= len ? 2 * PITCH : PITCH;
  return Array.from({ length: n }, (_, i) => snapNear(len / 2 + (i - (n - 1) / 2) * s));
}

/** Longueur requise par deux côtés opposés d'un bloc compact : celle du plus exigeant (un côté pair veut 2 pas). */
function sideNeed(p: BlockProps, a: Side, b: Side): number {
  const na = portsOn(p, a).length, nb = portsOn(p, b).length;
  return Math.max(na ? symmetricLen(na) : 0, nb ? symmetricLen(nb) : 0);
}

/** Longueur minimale d'un côté compact portant n ports (multiple de 2 pas). */
function symmetricLen(n: number): number {
  const need = n % 2 === 0 ? n * 2 * PITCH : (n - 1) * PITCH + 2 * PITCH;
  return Math.ceil(need / (2 * PITCH)) * 2 * PITCH;
}

/** Rangées centrées sur une longueur, à positions multiples du pas. */
function centered(n: number, len: number): number[] {
  const start = Math.max(PITCH, snapNear((len - (n - 1) * PITCH) / 2));
  return Array.from({ length: n }, (_, i) => start + i * PITCH);
}

export interface PortPlace {
  port: Port;
  /** Point d'attache sur le contour (repère du bloc). */
  x: number;
  y: number;
  /** Normale sortante. */
  nx: number;
  ny: number;
}

/** Position de chaque port, dans l'ordre de la liste. */
/** n positions régulièrement réparties sur [lo, hi] (marges égales à l'écart entre ports). */
function evenAt(n: number, lo: number, hi: number, step: number): number[] | null {
  const G = (hi - lo) / (n + 1), unit = n % 2 === 0 ? 2 * step : step;
  const g = Math.max(unit, Math.round(G / unit) * unit), c = Math.round((lo + hi) / 2 / step) * step;
  const s = Array.from({ length: n }, (_, i) => c + (i - (n - 1) / 2) * g);
  return s.every(v => v > lo + 1e-6 && v < hi - 1e-6) ? s.map(v => Math.round(v * 100) / 100) : null;
}

/**
 * n ports répartis sur [lo, hi], sur la grille la plus fine possible (5 mm, 2,5 mm, puis 1 mm) : centre du groupe
 * sur la grille, écart multiple du pas (de deux pas pour un nombre pair). Écarts égaux, groupe centré, et alignés
 * sur les ports des blocs voisins. `nMax` (côté opposé le plus chargé) fixe le pas commun aux deux côtés : une
 * sortie unique reste en face du milieu de ses entrées.
 */
function even(n: number, lo: number, hi: number, nMax = n): number[] {
  for (const step of [PITCH, 2.5, 1]) {
    if (!evenAt(Math.max(n, nMax), lo, hi, step)) continue;
    const s = evenAt(n, lo, hi, step);
    if (s) return s;
  }
  return Array.from({ length: n }, (_, i) => Math.round((lo + ((i + 1) * (hi - lo)) / (n + 1)) * 100) / 100);
}

/**
 * n ports sur [lo, hi], sur la grille de 5 mm, répartis régulièrement : écart multiple du pas le plus proche de la
 * répartition idéale ((hi − lo) / (n + 1)), groupe centré (exactement si la grille le permet, sinon à un demi-pas
 * près), au moins un pas de marge aux deux bouts. null si le côté est trop court.
 */
function gridEven(n: number, lo: number, hi: number): number[] | null {
  const G = (hi - lo) / (n + 1), c = (lo + hi) / 2;
  const gmax = n > 1 ? Math.floor((hi - lo - 2 * PITCH) / (n - 1) / PITCH + 1e-9) * PITCH : PITCH;
  let best: number[] | null = null, bestD = Infinity;
  for (let g = PITCH; g <= Math.max(PITCH, gmax) + 1e-9; g += PITCH) {
    const start = c - ((n - 1) * g) / 2;
    for (const s of [Math.floor(start / PITCH + 1e-9) * PITCH, Math.ceil(start / PITCH - 1e-9) * PITCH]) {
      if (s < lo + PITCH - 1e-6 || s + (n - 1) * g > hi - PITCH + 1e-6) continue;
      // Écart proche de l'idéal et groupe centré comptent autant.
      const d = Math.abs(g - G) + Math.abs(s - start);
      if (d < bestD - 1e-9) { bestD = d; best = Array.from({ length: n }, (_, i) => s + i * g); }
    }
  }
  return best;
}

/**
 * Positions sur un côté [lo, hi] : celles du pas de 5 mm si elles tiennent (distinctes, dans le côté), sinon
 * réparties régulièrement.
 */
function fitSide(pos: number[], lo: number, hi: number, len?: number): number[] {
  if (len !== undefined && hi - lo < 1) { lo = 0; hi = len; } // bloc trop bas pour ses rangées haut / bas : tout le côté
  const ok = pos.every((v, i) => v >= lo - 1e-6 && v <= hi + 1e-6 && (i === 0 || v > pos[i - 1]! + 1e-6));
  return ok ? pos : even(pos.length, lo, hi);
}

/**
 * Places des ports. À la taille confortable ou plus grande : sur la grille de 5 mm (fils droits entre blocs alignés).
 * Plus petit : répartis régulièrement sur le côté, proportionnellement à sa longueur — les ports se resserrent en
 * douceur quand on réduit le bloc, sans sauter ni s'entasser d'un côté.
 */
export function portPlaces(o: { w: number; h: number; props: Record<string, unknown> }): PortPlace[] {
  const p = blockProps(o), { w, h } = o, fr = frame(p);
  const out = new Map<string, PortPlace>();
  // Les côtés opposés choisissent le même mode (grille ou réparti) d'après le plus chargé des deux : une sortie
  // unique reste ainsi en face du milieu de ses entrées.
  const nLR = Math.max(portsOn(p, "left").length, portsOn(p, "right").length), nTB = Math.max(portsOn(p, "top").length, portsOn(p, "bottom").length);
  const needLR = sideNeed(p, "left", "right"), needTB = sideNeed(p, "top", "bottom");
  // Bloc détaillé : grille de 5 mm pour les deux côtés opposés seulement si chacun y tient (sinon les deux sont
  // répartis librement) ; ainsi une sortie unique reste en face du milieu de ses entrées.
  const bodyLo = fr.top + fr.header, bodyHi = h - fr.bottom;
  const onGrid = (a: Side, b: Side, lo: number, hi: number) => [a, b].every(s => { const n = portsOn(p, s).length; return !n || gridEven(n, lo, hi) !== null; });
  const gridLR = onGrid("left", "right", bodyLo, bodyHi), gridTB = onGrid("top", "bottom", 0, w);
  for (const side of SIDES) {
    const list = portsOn(p, side);
    if (!list.length) continue;
    if (isCompact(p)) {
      const vertical = side === "left" || side === "right";
      const len = vertical ? h : w;
      const pos = len >= (vertical ? needLR : needTB) - 1e-6 ? symmetric(list.length, len) : even(list.length, 0, len, vertical ? nLR : nTB);
      list.forEach((pt, i) => out.set(pt.id, vertical
        ? { port: pt, x: side === "left" ? 0 : w, y: pos[i]!, nx: side === "left" ? -1 : 1, ny: 0 }
        : { port: pt, x: pos[i]!, y: edgeY(p, w, h, pos[i]!, side), nx: 0, ny: side === "top" ? -1 : 1 }));
    } else if (side === "left" || side === "right") {
      // Multiplexeur : ports centrés entre les rangées du haut et du bas (le décalage reste un multiple du pas).
      // Bloc détaillé : chaque côté est réparti régulièrement sur la hauteur du corps (sous le bandeau), sur la grille ;
      // le côté le moins chargé est centré (une sortie unique en face du milieu de ses entrées).
      const n = list.length;
      const ys = p.form === "mux" ? fitSide(centered(n, h - fr.top - fr.bottom).map(v => v + fr.top), fr.top, h - fr.bottom, h)
        : !slim(p, h) ? (gridLR ? gridEven(n, bodyLo, bodyHi)! : even(n, bodyLo, bodyHi, nLR))
        : h - fr.top - fr.bottom >= 1 ? even(n, fr.top, h - fr.bottom, nLR) : even(n, 0, h, nLR);
      list.forEach((pt, i) => out.set(pt.id, { port: pt, x: side === "left" ? 0 : w, y: ys[i]!, nx: side === "left" ? -1 : 1, ny: 0 }));
    } else {
      const xs = gridTB ? gridEven(list.length, 0, w)! : even(list.length, 0, w, nTB);
      list.forEach((pt, i) => out.set(pt.id, { port: pt, x: xs[i]!, y: edgeY(p, w, h, xs[i]!, side), nx: 0, ny: side === "top" ? -1 : 1 }));
    }
  }
  // Ports placés à la main (ou alignés sur un fil) : leur position choisie, ramenée sur le côté.
  for (const pt of p.ports) {
    const pl = out.get(pt.id);
    if (!pl || pt.at === undefined) continue;
    if (pt.side === "left" || pt.side === "right") pl.y = Math.max(0, Math.min(h, pt.at));
    else { pl.x = Math.max(0, Math.min(w, pt.at)); pl.y = edgeY(p, w, h, pl.x, pt.side); }
  }
  return p.ports.map(pt => out.get(pt.id)!).filter(Boolean);
}

/**
 * Plage où un port peut être placé sur un côté (repère du bloc) : sous le bandeau du titre pour les côtés gauche et
 * droit d'un bloc détaillé, tout le côté sinon (un demi-millimètre de marge aux bouts).
 */
export function portRange(o: { w: number; h: number; props: Record<string, unknown> }, side: Side): [number, number] {
  const p = blockProps(o), fr = frame(p);
  if (side === "left" || side === "right") {
    const lo = isCompact(p) || slim(p, o.h) ? fr.top : fr.top + fr.header;
    return [lo + 0.5, o.h - fr.bottom - 0.5];
  }
  return [0.5, o.w - 0.5];
}

/* ---------- Mesures et taille minimale ---------- */

const width = (fonts: FontSet, key: FontKey, size: number, text: string) => (fonts[key].advance(text) / fonts[key].unitsPerEm) * size;

/** Largeur affichée d'un nom de port, exposant de largeur de bus compris. */
function portLabelWidth(pt: Port, fonts: FontSet): number {
  return width(fonts, PORT_FONT, PORT_SIZE, pt.name) + (pt.width > 1 ? width(fonts, PORT_FONT, SUP_SIZE, String(pt.width)) + 0.3 : 0);
}

/**
 * Taille minimale : aucune contrainte réelle (2 mm), comme une forme. Un bloc plus petit que la place de ses ports
 * les répartit régulièrement sur ses côtés (hors grille) ; le titre se resserre. La taille « confortable »
 * ({@link blockNaturalSize}) reste celle de la création et du bouton « Ajuster au contenu ».
 */
export function blockMinSize(_o?: { props: Record<string, unknown> }, _fonts?: FontSet): { w: number; h: number } {
  return { w: 2, h: 2 };
}

/** Taille « confortable » (multiples du pas) : place des ports, de leurs noms et du titre. Création, « Ajuster ». */
export function blockNaturalSize(o: { props: Record<string, unknown> }, fonts: FontSet): { w: number; h: number } {
  const p = blockProps(o), fr = frame(p);
  if (isCompact(p)) return compactMinSize(p, fonts);
  const name = (side: Side) => Math.max(0, ...portsOn(p, side).map(pt => portLabelWidth(pt, fonts) + (pt.clock ? CLOCK + 0.4 : 0)));
  const title = Math.max(width(fonts, TITLE_FONT, TITLE_SIZE, p.title), p.subtitle ? width(fonts, SUB_FONT, SUB_SIZE, p.subtitle) : 0);
  const nl = name("left"), nr = name("right");
  const nTB = Math.max(portsOn(p, "top").length, portsOn(p, "bottom").length);
  let w = Math.max(
    (nl ? nl + INSET : 0) + (nr ? nr + INSET : 0) + (nl && nr ? 3 : 0) + 2,
    nTB ? (nTB + 1) * PITCH : 0,
    title + 4,
    p.form === "mux" ? 10 : 20
  );
  const nLR = Math.max(portsOn(p, "left").length, portsOn(p, "right").length);
  let h: number;
  if (p.form === "mux") {
    // Les ports de droite doivent rester sur le côté court (entre les biseaux) : marge proportionnelle.
    h = Math.max(20, (nLR + 1) * PITCH + fr.top + fr.bottom, (portsOn(p, "right").length + 1) * PITCH / 0.6 + fr.top + fr.bottom);
    w = Math.max(w, (nl ? nl + INSET + 1.5 : 0) + (nr ? nr + INSET + 1.5 : 0) + title + 2);
  } else {
    // Corps de (nLR + 1) pas ; un pas de plus si le milieu tomberait entre deux points de grille alors qu'un côté a un
    // nombre impair de ports (une sortie unique doit pouvoir être en face du milieu de ses entrées).
    const odd = [portsOn(p, "left").length, portsOn(p, "right").length].some(n => n % 2 === 1);
    h = Math.max(15, fr.top + fr.header + PITCH * (nLR + 1 + (nLR % 2 === 0 && odd ? 1 : 0)) + fr.bottom);
  }
  return { w: snapUp(w), h: snapUp(h) };
}

/* ---------- Scène ---------- */

const base = (d: string, fill: string | null, stroke: string | null, extra: Partial<ScenePath> = {}): ScenePath =>
  ({ d, fill, fillOpacity: 1, stroke, width: STROKE, dash: null, cap: "butt", opacity: 1, ...extra });

/** Hachures à 45° dans un rectangle (sous-système). */
function hatch(x0: number, y0: number, x1: number, y1: number, step = 2): string {
  let d = "";
  for (let c = x0 + y0 + step; c < x1 + y1; c += step) {
    const xa = Math.max(x0, c - y1), xb = Math.min(x1, c - y0);
    if (xb - xa > 0.05) d += `M${f(xa)} ${f(c - xa)}L${f(xb)} ${f(c - xb)}`;
  }
  return d;
}

/** Taille de texte réduite (jusqu'à 55 %) pour qu'il tienne dans `room` mm : bloc rétréci sous sa taille confortable. */
function fitSize(fonts: FontSet, key: FontKey, size: number, text: string, room: number): number {
  if (!text) return size;
  const tw = width(fonts, key, size, text);
  return tw <= room || tw <= 0 ? size : Math.max(size * 0.55, size * Math.max(room, 0) / tw);
}

/** Ligne de base qui centre visuellement un texte sur `cy`. */
const baseline = (fonts: FontSet, key: FontKey, size: number, cy: number) => {
  const m = fonts[key];
  return cy + ((m.ascent - m.descent) / 2 / m.unitsPerEm) * size * 0.84;
};

export function blockScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const p = blockProps(o), { w, h } = o, fr = frame(p);
  if (isCompact(p)) return compactScene(o, fonts);
  const color = blockColor(o), solid = p.variant !== "document";
  const border = solid ? mix(color, "#000000", 0.28) : color;
  const bodyInk = solid ? BLOCK_INK : "#1F2937";
  const titleInk = solid || (p.form !== "mux" && !slim(p, h)) ? BLOCK_INK : "#1F2937";
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const top = fr.top, bodyBottom = h;

  // Corps
  const s = p.form === "mux" ? muxSlant(w, h) : 0;
  const body = p.form === "mux" ? `M0 0L${f(w)} ${f(s)}L${f(w)} ${f(h - s)}L0 ${f(h)}Z` : rectPath(0, 0, w, h, 0.5);
  // Variante document : corps opaque (blanc) teinté à 8 %, pour masquer ce qui est dessous.
  paths.push(base(body, solid ? color : mix("#FFFFFF", color, 0.08), null));
  if (p.category === "subsystem") {
    const y0 = p.form === "mux" ? 0 : top + fr.header;
    const d = hatch(0, y0, w, bodyBottom);
    if (d) paths.push(base(d, null, solid ? bodyInk : color, { width: 0.18, opacity: 0.3 }));
  }
  const thin = slim(p, h);
  if (!solid && p.form !== "mux" && !thin) paths.push(base(rectPath(0, top, w, fr.header, 0), color, null));
  if (solid && p.form !== "mux" && !thin) paths.push(base(`M0 ${f(top + fr.header)}L${f(w)} ${f(top + fr.header)}`, null, bodyInk, { width: 0.18, opacity: 0.35 }));
  // Pas de contour sur un aplat (comme Venturi) ; la variante document en garde un, sans quoi son corps teinté se perdrait.
  if (!solid) paths.push(base(body, null, border));

  // Titre et sous-titre : dans le bandeau (rectangle) ou au centre (multiplexeur).
  const text = (t: string, key: FontKey, size: number, cx: number, cy: number, color: string) => {
    if (!t) return;
    fragments.push({ text: t, font: key, size, color, x: cx - width(fonts, key, size, t) / 2, y: baseline(fonts, key, size, cy) });
  };
  const tc = p.form === "mux" || thin ? h / 2 : top + fr.header / 2;
  const ts = fitSize(fonts, TITLE_FONT, TITLE_SIZE, p.title, w - 2), ss = fitSize(fonts, SUB_FONT, SUB_SIZE, p.subtitle ?? "", w - 2);
  const subInk = mix(titleInk, solid || p.form !== "mux" ? color : "#FFFFFF", 0.3);
  if (p.subtitle) {
    text(p.title, TITLE_FONT, ts, w / 2, tc - 1.7, titleInk);
    text(p.subtitle, SUB_FONT, ss, w / 2, tc + 2.2, subInk);
  } else text(p.title, TITLE_FONT, ts, w / 2, tc, titleInk);

  // Ports : marqueur sur le contour, nom à l'intérieur, exposant de largeur de bus.
  const supInk = mix(bodyInk, solid ? color : "#FFFFFF", 0.35);
  for (const pl of portPlaces(o)) {
    const { port: pt, x, y } = pl;
    const marker = pt.dir === "inout"
      ? `M${f(x - PORT_R * 1.2)} ${f(y)}L${f(x)} ${f(y - PORT_R * 1.2)}L${f(x + PORT_R * 1.2)} ${f(y)}L${f(x)} ${f(y + PORT_R * 1.2)}Z`
      : circle(x, y, PORT_R);
    paths.push(base(marker, pt.dir === "out" ? border : "#FFFFFF", border, { width: 0.25, role: "port" }));
    let shift = 0;
    if (pt.clock) {
      const k = CLOCK, a = 1.15;
      const d = pl.nx ? `M${f(x)} ${f(y - a)}L${f(x - pl.nx * k)} ${f(y)}L${f(x)} ${f(y + a)}` : `M${f(x - a)} ${f(y)}L${f(x)} ${f(y - pl.ny * k)}L${f(x + a)} ${f(y)}`;
      paths.push(base(d, null, bodyInk, { width: 0.25 }));
      shift = k + 0.4;
    }
    const nw = width(fonts, PORT_FONT, PORT_SIZE, pt.name);
    const full = portLabelWidth(pt, fonts);
    let tx: number, by: number;
    if (pl.nx) {
      tx = pl.nx < 0 ? INSET + shift : x - INSET - shift - full;
      by = baseline(fonts, PORT_FONT, PORT_SIZE, y);
    } else {
      tx = x - full / 2;
      by = pl.ny < 0 ? y + INSET + shift + 1.6 : y - INSET - shift - 0.4;
    }
    fragments.push({ text: pt.name, font: PORT_FONT, size: PORT_SIZE, color: bodyInk, x: tx, y: by });
    if (pt.width > 1) fragments.push({ text: String(pt.width), font: PORT_FONT, size: SUP_SIZE, color: supInk, x: tx + nw + 0.3, y: by - PORT_SIZE * 0.36 });
  }
  return { paths, fragments };
}

const K = 0.5522847498;
function circle(cx: number, cy: number, r: number): string {
  const k = r * K;
  return `M${f(cx)} ${f(cy - r)}C${f(cx + k)} ${f(cy - r)} ${f(cx + r)} ${f(cy - k)} ${f(cx + r)} ${f(cy)}`
    + `C${f(cx + r)} ${f(cy + k)} ${f(cx + k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)}`
    + `C${f(cx - k)} ${f(cy + r)} ${f(cx - r)} ${f(cy + k)} ${f(cx - r)} ${f(cy)}`
    + `C${f(cx - r)} ${f(cy - k)} ${f(cx - k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)}Z`;
}

/* ---------- Validation ---------- */

export function validateBlock(o: { props: Record<string, unknown>; style: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [];
  const p = o.props;
  if (typeof p.title !== "string") e.push(`${path}.props.title : texte attendu`);
  if (p.subtitle !== undefined && typeof p.subtitle !== "string") e.push(`${path}.props.subtitle : texte attendu`);
  if (!CATEGORY_KEYS.includes(p.category as Category)) e.push(`${path}.props.category : catégorie inconnue "${String(p.category)}"`);
  if (!["solid", "document"].includes(p.variant as string)) e.push(`${path}.props.variant : "solid" ou "document" attendu`);
  if (!BLOCK_FORMS.includes(p.form as BlockForm)) e.push(`${path}.props.form : forme inconnue "${String(p.form)}"`);
  if (p.compact !== undefined && typeof p.compact !== "boolean") e.push(`${path}.props.compact : booléen attendu`);
  if (p.glyph !== undefined && typeof p.glyph !== "string") e.push(`${path}.props.glyph : texte attendu`);
  if (p.preset !== undefined && typeof p.preset !== "string") e.push(`${path}.props.preset : texte attendu`);
  if (p.hidePortNames !== undefined && typeof p.hidePortNames !== "boolean") e.push(`${path}.props.hidePortNames : booléen attendu`);
  if (p.gate !== undefined && !GATES.some(([g]) => g === p.gate)) e.push(`${path}.props.gate : porte inconnue "${String(p.gate)}"`);
  // Source Verilog (J13) : fichier relatif au document et nom du module.
  const src = p.source as Record<string, unknown> | undefined;
  if (src !== undefined && (!src || typeof src !== "object" || typeof src.file !== "string" || !src.file || typeof src.module !== "string" || !src.module))
    e.push(`${path}.props.source : { file, module } attendu`);
  if (!Array.isArray(p.ports)) e.push(`${path}.props.ports : liste attendue`);
  else {
    const seen = new Set<string>();
    p.ports.forEach((pt: Record<string, unknown>, i) => {
      const pp = `${path}.props.ports[${i}]`;
      if (!pt || typeof pt !== "object") return void e.push(`${pp} : objet attendu`);
      if (typeof pt.id !== "string" || !pt.id) e.push(`${pp}.id : identifiant attendu`);
      else if (seen.has(pt.id)) e.push(`${pp}.id : "${pt.id}" en double dans le bloc`);
      else seen.add(pt.id);
      if (typeof pt.name !== "string") e.push(`${pp}.name : texte attendu`);
      if (!["in", "out", "inout"].includes(pt.dir as string)) e.push(`${pp}.dir : "in", "out" ou "inout" attendu`);
      if (!Number.isInteger(pt.width) || (pt.width as number) < 1 || (pt.width as number) > 4096) e.push(`${pp}.width : entier de 1 à 4096 attendu`);
      if (!SIDES.includes(pt.side as Side)) e.push(`${pp}.side : côté inconnu`);
      if (pt.clock !== undefined && typeof pt.clock !== "boolean") e.push(`${pp}.clock : booléen attendu`);
      if (pt.at !== undefined && (typeof pt.at !== "number" || !Number.isFinite(pt.at) || pt.at < 0)) e.push(`${pp}.at : position (mm) attendue`);
      const bits = pt.bits as unknown;
      if (bits !== undefined && !(Array.isArray(bits) && bits.length === 2 && bits.every(v => Number.isInteger(v) && v >= 0 && v < 4096) && bits[0] >= bits[1]))
        e.push(`${pp}.bits : [haut, bas] attendu`);
    });
  }
  const c = o.style.color;
  if (c !== undefined && c !== null && !COLOR.test(String(c))) e.push(`${path}.style.color : couleur #rrggbb ou null attendue`);
  return e;
}

/**
 * Agrandit le bloc à sa taille minimale si nécessaire (ajout de ports, nom plus long, fichier écrit ailleurs).
 * Ne le rétrécit jamais : une taille choisie plus grande est conservée.
 */
export function fitBlock(o: SpecObject, fonts: FontSet): void {
  const m = blockMinSize(o, fonts); // minimum absolu (ports) : une taille réduite volontairement est respectée
  if (o.w < m.w - 1e-6) o.w = m.w;
  if (o.h < m.h - 1e-6) o.h = m.h;
}

/* ---------- Blocs compacts (style Venturi) ---------- */

const NAME_FONT: FontKey = "mono-bold";
const NAME_SIZE = 7 * PT_MM, SUBW_SIZE = 5 * PT_MM, GLYPH_SIZE = 15 * PT_MM;
const GLYPH_FONT: FontKey = "sans-regular";
/** Profondeur de la pointe des entrées / sorties (mm). */
const TIP = 3.5;

/** Largeur de bus affichée en indice du nom : la plus large des sorties (ou des ports, à défaut). */
function busWidth(p: BlockProps): number {
  // Extraction de bits : largeur de l'entrée découpée.
  if (p.preset === "slice") { const i = p.ports.find(pt => pt.dir === "in"); if (i) return i.width; }
  const outs = p.ports.filter(pt => pt.dir !== "in");
  return Math.max(1, ...(outs.length ? outs : p.ports).map(pt => pt.width));
}

function nameWidth(p: BlockProps, fonts: FontSet): number {
  const bw = busWidth(p);
  return width(fonts, NAME_FONT, NAME_SIZE, p.title) + (bw > 1 ? 0.6 + width(fonts, PORT_FONT, SUBW_SIZE, String(bw)) : 0);
}

function compactMinSize(p: BlockProps, fonts: FontSet): { w: number; h: number } {
  const nw = nameWidth(p, fonts);
  const side = (s: Side) => portsOn(p, s).length;
  const tb = Math.max(side("top"), side("bottom"));
  const needLR = sideNeed(p, "left", "right"), needTB = sideNeed(p, "top", "bottom");
  if (p.form === "input" || p.form === "output") {
    return { w: snapUp(Math.max(15, nw + TIP + 4)), h: Math.max(2 * PITCH, needLR) };
  }
  if (p.form === "const") {
    const d = Math.max(2 * PITCH, needLR);
    return { w: Math.max(d, snapUp(nw + 3)), h: d };
  }
  if (p.gate) {
    // Porte logique : proportions du symbole normalisé (le nom se resserre pour tenir dedans).
    let w = (p.gate === "not" || p.gate === "buf" ? 3 : 4) * PITCH;
    if (tb) w = Math.ceil(Math.max(w, needTB) / (2 * PITCH)) * 2 * PITCH;
    return { w, h: Math.max(2 * PITCH, needLR) };
  }
  const glyph = p.glyph ? width(fonts, GLYPH_FONT, GLYPH_SIZE, p.glyph) : 0;
  let w = snapUp(Math.max(15, nw + 3, glyph + 4));
  // Ports en haut ou en bas : largeur multiple de 2 pas, pour que le port du milieu tombe sur la grille.
  if (tb) w = Math.max(w, needTB);
  if (tb || p.form === "mux") w = Math.ceil(w / (2 * PITCH)) * 2 * PITCH;
  return { w, h: Math.max(4 * PITCH, needLR) };
}

function compactScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const p = blockProps(o), { w, h } = o;
  const color = blockColor(o), solid = p.variant !== "document";
  const border = solid ? mix(color, "#000000", 0.3) : color;
  const fg = solid ? BLOCK_INK : "#1F2937";
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const arrow = p.form === "input" || p.form === "output";
  const tip = Math.min(TIP, h / 2, w / 3);
  let body: string;
  let cy = h / 2; // centre du nom quand il n'y a pas de symbole
  const g = p.gate ? gateShape(p.gate, w, h) : null;
  if (g) body = g.body;
  else switch (p.form) {
    case "input":
    case "output":
      body = `M0 0L${f(w - tip)} 0L${f(w)} ${f(h / 2)}L${f(w - tip)} ${f(h)}L0 ${f(h)}Z`;
      break;
    case "const":
      body = ellipse(w, h);
      break;
    case "mux": {
      const sl = muxSlant(w, h);
      body = `M0 0L${f(w)} ${f(sl)}L${f(w)} ${f(h - sl)}L0 ${f(h)}Z`;
      break;
    }
    default:
      body = rectPath(0, 0, w, h, 0.5);
  }
  paths.push(base(body, solid ? color : mix("#FFFFFF", color, 0.1), null));
  if (p.category === "subsystem") {
    const d = hatch(0, 0, w, h);
    if (d) paths.push(base(d, null, fg, { width: 0.18, opacity: 0.25 }));
  }
  if (g) {
    // Arc arrière du OU exclusif, traits d'entrée jusqu'au dos concave, bulle d'inversion.
    const ink = solid ? color : border;
    if (g.back) paths.push(base(g.back, null, ink, { width: 0.5 }));
    for (const pl of portPlaces(o)) if (pl.port.side === "left" && g.inset(pl.y) > 0.3) paths.push(base(`M0 ${f(pl.y)}L${f(g.inset(pl.y))} ${f(pl.y)}`, null, ink, { width: 0.35 }));
    if (g.bubble) paths.push(base(circle(g.bubble.x, h / 2, g.bubble.r), "#FFFFFF", ink, { width: 0.4 }));
  }
  if (p.form === "reg" && !g) {
    // Chevron du registre (Venturi) : triangle sombre posé sur le bord bas.
    const k = Math.min(6, h * 0.3);
    paths.push(base(`M0 ${f(h)}L${f(w / 2)} ${f(h - k)}L${f(w)} ${f(h)}Z`, mix(solid ? color : "#FFFFFF", "#000000", solid ? 0.3 : 0.12), null));
    cy = (h - k) / 2 + 0.5;
  }
  // Pas de contour sur un aplat (comme Venturi) ; la variante document en garde un, sans quoi son corps teinté se perdrait.
  if (!solid) paths.push(base(body, null, border));

  // Symbole au centre et nom en bas ; sans symbole, nom au centre. Largeur de bus en indice, atténuée.
  // Bloc rétréci sous sa taille confortable : symbole et nom réduits ; trop bas pour les deux, seul le symbole reste.
  const glyph = p.glyph && !arrow && !g && p.form !== "const" ? p.glyph : "";
  const low = !!glyph && h < 4 * PITCH - 1e-6;
  if (glyph) {
    const gw = width(fonts, GLYPH_FONT, GLYPH_SIZE, glyph);
    const gs = GLYPH_SIZE * Math.min(1, low ? h / (4 * PITCH) : 1, gw > 0 ? (w - 2) / gw : 1);
    fragments.push({ text: glyph, font: GLYPH_FONT, size: gs, color: fg, x: w / 2 - width(fonts, GLYPH_FONT, gs, glyph) / 2, y: baseline(fonts, GLYPH_FONT, gs, low ? h / 2 : h * 0.4) });
  }
  const xMid = g ? g.textX : arrow ? (w - tip) / 2 + 0.3 : w / 2;
  const nameY = glyph ? h - 3.6 : cy;
  const bw = busWidth(p), nw0 = nameWidth(p, fonts);
  const room = g ? g.room : arrow ? w - tip - 1.5 : p.form === "const" ? w * 0.8 : w - 2;
  const k = nw0 <= room ? 1 : Math.max(0.55, room / nw0), ns = NAME_SIZE * k, sw = SUBW_SIZE * k, nw = nw0 * k;
  if (p.title && !low) {
    const x0 = xMid - nw / 2, by = baseline(fonts, NAME_FONT, ns, nameY);
    fragments.push({ text: p.title, font: NAME_FONT, size: ns, color: fg, x: x0, y: by });
    if (bw > 1) fragments.push({ text: String(bw), font: PORT_FONT, size: sw, color: mix(fg, solid ? color : "#FFFFFF", 0.35), x: x0 + width(fonts, NAME_FONT, ns, p.title) + 0.6 * k, y: by + 0.5 * k });
  }

  // Ports (comme Venturi) : disques blancs cerclés, losange pour un port bidirectionnel, triangle d'horloge ; noms affichés au survol.
  // Sorties d'une extraction de bits : marqueur de la couleur de la sortie, plage [h:l] écrite à côté.
  const sliceOuts = p.ports.filter(x => x.dir === "out" && x.bits);
  for (const pl of portPlaces(o)) {
    const { port: pt, x, y } = pl;
    const si = pt.bits ? sliceOuts.indexOf(pt) : -1;
    const marker = pt.dir === "inout"
      ? `M${f(x - PORT_R * 1.2)} ${f(y)}L${f(x)} ${f(y - PORT_R * 1.2)}L${f(x + PORT_R * 1.2)} ${f(y)}L${f(x)} ${f(y + PORT_R * 1.2)}Z`
      : circle(x, y, PORT_R);
    paths.push(base(marker, si >= 0 ? SLICE_COLORS[si % SLICE_COLORS.length]! : "#FFFFFF", "#1F2937", { width: 0.25, role: "port" }));
    // Nom du port, à l'extérieur, au-dessus du fil (sauf entrées / sorties / constantes : leur nom est le signal).
    if (!p.hidePortNames && p.form !== "input" && p.form !== "output" && p.form !== "const") {
      const label = pt.bits ? (pt.bits[0] === pt.bits[1] ? `[${pt.bits[0]}]` : `[${pt.bits[0]}:${pt.bits[1]}]`) : pt.name;
      const s = PORT_SIZE * 0.82, tw = width(fonts, PORT_FONT, s, label);
      const at = pl.nx < 0 ? { x: x - 1 - tw, y: y - 1.4 } : pl.nx > 0 ? { x: x + 1, y: y - 1.4 } : pl.ny < 0 ? { x: x + 1, y: y - 1 } : { x: x + 1, y: y + 2.4 };
      fragments.push({ text: label, font: PORT_FONT, size: s, color: "#475569", ...at });
    }
    if (pt.clock) {
      const k = CLOCK, a = 1.15;
      const d = pl.nx ? `M${f(x)} ${f(y - a)}L${f(x - pl.nx * k)} ${f(y)}L${f(x)} ${f(y + a)}` : `M${f(x - a)} ${f(y)}L${f(x)} ${f(y - pl.ny * k)}L${f(x + a)} ${f(y)}`;
      paths.push(base(d, null, fg, { width: 0.25 }));
    }
  }
  return { paths, fragments };
}

/**
 * Symbole d'une porte dans la boîte w × h (sortie au milieu du bord droit) : corps, arc arrière du OU exclusif,
 * bulle d'inversion, abscisse du dos à une hauteur donnée (pour prolonger les entrées), place pour le nom.
 */
function gateShape(gate: GateKind, w: number, h: number): { body: string; back?: string; bubble?: { x: number; r: number }; inset: (y: number) => number; textX: number; room: number } {
  const inv = gate === "nand" || gate === "nor" || gate === "xnor" || gate === "not";
  const r = Math.min(1.2, w * 0.08), bx = inv ? w - 2 * r : w;
  const bubble = inv ? { x: bx + r, r } : undefined;
  if (gate === "not" || gate === "buf") {
    return { body: `M0 0L${f(bx)} ${f(h / 2)}L0 ${f(h)}Z`, bubble, inset: () => 0, textX: bx * 0.36, room: bx * 0.45 };
  }
  if (gate === "and" || gate === "nand") {
    const rx = Math.min(h / 2, bx / 2), ry = h / 2, sx = bx - rx;
    const body = `M0 0L${f(sx)} 0C${f(sx + rx * K)} 0 ${f(bx)} ${f(ry - ry * K)} ${f(bx)} ${f(ry)}C${f(bx)} ${f(ry + ry * K)} ${f(sx + rx * K)} ${f(h)} ${f(sx)} ${f(h)}L0 ${f(h)}Z`;
    return { body, bubble, inset: () => 0, textX: bx * 0.45, room: bx * 0.8 };
  }
  // OU, NON-OU, OU exclusif : ogive au dos concave (arc arrière doublé pour le OU exclusif).
  const s = gate === "xor" || gate === "xnor" ? Math.min(1.8, bx * 0.1) : 0, L = bx - s, c = L * 0.25;
  const back = (x0: number) => `C${f(x0 + (2 * c) / 3)} ${f((2 * h) / 3)} ${f(x0 + (2 * c) / 3)} ${f(h / 3)} ${f(x0)} 0`;
  const body = `M${f(s)} 0C${f(s + L * 0.55)} 0 ${f(bx - L * 0.12)} ${f(h * 0.2)} ${f(bx)} ${f(h / 2)}C${f(bx - L * 0.12)} ${f(h * 0.8)} ${f(s + L * 0.55)} ${f(h)} ${f(s)} ${f(h)}${back(s)}Z`;
  const inset = (y: number) => { const t = Math.max(0, Math.min(1, y / h)); return s + 2 * t * (1 - t) * c; };
  return { body, back: s ? `M0 ${f(h)}${back(0)}` : undefined, bubble, inset, textX: s + L * 0.48, room: L * 0.6 };
}

function ellipse(w: number, h: number): string {
  const rx = w / 2, ry = h / 2, kx = rx * K, ky = ry * K;
  return `M${f(rx)} 0C${f(rx + kx)} 0 ${f(w)} ${f(ry - ky)} ${f(w)} ${f(ry)}C${f(w)} ${f(ry + ky)} ${f(rx + kx)} ${f(h)} ${f(rx)} ${f(h)}`
    + `C${f(rx - kx)} ${f(h)} 0 ${f(ry + ky)} 0 ${f(ry)}C0 ${f(ry - ky)} ${f(rx - kx)} 0 ${f(rx)} 0Z`;
}
