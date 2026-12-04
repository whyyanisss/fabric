import type { Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM } from "../text/styles.ts";
import type { ScenePath } from "../shapes/shapes.ts";

/**
 * Champs de bits (0.21) : découpage d'un bus, d'un registre ou d'un format d'instruction. Une bande de cases, bit de
 * poids fort à gauche ; indices des bits au-dessus, nom de chaque champ dedans, valeur et largeur en option. Les bits
 * qu'aucun champ ne couvre sont dessinés hachurés (réservés).
 *
 * Texte du panneau, un champ par ligne : `nom [msb:lsb]`, `nom [b]` ou `nom largeur` (rangé après le précédent),
 * suivi au besoin de `= valeur` et d'une couleur `#3`…`#9`. Le nom `-` marque un champ réservé.
 */

export interface BitField { name: string; msb: number; lsb: number; value?: string; color?: string }
export interface BitfieldProps {
  fields: BitField[];
  /** Nom du bus, écrit à gauche de la première rangée. */
  bus?: string;
  /** Largeur d'un bit (mm) ; absente : automatique (rangée d'environ 128 mm, de 4 à 10 mm par bit). */
  bitW?: number;
  /** Bits par rangée (absent : tout sur une rangée). */
  lane?: number;
  /** Indices : aux bords des champs (défaut) ou sur chaque bit. */
  indices?: "edges" | "all";
  /** Largeur en bits sous chaque champ. */
  widths?: boolean;
  /** Largeur du bus en bits, comptée depuis le bit le plus faible (bits libres au-dessus des champs : réservés). */
  size?: number;
  /**
   * Style : « bar » = barre arrondie aux cases pleines colorées, noms en blanc, indices dessous (comme la barre de
   * Venturi) ; absent = registre (cases blanches, indices au-dessus).
   */
  look?: "bar";
  /** Échelle de la hauteur et des textes (poignées de l'objet) ; la largeur d'un bit se règle à part. */
  zoom?: number;
  /** Bit le plus faible du bus (absent : celui du champ le plus bas, ou 0). */
  base?: number;
}
export const bitfieldProps = (o: { props: Record<string, unknown> }) => o.props as unknown as BitfieldProps;

export const MAX_BIT = 1023;
const INK = "#111827", MUTED = "#64748B", LINE = 0.3;
const NAME_FONT: FontKey = "sans-regular", NAME_SIZE = 8 * PT_MM, MONO: FontKey = "mono-regular", IDX_SIZE = 5.5 * PT_MM, VAL_SIZE = 6.5 * PT_MM, BUS_SIZE = 8 * PT_MM;
const IDX_H = 3.2, CELL_H = 7, CELL_HV = 10, W_H = 3.4, ROW_GAP = 2.5;
/** Fonds, mêmes teintes que les valeurs de bus des chronogrammes. */
export const FIELD_FILL: Record<string, string> = { "2": "#FFFFFF", "3": "#FEF9C3", "4": "#FFEDD5", "5": "#DBEAFE", "6": "#DCFCE7", "7": "#F3E8FF", "8": "#FCE7F3", "9": "#E0F2FE" };

export const BITFIELD_PRESETS: { id: string; label: string; bus: string; text: string }[] = [
  { id: "mips-r", label: "MIPS, type R", bus: "instr", text: "opcode [31:26]\nrs [25:21]\nrt [20:16]\nrd [15:11]\nshamt [10:6]\nfunct [5:0]" },
  { id: "mips-i", label: "MIPS, type I", bus: "instr", text: "opcode [31:26]\nrs [25:21]\nrt [20:16]\nimmediate [15:0]" },
  { id: "rv-i", label: "RISC-V, type I", bus: "instr", text: "imm[11:0] [31:20]\nrs1 [19:15]\nfunct3 [14:12]\nrd [11:7]\nopcode [6:0]" },
  { id: "rv-s", label: "RISC-V, type S", bus: "instr", text: "imm[11:5] [31:25]\nrs2 [24:20]\nrs1 [19:15]\nfunct3 [14:12]\nimm[4:0] [11:7]\nopcode [6:0]" },
  { id: "cache", label: "Adresse (cache)", bus: "addr", text: "tag [31:12] #5\nindex [11:4] #3\noffset [3:0] #6" },
  { id: "reg8", label: "Registre de contrôle 8 bits", bus: "CTRL", text: "EN [7]\nIE [6]\n- [5:2]\nMODE [1:0] = 01" }
];

const f = (n: number) => +n.toFixed(3);
const width = (fonts: FontSet, key: FontKey, size: number, s: string) => (fonts[key].advance(s) / fonts[key].unitsPerEm) * size;

