import type { SpecObject } from "../model/types.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM, textScale } from "../text/styles.ts";
import { layoutFormula } from "./formula.ts";
import { rectPath, type ScenePath } from "../shapes/shapes.ts";
import { analogPlaces, analogScene, analogSize, isAnalogKind, type AnalogKind, type Turn } from "./analog.ts";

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
  | "interface" | "io" | "constant" | "custom" | "subsystem" | "analog";
export type Variant = "solid" | "document";
/**
 * Forme du bloc : rectangle, multiplexeur (trapèze), registre (rectangle à chevron), entrée / sortie de schéma
 * (flèche pentagonale), constante (disque). Reprises du vocabulaire de Venturi.
 */
/** « sum » : jonction de sommation (cercle, signes écrits près des entrées : ce sont les noms des ports, modifiables). « mixer » : mélangeur (cercle barré d'une croix). */
export type BlockForm = "rect" | "mux" | "reg" | "input" | "output" | "const" | "sum" | "mixer";
export const BLOCK_FORMS: BlockForm[] = ["rect", "mux", "reg", "input", "output", "const", "sum", "mixer"];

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
  /** Composant analogique : le bloc est dessiné avec ce symbole de schéma (voir analog.ts). */
  symbol?: AnalogKind;
  /** Orientation du symbole, en quarts de tour horaires. */
  turn?: Turn;
  /** Bornes inversées (miroir ; entrées − et + d'un amplificateur). */
  flip?: boolean;
  /** Amplificateur dessiné sans ses alimentations VCC et VSS. */
  hideSupply?: boolean;
  /** Orientation choisie à la main : le redressement automatique (upright.ts) n'y touche plus. */
  pinned?: boolean;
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
  subsystem: { label: "Sous-système", color: "#64748B" },
  analog: { label: "Analogique", color: "#334155" }
};
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];
export const SIDES: Side[] = ["left", "right", "top", "bottom"];

/** Pas des ports (mm). */
export const PITCH = 5;
/** Taille du triangle d'horloge (mm, profondeur). */
const CLOCK = 1.6;
const PORT_R = 0.9;
const STROKE = 0.35;

const PORT_FONT: FontKey = "mono-regular";
const PORT_SIZE = 6.5 * PT_MM;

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

/** Cercle de schéma (sommateur, mélangeur). */
const round = (p: BlockProps) => p.form === "sum" || p.form === "mixer";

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
 * Places des ports : symétriques autour du milieu de leur côté (voir `symmetric`), sur la grille de 5 mm à la taille
 * confortable ou plus grande. Plus petit, ils sont répartis régulièrement sur le côté, proportionnellement à sa
 * longueur : les ports se resserrent en douceur quand on réduit le bloc, sans sauter ni s'entasser d'un côté.
 */