/* ---------- Texte ---------- */

const LINE_RE = /^\s*(.*?)\s*(?:\[\s*(\d+)\s*(?::\s*(\d+)\s*)?\]|(?<=^|\s)(\d+))?\s*(?:=\s*(.*?))?\s*(?:#([2-9]))?\s*$/;

/** Texte du panneau → champs. Les erreurs (ligne illisible, largeur manquante) sont rendues à part. */
export function textToFields(text: string): { fields: BitField[]; errors: string[] } {
  type Raw = { name: string; msb?: number; lsb?: number; w?: number; value?: string; color?: string; line: number };
  const raws: Raw[] = [], errors: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const m = LINE_RE.exec(line);
    if (!m) { errors.push(`Ligne ${i + 1} illisible`); return; }
    const [, name = "", a, b, w, value, color] = m;
    const r: Raw = { name: name === "-" ? "" : name, line: i + 1, ...(value ? { value } : {}), ...(color ? { color } : {}) };
    if (a !== undefined) { const x = +a, y = b !== undefined ? +b : x; r.msb = Math.max(x, y); r.lsb = Math.min(x, y); }
    else if (w !== undefined) r.w = +w;
    else { errors.push(`Ligne ${i + 1} : position [msb:lsb] ou largeur attendue`); return; }
    if ((r.w !== undefined && (r.w < 1 || r.w > MAX_BIT + 1)) || (r.msb ?? 0) > MAX_BIT) { errors.push(`Ligne ${i + 1} : bits de 0 à ${MAX_BIT}`); return; }
    raws.push(r);
  });
  // Largeurs seules : rangées à la suite, du poids fort vers le poids faible. Celles qui précèdent le premier champ
  // placé se rangent au-dessus de lui ; sans aucun champ placé, la dernière finit au bit 0.
  const first = raws.findIndex(r => r.msb !== undefined);
  const lead = raws.slice(0, first < 0 ? raws.length : first).reduce((s, r) => s + (r.w ?? 0), 0);
  let cursor = (first < 0 ? 0 : raws[first]!.msb! + 1) + lead - 1;
  const fields: BitField[] = [];
  for (const r of raws) {
    let msb: number, lsb: number;
    if (r.msb !== undefined) { msb = r.msb; lsb = r.lsb!; }
    else { msb = cursor; lsb = cursor - r.w! + 1; }
    if (lsb < 0 || msb > MAX_BIT) { errors.push(`Ligne ${r.line} : déborde sous le bit 0`); continue; }
    cursor = lsb - 1;
    fields.push({ name: r.name, msb, lsb, ...(r.value ? { value: r.value } : {}), ...(r.color ? { color: r.color } : {}) });
  }
  return { fields, errors };
}

export function fieldsToText(fields: BitField[]): string {
  return [...fields].sort((a, b) => b.msb - a.msb).map(x =>
    `${x.name || "-"} [${x.msb === x.lsb ? x.msb : `${x.msb}:${x.lsb}`}]${x.value ? ` = ${x.value}` : ""}${x.color ? ` #${x.color}` : ""}`).join("\n");
}

/** Bits du bus : du plus fort des champs au plus faible (0 à 7 sans champ). */
export function busRange(p: BitfieldProps): { hi: number; lo: number } {
  const lo = Math.min(p.base ?? MAX_BIT, ...p.fields.map(x => x.lsb), p.base === undefined && !p.fields.length ? 0 : MAX_BIT);
  const hi = Math.max(lo + (p.size ?? (p.fields.length ? 1 : 8)) - 1, ...p.fields.map(x => x.msb));
  return { hi, lo };
}

/** Défauts à signaler dans le panneau : champs qui se chevauchent. */
export function bitfieldIssues(p: BitfieldProps): string[] {
  const s = [...p.fields].sort((a, b) => b.msb - a.msb), out: string[] = [];
  for (let i = 1; i < s.length; i++) if (s[i]!.msb >= s[i - 1]!.lsb) out.push(`${s[i - 1]!.name || "réservé"} et ${s[i]!.name || "réservé"} se chevauchent (bit ${s[i]!.msb})`);
  return out;
}

/* ---------- Mise en page ---------- */

/** Bits par rangée. */
export function laneBits(p: BitfieldProps): number {
  const { hi, lo } = busRange(p), total = hi - lo + 1;
  return p.lane && p.lane < total ? p.lane : total;
}
/** Largeur d'un bit : choisie, sinon automatique. */
export const bitWidth = (p: BitfieldProps) => p.bitW ?? Math.min(10, Math.max(4, Math.floor(256 / laneBits(p)) / 2));

interface Piece { field: BitField | null; msb: number; lsb: number }
interface Lane { msb: number; lsb: number; pieces: Piece[]; top: number }
export interface BitfieldLayout { w: number; h: number; busW: number; cellH: number; idxH: number; wH: number; z: number; cellTop: number; lanes: Lane[] }

/** Géométrie verticale (sans les polices) : décalage des cases dans une rangée, hauteurs. */
function vertical(p: BitfieldProps) {
  const z = p.zoom ?? 1, idxH = IDX_H * z, wH = W_H * z, gap = ROW_GAP * z, bar = p.look === "bar";
  const cellH = (p.fields.some(x => x.value) ? CELL_HV : CELL_H) * z;
  return { z, idxH, wH, gap, cellH, cellTop: bar ? 0 : idxH, rowH: idxH + cellH + (p.widths && !bar ? wH : 0) };
}

/** Haut des cases de la première rangée et bas de celles de la dernière (accroches des fils en haut et en bas). */
export function cellEdges(p: BitfieldProps): { top: number; bottom: number } {
  const v = vertical(p), { hi, lo } = busRange(p), n = Math.ceil((hi - lo + 1) / laneBits(p));
  return { top: v.cellTop, bottom: (n - 1) * (v.rowH + v.gap) + v.cellTop + v.cellH };
}

export function layoutBitfield(p: BitfieldProps, fonts: FontSet): BitfieldLayout {
  const { hi, lo } = busRange(p), bw = bitWidth(p), per = laneBits(p);
  const { z, idxH, wH, gap, cellH, cellTop, rowH } = vertical(p);
  const busW = p.bus ? f(width(fonts, NAME_FONT, BUS_SIZE * z, p.bus) + 3 * z) : 0;
  // Champs triés, trous comblés par des cases réservées, puis découpés aux limites des rangées.
  const sorted = [...p.fields].sort((a, b) => b.msb - a.msb), cover: Piece[] = [];
  let next = hi;
  for (const x of sorted) {
    if (x.lsb > next) continue; // déjà couvert (chevauchement)
    if (x.msb < next) cover.push({ field: null, msb: next, lsb: x.msb + 1 });
    const msb = Math.min(x.msb, next);
    if (msb >= x.lsb) cover.push({ field: x, msb, lsb: x.lsb });
    next = Math.min(next, x.lsb - 1);
  }
  if (next >= lo) cover.push({ field: null, msb: next, lsb: lo });
  const lanes: Lane[] = [];
  for (let k = 0, m = hi; m >= lo; k++, m -= per) {
    const l = Math.max(lo, m - per + 1);
    lanes.push({ msb: m, lsb: l, top: k * (rowH + gap), pieces: cover.filter(c => c.msb >= l && c.lsb <= m).map(c => ({ ...c, msb: Math.min(c.msb, m), lsb: Math.max(c.lsb, l) })) });
  }
  return { w: f(busW + per * bw + 1), h: f(lanes.length * rowH + (lanes.length - 1) * gap + 0.5), busW, cellH, idxH, wH, z, cellTop, lanes };
}

/**
 * Taille voulue (poignées de l'objet) → réglages : la hauteur donne l'échelle (textes compris), la largeur celle d'un
 * bit. Bornes : échelle de 0,2 à 5, bit de 0,3 à 20 mm.
 */
export function sizeBitfield(p: BitfieldProps, fonts: FontSet, w: number, h: number): BitfieldProps {
  const one = layoutBitfield({ ...p, zoom: 1 }, fonts);
  const zoom = Math.round(Math.max(0.2, Math.min(5, (h - 0.5) / (one.h - 0.5))) * 100) / 100;
  const busW = layoutBitfield({ ...p, zoom }, fonts).busW;
  const bitW = Math.round(Math.max(0.3, Math.min(20, (w - busW - 1) / laneBits(p))) * 100) / 100;
  return { ...p, zoom: zoom === 1 ? undefined : zoom, bitW };
}

export function fitBitfield(o: SpecObject, fonts: FontSet): void {
  const l = layoutBitfield(bitfieldProps(o), fonts);
  o.w = l.w; o.h = l.h;
}

/** Barre posée par défaut : 32 bits en 4 octets, à redécouper à la souris. */
export const NEW_BUS = { bus: "", text: "b3 [31:24]\nb2 [23:16]\nb1 [15:8]\nb0 [7:0]" };

export function createBitfield(page: Id, x: number, y: number, fonts: FontSet, preset: { bus: string; text: string } = NEW_BUS): SpecObject {
  const o: SpecObject = { id: newId("o"), page, type: "bitfield", x, y, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { fields: textToFields(preset.text).fields, ...(preset.bus ? { bus: preset.bus } : {}), ...(preset === NEW_BUS ? { look: "bar" } : {}) }, style: {} };
  fitBitfield(o, fonts);
  return o;
}

/* ---------- Scène ---------- */

const stroke = (d: string, w = LINE, color = INK): ScenePath => ({ d, fill: null, fillOpacity: 1, stroke: color, width: w, dash: null, cap: "butt", opacity: 1 });
const fill = (d: string, color: string): ScenePath => ({ d, fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });

/** Fonds pleins du style barre : couleur choisie (#2…#9), sinon une couleur par champ, du poids fort au poids faible. */
const BAR_FILL: Record<string, string> = { "2": "#64748B", "3": "#EAB308", "4": "#F59E0B", "5": "#3B82F6", "6": "#22C55E", "7": "#A855F7", "8": "#EC4899", "9": "#0EA5E9" };
const BAR_AUTO = ["#3B82F6", "#22C55E", "#F59E0B", "#A855F7", "#EC4899", "#14B8A6", "#EF4444", "#84CC16"];
const BAR_FREE = "#374151";

/** Tracé d'un rectangle aux coins gauches et / ou droits arrondis. */
function roundRect(x0: number, y0: number, x1: number, y1: number, r: number, left: boolean, right: boolean): string {
  const a = left ? r : 0, b = right ? r : 0;
  return `M${f(x0 + a)} ${f(y0)}H${f(x1 - b)}${b ? `Q${f(x1)} ${f(y0)} ${f(x1)} ${f(y0 + b)}` : ""}V${f(y1 - b)}${b ? `Q${f(x1)} ${f(y1)} ${f(x1 - b)} ${f(y1)}` : ""}`
    + `H${f(x0 + a)}${a ? `Q${f(x0)} ${f(y1)} ${f(x0)} ${f(y1 - a)}` : ""}V${f(y0 + a)}${a ? `Q${f(x0)} ${f(y0)} ${f(x0 + a)} ${f(y0)}` : ""}Z`;
}

function barScene(p: BitfieldProps, L: BitfieldLayout, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[] } {
  const bw = bitWidth(p), z = L.z, paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const NS = NAME_SIZE * z, VS = VAL_SIZE * 0.9 * z, IS = IDX_SIZE * z, BS = BUS_SIZE * z, BOLD: FontKey = "sans-semibold";
  const mid = (key: FontKey, size: number, y: number) => { const m = fonts[key]; return y + (m.ascent / m.unitsPerEm) * size * 0.36; };
  const put = (t: string, key: FontKey, size: number, x: number, y: number, color: string, align: "l" | "c" | "r" = "c") => {
    const tw = width(fonts, key, size, t);
    fragments.push({ text: t, font: key, size, color, x: f(align === "l" ? x : align === "r" ? x - tw : x - tw / 2), y: f(y) });
  };
  const fitText = (t: string, key: FontKey, size: number, room: number) => { const tw = width(fonts, key, size, t); return tw <= room ? size : size * room / tw >= size * 0.5 ? size * room / tw : 0; };
  const named = [...p.fields].filter(x => x.name).sort((a, b) => b.msb - a.msb);
  const colorOf = (x: BitField | null) => (!x || !x.name ? BAR_FREE : x.color ? BAR_FILL[x.color] ?? BAR_FREE : BAR_AUTO[named.indexOf(x) % BAR_AUTO.length]!);
  // Angles vifs, sans trait entre les bits : une case = un champ.
  L.lanes.forEach((lane, k) => {
    const y0 = lane.top + L.cellTop, y1 = y0 + L.cellH;
    const X = (bit: number) => L.busW + (lane.msb - bit) * bw;
    if (k === 0 && p.bus) put(p.bus, NAME_FONT, BS, 0.5 * z, mid(NAME_FONT, BS, (y0 + y1) / 2), INK, "l");
    let seps = "";
    lane.pieces.forEach((c, i) => {
      const xa = X(c.msb), xb = X(c.lsb) + bw;
      paths.push(fill(roundRect(xa, y0, xb, y1, 0, false, false), colorOf(c.field)));
      if (i > 0) seps += `M${f(xa)} ${f(y0)}V${f(y1)}`;
      const room = xb - xa - 1.2 * z;
      if (c.field?.name) {
        const s = fitText(c.field.name, BOLD, NS, room), cy = c.field.value ? y0 + L.cellH * 0.38 : (y0 + y1) / 2;
        if (s) put(c.field.name, BOLD, s, (xa + xb) / 2, mid(BOLD, s, cy), "#FFFFFF");
      }
      if (c.field?.value) {
        const s = fitText(c.field.value, MONO, VS, room);
        if (s) put(c.field.value, MONO, s, (xa + xb) / 2, mid(MONO, s, y0 + L.cellH * 0.72), "#FFFFFF");
      }
    });
    if (seps) paths.push({ ...stroke(seps, 0.3 * z, "#000000"), opacity: 0.35 });
    // Indices sous la barre : ses deux bouts (bords de chaque champ avec « Indices : tous »).
    // Avec « tous » : le bit de poids fort de chaque champ, au début de sa case (omis s'il touche le précédent).
    const iy = y1 + L.idxH * 0.82, xs = L.busW, xe = X(lane.lsb) + bw, tw = (t: string) => width(fonts, MONO, IS, t);
    const end = String(lane.lsb), endX = xe - tw(end);
    put(String(lane.msb), MONO, IS, xs, iy, MUTED, "l");
    let right = xs + tw(String(lane.msb));
    if (p.indices === "all") for (const c of lane.pieces) {
      const t = String(c.msb), x = X(c.msb) + 0.3 * z;
      if (c.msb === lane.msb || x < right + 0.8 * z || x + tw(t) > endX - 0.8 * z) continue;
      put(t, MONO, IS, x, iy, MUTED, "l");
      right = x + tw(t);
    }
    put(end, MONO, IS, xe, iy, MUTED, "r");
  });
  return { paths, fragments };
}

export function bitfieldScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  if (bitfieldProps(o).look === "bar") {
    const p = bitfieldProps(o), L = layoutBitfield(p, fonts);
    return { ...barScene(p, L, fonts), height: L.h };
  }
  const p = bitfieldProps(o), L = layoutBitfield(p, fonts), bw = bitWidth(p), z = L.z;
  const NS = NAME_SIZE * z, VS = VAL_SIZE * z, IS = IDX_SIZE * z, BS = BUS_SIZE * z;
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const mid = (key: FontKey, size: number, y: number) => { const m = fonts[key]; return y + (m.ascent / m.unitsPerEm) * size * 0.36; };
  const text = (t: string, key: FontKey, size: number, cx: number, y: number, color = INK) => fragments.push({ text: t, font: key, size, color, x: f(cx - width(fonts, key, size, t) / 2), y: f(y) });
  // Texte réduit pour tenir dans `room` (jusqu'à 55 %), omis au-delà.
  const fitText = (t: string, key: FontKey, size: number, room: number) => { const tw = width(fonts, key, size, t); return tw <= room ? size : size * room / tw >= size * 0.55 ? size * room / tw : 0; };
  L.lanes.forEach((lane, k) => {
    const y0 = lane.top + L.cellTop, y1 = y0 + L.cellH;
    const X = (bit: number) => L.busW + (lane.msb - bit) * bw; // bord gauche du bit
    if (k === 0 && p.bus) fragments.push({ text: p.bus, font: NAME_FONT, size: BS, color: INK, x: 0.5 * z, y: f(mid(NAME_FONT, BS, (y0 + y1) / 2)) });
    let ticks = "";
    const idx = new Set<number>();
    for (const c of lane.pieces) {
      const xa = X(c.msb), xb = X(c.lsb) + bw, rect = `M${f(xa)} ${f(y0)}H${f(xb)}V${f(y1)}H${f(xa)}Z`;
      if (c.field && c.field.name) paths.push(fill(rect, FIELD_FILL[c.field.color ?? ""] ?? "#FFFFFF"));
      else {
        // Réservé : hachures à 45°.
        paths.push(fill(rect, "#F3F4F6"));
        let h = "";
        const H = y1 - y0;
        for (let x = xa + 1; x < xb + H; x += 1.4) {
          const ax = Math.min(x, xb), ay = y0 + (x - ax), bx = Math.max(x - H, xa), by = y0 + (x - bx);
          if (ax - bx > 0.05) h += `M${f(ax)} ${f(ay)}L${f(bx)} ${f(by)}`;
        }
        if (h) paths.push(stroke(h, 0.15, "#9CA3AF"));
      }
      for (let b = c.msb; b > c.lsb; b--) { const x = f(X(b) + bw); ticks += `M${x} ${f(y0)}V${f(y0 + z)}M${x} ${f(y1)}V${f(y1 - z)}`; }
      paths.push(stroke(rect));
      if (p.indices === "all") for (let b = c.msb; b >= c.lsb; b--) idx.add(b);
      else { idx.add(c.msb); idx.add(c.lsb); }
      const room = xb - xa - 0.8;
      if (c.field?.name) {
        const s = fitText(c.field.name, NAME_FONT, NS, room);
        const cy = c.field.value ? y0 + L.cellH * 0.36 : (y0 + y1) / 2;
        if (s) text(c.field.name, NAME_FONT, s, (xa + xb) / 2, mid(NAME_FONT, s, cy));
      }
      if (c.field?.value) {
        const s = fitText(c.field.value, MONO, VS, room);
        if (s) text(c.field.value, MONO, s, (xa + xb) / 2, mid(MONO, s, y0 + L.cellH * 0.72), "#1D4ED8");
      }
      if (p.widths) text(String(c.msb - c.lsb + 1), NAME_FONT, IS, (xa + xb) / 2, mid(NAME_FONT, IS, y1 + L.wH / 2), MUTED);
    }
    if (ticks) paths.push(stroke(ticks, 0.15, "#94A3B8"));
    // Indices : réduits si les bits sont étroits (tous les indices, ou bits très fins).
    const s = Math.min(IS, IS * bw / (p.indices === "all" ? 3.2 : 2.4));
    for (const b of idx) text(String(b), MONO, s, X(b) + bw / 2, lane.top + L.cellTop - 0.8 * z, MUTED);
  });
  return { paths, fragments, height: L.h };
}