export function portPlaces(o: { w: number; h: number; props: Record<string, unknown> }): PortPlace[] {
  const p = blockProps(o), { w, h } = o;
  if (p.symbol) return analogPlaces(o);
  const out = new Map<string, PortPlace>();
  // Les côtés opposés choisissent le même mode (grille ou réparti) d'après le plus chargé des deux : une sortie
  // unique reste ainsi en face du milieu de ses entrées.
  const nLR = Math.max(portsOn(p, "left").length, portsOn(p, "right").length), nTB = Math.max(portsOn(p, "top").length, portsOn(p, "bottom").length);
  const needLR = sideNeed(p, "left", "right"), needTB = sideNeed(p, "top", "bottom");
  for (const side of SIDES) {
    const list = portsOn(p, side);
    if (!list.length) continue;
    const vertical = side === "left" || side === "right";
    const len = vertical ? h : w;
    const pos = len >= (vertical ? needLR : needTB) - 1e-6 ? symmetric(list.length, len) : even(list.length, 0, len, vertical ? nLR : nTB);
    list.forEach((pt, i) => out.set(pt.id, vertical
      ? { port: pt, x: side === "left" ? 0 : w, y: pos[i]!, nx: side === "left" ? -1 : 1, ny: 0 }
      : { port: pt, x: pos[i]!, y: edgeY(p, w, h, pos[i]!, side), nx: 0, ny: side === "top" ? -1 : 1 }));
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
 * Plage où un port peut être placé sur un côté (repère du bloc) : tout le côté, à un demi-millimètre des bouts.
 */
export function portRange(o: { w: number; h: number; props: Record<string, unknown> }, side: Side): [number, number] {
  return side === "left" || side === "right" ? [0.5, o.h - 0.5] : [0.5, o.w - 0.5];
}

/* ---------- Mesures et taille minimale ---------- */

const width = (fonts: FontSet, key: FontKey, size: number, text: string) => (fonts[key].advance(text) / fonts[key].unitsPerEm) * size;

/**
 * Taille minimale : aucune contrainte réelle (2 mm), comme une forme. Un bloc plus petit que la place de ses ports
 * les répartit régulièrement sur ses côtés (hors grille) ; le titre se resserre. La taille « confortable »
 * ({@link blockNaturalSize}) reste celle de la création et du bouton « Ajuster au contenu ».
 */
export function blockMinSize(_o?: { props: Record<string, unknown> }, _fonts?: FontSet): { w: number; h: number } {
  return { w: 2, h: 2 };
}

/** Taille « confortable » (multiples du pas) : place des ports et du nom. Création, « Ajuster ». */
export function blockNaturalSize(o: { props: Record<string, unknown> }, fonts: FontSet): { w: number; h: number } {
  const p = blockProps(o);
  return p.symbol ? analogSize(p) : compactMinSize(p, fonts);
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

/** Ligne de base qui centre visuellement un texte sur `cy`. */
const baseline = (fonts: FontSet, key: FontKey, size: number, cy: number) => {
  const m = fonts[key];
  return cy + ((m.ascent - m.descent) / 2 / m.unitsPerEm) * size * 0.84;
};

export function blockScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  return blockProps(o).symbol ? analogScene(o, fonts) : compactScene(o, fonts);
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
  if (p.symbol !== undefined && !isAnalogKind(p.symbol)) e.push(`${path}.props.symbol : symbole inconnu "${String(p.symbol)}"`);
  if (p.pinned !== undefined && typeof p.pinned !== "boolean") e.push(`${path}.props.pinned : booléen attendu`);
  if (p.turn !== undefined && ![0, 90, 180, 270].includes(p.turn as number)) e.push(`${path}.props.turn : 0, 90, 180 ou 270 attendu`);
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

/** Trait des cercles de schéma (sommateur, mélangeur) quand aucune couleur n'est réglée ni définie par défaut. */
const ROUND_INK = "#1F2937";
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

/** Lignes du nom : Maj+Entrée à la saisie en ajoute (le nom peut s'écrire sur plusieurs lignes). */
export const titleLines = (title: string): string[] => title.split("\n");
/** Interligne du nom (mm). */
const NAME_LEADING = NAME_SIZE * 1.25;

function nameWidth(p: BlockProps, fonts: FontSet): number {
  const bw = busWidth(p), lines = titleLines(p.title), last = lines.length - 1;
  const sub = bw > 1 ? 0.6 + width(fonts, PORT_FONT, SUBW_SIZE, String(bw)) : 0;
  return Math.max(...lines.map((l, i) => width(fonts, NAME_FONT, NAME_SIZE, l) + (i === last ? sub : 0)));
}

function compactMinSize(p: BlockProps, fonts: FontSet): { w: number; h: number } {
  const nw = nameWidth(p, fonts);
  const side = (s: Side) => portsOn(p, s).length;
  const tb = Math.max(side("top"), side("bottom"));
  const needLR = sideNeed(p, "left", "right"), needTB = sideNeed(p, "top", "bottom");
  if (p.form === "input" || p.form === "output") {
    // Taille de base : 10 × 5 mm (le nom se resserre si besoin) ; plusieurs ports sur un côté demandent plus de hauteur.
    const one = Math.max(side("left"), side("right")) <= 1 && !tb;
    return { w: snapUp(Math.max(2 * PITCH, nw * 0.7 + TIP + 1)), h: one ? PITCH : Math.max(2 * PITCH, needLR) };
  }
  if (round(p)) {
    // Cercle de 5 × 5 mm ; plusieurs ports sur un côté demandent plus de place.
    const n = Math.max(side("left"), side("right"), tb), d = n <= 1 ? PITCH : Math.max(2 * PITCH, needLR, needTB);
    return { w: d, h: d };
  }
  if (p.form === "const") {
    const d = Math.max(2 * PITCH, needLR);
    return { w: Math.max(d, snapUp(nw + 3)), h: d };
  }
  if (p.preset === "tf") {
    // Fonction de transfert : un bloc couché, comme sur un schéma-bloc, assez large pour la fraction écrite dans le nom.
    const fm = layoutFormula(p.title, fonts, NAME_SIZE);
    return { w: snapUp(Math.max(4 * PITCH, fm.w + 8)), h: Math.max(2 * PITCH, needLR, snapUp(fm.h + 2)) };
  }
  if (p.gate) {
    // Porte logique : proportions du symbole normalisé (le nom se resserre pour tenir dedans).
    let w = (p.gate === "buf" ? 2 : p.gate === "not" ? 3 : 4) * PITCH;
    if (tb) w = Math.ceil(Math.max(w, needTB) / (2 * PITCH)) * 2 * PITCH;
    return { w, h: Math.max(2 * PITCH, needLR) };
  }
  const glyph = p.glyph ? width(fonts, GLYPH_FONT, GLYPH_SIZE, p.glyph) : 0;
  let w = snapUp(Math.max(15, nw + 3, glyph + 4));
  // Ports en haut ou en bas : largeur multiple de 2 pas, pour que le port du milieu tombe sur la grille.
  if (tb) w = Math.max(w, needTB);
  if (tb || p.form === "mux") w = Math.ceil(w / (2 * PITCH)) * 2 * PITCH;
  // Nom sur plusieurs lignes : de la hauteur pour elles (et pour le symbole s'il y en a un).
  const lines = titleLines(p.title).length;
  return { w, h: Math.max(4 * PITCH, needLR, lines > 1 ? snapUp(lines * NAME_LEADING + (p.glyph ? 11 : 4)) : 0) };
}

function compactScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const t = textScale(o), portSize = PORT_SIZE * t, nameSize = NAME_SIZE * t, subwSize = SUBW_SIZE * t, glyphSize = GLYPH_SIZE * t;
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
    case "sum":
    case "mixer":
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
  // Cercle de schéma : trait seul, sans aplat.
  const roundInk = typeof o.style.color === "string" && COLOR.test(o.style.color) ? o.style.color : ROUND_INK;
  if (round(p)) paths.push(base(body, null, roundInk, { width: 0.45 }));
  else paths.push(base(body, solid ? color : mix("#FFFFFF", color, 0.1), null));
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
  if (!solid && !round(p)) paths.push(base(body, null, border));

  // Symbole au centre et nom en bas ; sans symbole, nom au centre. Largeur de bus en indice, atténuée.
  // Bloc rétréci sous sa taille confortable : symbole et nom réduits ; trop bas pour les deux, seul le symbole reste.
  if (p.form === "mixer") {
    // Croix à 45° dont les bras touchent le cercle.
    const d = Math.min(w, h) / 2 * Math.SQRT1_2, cx = w / 2, cy2 = h / 2;
    paths.push(base(`M${f(cx - d)} ${f(cy2 - d)}L${f(cx + d)} ${f(cy2 + d)}M${f(cx + d)} ${f(cy2 - d)}L${f(cx - d)} ${f(cy2 + d)}`, null, roundInk, { width: 0.45 }));
  }
  const glyph = p.glyph && !arrow && !g && p.form !== "const" && !round(p) ? p.glyph : "";
  const low = !!glyph && h < 4 * PITCH - 1e-6;
  if (glyph) {
    const gw = width(fonts, GLYPH_FONT, glyphSize, glyph);
    const gs = glyphSize * Math.min(1, low ? h / (4 * PITCH) : 1, gw > 0 ? (w - 2) / gw : 1);
    fragments.push({ text: glyph, font: GLYPH_FONT, size: gs, color: fg, x: w / 2 - width(fonts, GLYPH_FONT, gs, glyph) / 2, y: baseline(fonts, GLYPH_FONT, gs, low ? h / 2 : h * 0.4) });
  }
  const xMid = g ? g.textX : arrow ? (w - tip) / 2 + 0.3 : w / 2;
  const lines = titleLines(p.title), lead = NAME_LEADING * t;
  // Sans symbole, les lignes sont centrées ; avec un symbole, la dernière ligne est au bas du bloc.
  const nameY = glyph ? h - 3.6 - (lines.length - 1) * lead : cy - ((lines.length - 1) * lead) / 2;
  const bw = busWidth(p), nw0 = nameWidth(p, fonts) * t;
  const room = g ? g.room : arrow ? w - tip - 1.5 : p.form === "const" ? w * 0.8 : w - 2;
  const k = nw0 <= room ? 1 : Math.max(0.55, room / nw0), ns = nameSize * k, sw = subwSize * k, nw = nw0 * k;
  if (p.preset === "tf") {
    const fm = layoutFormula(p.title, fonts, nameSize);
    const fit = Math.min(1, (w - 2) / fm.w, (h - 2) / fm.h);
    const drawn = fm.draw(w / 2, h / 2, fg, fit);
    fragments.push(...drawn.fragments);
    for (const [x1, x2, y] of drawn.bars) paths.push(base(`M${f(x1)} ${f(y)}L${f(x2)} ${f(y)}`, null, fg, { width: 0.3 }));
  } else if (p.title && !low && !round(p)) {
    lines.forEach((line, i) => {
      if (!line) return;
      const lw = width(fonts, NAME_FONT, ns, line), lx = xMid - ((i === lines.length - 1 && bw > 1 ? nw : lw)) / 2, by = baseline(fonts, NAME_FONT, ns, nameY + i * lead * k);
      fragments.push({ text: line, font: NAME_FONT, size: ns, color: fg, x: lx, y: by });
      if (bw > 1 && i === lines.length - 1) fragments.push({ text: String(bw), font: PORT_FONT, size: sw, color: mix(fg, solid ? color : "#FFFFFF", 0.35), x: lx + lw + 0.6 * k, y: by + 0.5 * k });
    });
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
    const name = portLabel(p, pl, portSize, fonts);
    if (name) fragments.push({ text: name.text, font: PORT_FONT, size: name.size, color: "#475569", x: name.x, y: name.y });
    if (pt.clock) {
      const k = CLOCK, a = 1.15;
      const d = pl.nx ? `M${f(x)} ${f(y - a)}L${f(x - pl.nx * k)} ${f(y)}L${f(x)} ${f(y + a)}` : `M${f(x - a)} ${f(y)}L${f(x)} ${f(y - pl.ny * k)}L${f(x + a)} ${f(y)}`;
      paths.push(base(d, null, fg, { width: 0.25 }));
    }
  }
  return { paths, fragments };
}

/** Nom d'un port tel qu'il est dessiné, à l'extérieur du bloc (`y` : ligne de base), ou null s'il n'est pas écrit. */
function portLabel(p: BlockProps, pl: PortPlace, portSize: number, fonts: FontSet) {
  if (p.hidePortNames || p.form === "input" || p.form === "output" || p.form === "const") return null;
  const { port: pt, x, y } = pl;
  const text = pt.bits ? (pt.bits[0] === pt.bits[1] ? `[${pt.bits[0]}]` : `[${pt.bits[0]}:${pt.bits[1]}]`) : pt.name;
  const size = portSize * (round(p) ? 1.25 : 0.82), tw = width(fonts, PORT_FONT, size, text);
  const at = pl.nx < 0 ? { x: x - 1 - tw, y: y - 1.4 } : pl.nx > 0 ? { x: x + 1, y: y - 1.4 } : pl.ny < 0 ? { x: x + 1, y: y - 1 } : { x: x + 1, y: y + 2.4 };
  return { text, size, width: tw, ...at };
}

/**
 * Port visé par un point du bloc (repère de l'objet) : sa pastille ou son nom écrit, rien d'autre. L'intérieur du
 * bloc reste au titre.
 */
export function portHit(o: SpecObject, u: number, v: number, fonts: FontSet): string | null {
  const p = blockProps(o);
  let best: { id: string; d: number } | null = null;
  for (const pl of portPlaces(o)) {
    const name = portLabel(p, pl, PORT_SIZE * textScale(o), fonts), d = Math.hypot(u - pl.x, v - pl.y);
    const onName = !!name && u >= name.x - 0.3 && u <= name.x + name.width + 0.3 && v >= name.y - name.size && v <= name.y + name.size * 0.35;
    if ((onName || d <= PORT_R + 0.7) && (!best || d < best.d)) best = { id: pl.port.id, d };
  }
  return best?.id ?? null;
}

/**
 * Symbole d'une porte dans la boîte w × h (sortie au milieu du bord droit) : corps, arc arrière du OU exclusif,
 * bulle d'inversion, abscisse du dos à une hauteur donnée (pour prolonger les entrées), place pour le nom.
 */
function gateShape(gate: GateKind, w: number, h: number): { body: string; back?: string; bubble?: { x: number; r: number }; inset: (y: number) => number; textX: number; room: number } {
  const inv = gate === "nand" || gate === "nor" || gate === "xnor" || gate === "not";
  const r = Math.min(1.2, w * 0.08), bx = inv ? w - 2 * r : w;
  const bubble = inv ? { x: bx + r, r } : undefined;
  if (gate === "buf") {
    // Gain / tampon : triangle aux coins arrondis.
    return { body: roundedPolygon([[0, 0], [bx, h / 2], [0, h]], Math.min(1.4, h * 0.14)), inset: () => 0, textX: bx * 0.36, room: bx * 0.5 };
  }
  if (gate === "not") {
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

/** Polygone aux sommets arrondis : on quitte chaque côté à `r` du sommet. */
function roundedPolygon(pts: [number, number][], r: number): string {
  const toward = (a: [number, number], b: [number, number]): [number, number] => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = Math.min(r, d / 2) / d;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  const at = (p: [number, number]) => `${f(p[0])} ${f(p[1])}`;
  const mix2 = (a: [number, number], v: [number, number]): [number, number] => [a[0] + (v[0] - a[0]) * 2 / 3, a[1] + (v[1] - a[1]) * 2 / 3];
  let d = "";
  pts.forEach((v, i) => {
    const a = toward(v, pts[(i + pts.length - 1) % pts.length]!), b = toward(v, pts[(i + 1) % pts.length]!);
    d += `${i ? "L" : "M"}${at(a)}C${at(mix2(a, v))} ${at(mix2(b, v))} ${at(b)}`;
  });
  return `${d}Z`;
}

function ellipse(w: number, h: number): string {
  const rx = w / 2, ry = h / 2, kx = rx * K, ky = ry * K;
  return `M${f(rx)} 0C${f(rx + kx)} 0 ${f(w)} ${f(ry - ky)} ${f(w)} ${f(ry)}C${f(w)} ${f(ry + ky)} ${f(rx + kx)} ${f(h)} ${f(rx)} ${f(h)}`
    + `C${f(rx - kx)} ${f(h)} 0 ${f(ry + ky)} 0 ${f(ry)}C0 ${f(ry - ky)} ${f(rx - kx)} 0 ${f(rx)} 0Z`;
}