/* ---------- Édition visuelle ---------- */

/** Bit sous un point du repère de l'objet (dans les cases seulement), ou null. */
export function bitAt(p: BitfieldProps, fonts: FontSet, x: number, y: number): number | null {
  const L = layoutBitfield(p, fonts), bw = bitWidth(p);
  for (const lane of L.lanes) {
    const y0 = lane.top + L.cellTop;
    if (y < y0 || y > y0 + L.cellH) continue;
    const i = Math.floor((x - L.busW) / bw);
    return i < 0 || i > lane.msb - lane.lsb ? null : lane.msb - i;
  }
  return null;
}

/** Bit le plus proche d'un point (glisser qui sort des cases). */
export function nearestBit(p: BitfieldProps, fonts: FontSet, x: number, y: number): number {
  const L = layoutBitfield(p, fonts), bw = bitWidth(p);
  let lane = L.lanes[0]!;
  for (const l of L.lanes) if (y >= l.top) lane = l;
  return lane.msb - Math.max(0, Math.min(lane.msb - lane.lsb, Math.floor((x - L.busW) / bw)));
}

/** Frontière (entre les bits k et k-1) la plus proche d'un point : k. */
export function nearestEdge(p: BitfieldProps, fonts: FontSet, x: number, y: number): number {
  const L = layoutBitfield(p, fonts), bw = bitWidth(p);
  let lane = L.lanes[0]!;
  for (const l of L.lanes) if (y >= l.top) lane = l;
  return lane.msb + 1 - Math.max(0, Math.min(lane.msb - lane.lsb + 1, Math.round((x - L.busW) / bw)));
}

type Rect = { x: number; y: number; w: number; h: number };
/** Rectangles (repère de l'objet) des bits a..b, un par rangée. */
export function bitBoxes(p: BitfieldProps, fonts: FontSet, a: number, b: number): Rect[] {
  const L = layoutBitfield(p, fonts), bw = bitWidth(p), hi = Math.max(a, b), lo = Math.min(a, b), out: Rect[] = [];
  for (const lane of L.lanes) {
    const m = Math.min(hi, lane.msb), l = Math.max(lo, lane.lsb);
    if (m >= l) out.push({ x: L.busW + (lane.msb - m) * bw, y: lane.top + L.cellTop, w: (m - l + 1) * bw, h: L.cellH });
  }
  return out;
}

/** Position (repère de l'objet) de la frontière entre les bits k et k-1, dans chaque rangée où elle tombe. */
export function edgeSpots(p: BitfieldProps, fonts: FontSet, k: number): { x: number; y: number; h: number }[] {
  const L = layoutBitfield(p, fonts), bw = bitWidth(p);
  return L.lanes.filter(l => k <= l.msb && k - 1 >= l.lsb).map(l => ({ x: L.busW + (l.msb - k + 1) * bw, y: l.top + L.cellTop, h: L.cellH }));
}

export const fieldAt = (p: BitfieldProps, bit: number) => p.fields.find(x => bit <= x.msb && bit >= x.lsb) ?? null;
const sortFields = (fs: BitField[]) => [...fs].sort((a, b) => b.msb - a.msb);
/** Étendue du bus figée (size, base) : effacer ou déplacer des champs ne la change pas. */
const frozen = (p: BitfieldProps) => { const r = busRange(p); return { size: r.hi - r.lo + 1, base: r.lo }; };

/** Retire les bits hi..lo des champs (un champ coupé en deux garde son nom des deux côtés). */
function carve(fields: BitField[], hi: number, lo: number): BitField[] {
  const out: BitField[] = [];
  for (const x of fields) {
    if (x.lsb > hi || x.msb < lo) { out.push(x); continue; }
    if (x.msb > hi) out.push({ ...x, lsb: hi + 1 });
    if (x.lsb < lo) out.push({ ...x, msb: lo - 1 });
  }
  return out;
}

/**
 * Nomme les bits a..b (ou change leur valeur, leur couleur). Si un champ occupe exactement ces bits, il est modifié ;
 * sinon un nouveau champ est créé et les champs voisins sont rognés. La largeur du bus ne change pas.
 */
export function setField(p: BitfieldProps, a: number, b: number, patch: { name?: string; value?: string; color?: string }): BitfieldProps {
  const hi = Math.max(a, b), lo = Math.min(a, b);
  const clean = (x: BitField): BitField => {
    const y = { ...x };
    if (!y.value) delete y.value;
    if (!y.color) delete y.color;
    return y;
  };
  const exact = p.fields.find(x => x.msb === hi && x.lsb === lo);
  if (exact) return { ...p, ...frozen(p), fields: sortFields(p.fields.map(x => (x === exact ? clean({ ...x, ...patch }) : x))) };
  const nf = clean({ name: patch.name ?? "", msb: hi, lsb: lo, ...(patch.value !== undefined ? { value: patch.value } : {}), ...(patch.color !== undefined ? { color: patch.color } : {}) });
  return { ...p, ...frozen(p), fields: sortFields([...carve(p.fields, hi, lo), nf]) };
}

/** Les bits a..b redeviennent réservés (hachurés). */
export function clearBits(p: BitfieldProps, a: number, b: number): BitfieldProps {
  return { ...p, ...frozen(p), fields: carve(p.fields, Math.max(a, b), Math.min(a, b)) };
}

/** Frontières déplaçables : k tel qu'un champ commence (lsb = k) ou finit (msb = k-1) entre les bits k et k-1. */
export function edges(p: BitfieldProps): number[] {
  const { hi, lo } = busRange(p), s = new Set<number>();
  for (const x of p.fields) { if (x.lsb > lo) s.add(x.lsb); if (x.msb < hi) s.add(x.msb + 1); }
  return [...s].sort((a, b) => b - a);
}

/** Bornes de la frontière k : chaque champ touché garde au moins un bit et n'en chevauche pas d'autre. */
export function edgeLimits(p: BitfieldProps, k: number): { min: number; max: number } {
  const { hi, lo } = busRange(p);
  const left = p.fields.find(x => x.lsb === k), right = p.fields.find(x => x.msb === k - 1);
  const above = p.fields.filter(x => x.lsb >= k && x !== left).reduce((m, x) => Math.min(m, x.lsb), hi + 1);
  const below = p.fields.filter(x => x.msb <= k - 1 && x !== right).reduce((m, x) => Math.max(m, x.msb + 1), lo);
  return { min: right ? right.lsb + 1 : below, max: left ? left.msb : above };
}

/** Déplace la frontière k vers n : le champ de gauche commence au bit n, celui de droite finit au bit n - 1. */
export function moveEdge(p: BitfieldProps, k: number, n: number): BitfieldProps {
  const { min, max } = edgeLimits(p, k), m = Math.max(min, Math.min(max, n));
  if (m === k) return p;
  return { ...p, ...frozen(p), fields: p.fields.map(x => (x.lsb === k ? { ...x, lsb: m } : x.msb === k - 1 ? { ...x, msb: m - 1 } : x)) };
}

/** Champ ou zone réservée qui contient un bit : ses bornes (une zone réservée est prise entière). */
export function pieceAt(p: BitfieldProps, bit: number): { msb: number; lsb: number; field: BitField | null } {
  const f = fieldAt(p, bit);
  if (f) return { msb: f.msb, lsb: f.lsb, field: f };
  const { hi, lo } = busRange(p);
  let a = bit, b = bit;
  while (a + 1 <= hi && !fieldAt(p, a + 1)) a++;
  while (b - 1 >= lo && !fieldAt(p, b - 1)) b--;
  return { msb: a, lsb: b, field: null };
}

/** Pièces (champs et zones réservées) dans l'ordre du dessin : poids fort d'abord. */
export function pieces(p: BitfieldProps): { msb: number; lsb: number; field: BitField | null }[] {
  const { hi, lo } = busRange(p), out: { msb: number; lsb: number; field: BitField | null }[] = [];
  for (let b = hi; b >= lo;) { const pc = pieceAt(p, b); out.push(pc); b = pc.lsb - 1; }
  return out;
}

/**
 * Coupe en deux, entre les bits k et k-1, le champ (ou la zone réservée) qui les contient : la partie haute garde
 * le nom, la partie basse le reprend (à renommer). Sans effet si k est déjà une frontière.
 */
export function splitAt(p: BitfieldProps, k: number): BitfieldProps {
  const f = fieldAt(p, k);
  if (!f || f.lsb > k - 1) return p;
  return { ...p, ...frozen(p), fields: sortFields([...p.fields.filter(x => x !== f), { ...f, lsb: k }, { ...f, msb: k - 1 }]) };
}

/**
 * Fusionne les deux pièces de part et d'autre de la frontière k : deux champs → un seul (nom, valeur et couleur du
 * champ de gauche) ; un champ et une zone réservée → le champ s'étend sur toute la zone.
 */
export function mergeAt(p: BitfieldProps, k: number): BitfieldProps {
  const { hi, lo } = busRange(p);
  if (k > hi || k - 1 < lo) return p;
  const a = pieceAt(p, k), b = pieceAt(p, k - 1);
  if (a.msb === b.msb) return p;
  const keep = a.field ?? b.field;
  if (!keep) return p;
  return { ...p, ...frozen(p), fields: sortFields([...p.fields.filter(x => x !== a.field && x !== b.field), { ...keep, msb: a.msb, lsb: b.lsb }]) };
}

/** Change la largeur du bus : bits ajoutés ou retirés du côté du poids fort (un champ trop haut est rogné). */
export function resizeBus(p: BitfieldProps, bits: number): BitfieldProps {
  const { lo } = busRange(p), n = Math.max(1, Math.min(MAX_BIT + 1 - lo, Math.round(bits)));
  return { ...p, size: n, base: lo, fields: carve(p.fields, MAX_BIT, lo + n) };
}

/* ---------- Validation ---------- */

export function validateBitfield(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (!Array.isArray(p.fields)) return [`${path}.props.fields : liste attendue`];
  (p.fields as Record<string, unknown>[]).forEach((x, i) => {
    const fp = `${path}.props.fields[${i}]`;
    if (!x || typeof x !== "object") return void e.push(`${fp} : objet attendu`);
    if (typeof x.name !== "string") e.push(`${fp}.name : texte attendu`);
    const ok = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_BIT;
    if (!ok(x.msb) || !ok(x.lsb) || (x.msb as number) < (x.lsb as number)) e.push(`${fp} : msb ≥ lsb, de 0 à ${MAX_BIT}, attendus`);
    if (x.value !== undefined && typeof x.value !== "string") e.push(`${fp}.value : texte attendu`);
    if (x.color !== undefined && !(typeof x.color === "string" && x.color in FIELD_FILL)) e.push(`${fp}.color : 2 à 9 attendu`);
  });
  if (p.bus !== undefined && typeof p.bus !== "string") e.push(`${path}.props.bus : texte attendu`);
  if (p.bitW !== undefined && (typeof p.bitW !== "number" || p.bitW < 0.3 || p.bitW > 20)) e.push(`${path}.props.bitW : largeur de 0,3 à 20 mm attendue`);
  if (p.lane !== undefined && !(Number.isInteger(p.lane) && (p.lane as number) >= 1 && (p.lane as number) <= MAX_BIT + 1)) e.push(`${path}.props.lane : entier attendu`);
  if (p.indices !== undefined && p.indices !== "edges" && p.indices !== "all") e.push(`${path}.props.indices : edges ou all attendu`);
  if (p.base !== undefined && !(Number.isInteger(p.base) && (p.base as number) >= 0 && (p.base as number) <= MAX_BIT)) e.push(`${path}.props.base : entier de 0 à ${MAX_BIT} attendu`);
  if (p.look !== undefined && p.look !== "bar") e.push(`${path}.props.look : "bar" attendu`);
  if (p.zoom !== undefined && (typeof p.zoom !== "number" || p.zoom < 0.2 || p.zoom > 5)) e.push(`${path}.props.zoom : échelle de 0,2 à 5 attendue`);
  if (p.size !== undefined && !(Number.isInteger(p.size) && (p.size as number) >= 1 && (p.size as number) <= MAX_BIT + 1)) e.push(`${path}.props.size : entier de 1 à ${MAX_BIT + 1} attendu`);
  if (p.widths !== undefined && typeof p.widths !== "boolean") e.push(`${path}.props.widths : booléen attendu`);
  return e;
}
