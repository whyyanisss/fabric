import { textScale } from "../text/styles.ts";
import type { Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import { bufferAt, droppedAt, jumpText, opcode, PLACES, receivedAt, rowsOf, totals } from "../../../../mips/src/core/chart.ts";
import { cellAt, stageNames, type Depth } from "../../../../mips/src/core/pipeline.ts";
import { readAsm, schedule, type Schedule } from "../../../../mips/src/core/schedule.ts";

/**
 * Schéma d'exécution d'un code MIPS32 : le chronogramme de l'Atelier MIPS32 (une colonne par cycle), dessiné sur
 * la page avec l'opcode seul au lieu de l'instruction entière, pour gagner de la largeur. Le placement et les textes
 * viennent de l'Atelier (schedule.ts, chart.ts) ; les couleurs sont celles de son thème clair.
 */

export interface AsmPipeProps {
  source: string;
  /** 5 ou 7 étages. */
  depth?: Depth;
  /** 1 : scalaire ; 2 : superscalaire à 2 voies. */
  ways?: 1 | 2;
  /** « none » : valeur d'une version précédente, traitée comme « bypass ». */
  dependencies?: "bypass" | "nobypass" | "none";
  /** Branchements et sauts pris. */
  taken?: boolean;
  /** L'instruction qui suit un branchement pris est exécutée (par défaut : oui). */
  delaySlot?: boolean;
  /** Flèches des envois (bypass), en plus des cases encadrées. */
  arrows?: boolean;
  /** Ligne « cycles · instructions · CPI ». */
  stats?: boolean;
  /** Largeur d'une case (mm). */
  cell?: number;
}
export const asmPipeProps = (o: { props: Record<string, unknown> }) => o.props as unknown as AsmPipeProps;

export const SAMPLE_ASM = `loop: lw    r8, 0(r4)
      addi  r9, r8, 1
      sw    r9, 0(r4)
      addiu r4, r4, 4
      bne   r4, r5, loop
      nop`;

/** Le SS2 du cours n'a que 5 étages. */
export const depthOf = (p: AsmPipeProps): Depth => (p.ways === 2 ? 5 : p.depth ?? 5);
export const scheduleOf = (p: AsmPipeProps): Schedule => schedule(readAsm(p.source), {
  depth: depthOf(p), ways: p.ways ?? 1, forwarding: p.dependencies !== "nobypass", taken: p.taken === true, delaySlot: p.delaySlot !== false
});

export const summary = (p: AsmPipeProps, s: Schedule): string => totals(s, p.ways ?? 1).map(t => t.text).join("");

const FONT: FontKey = "mono-regular", BOLD: FontKey = "mono-bold";
/** Un pixel de l'Atelier (cases de 34 × 20) à la taille normale du schéma (cases de 8 mm). */
const PX = 8 / 34;
const CODE_SIZE = 11 * PX, HEAD_SIZE = 10 * PX, STATS_SIZE = 11 * PX, PAD = 4 * PX, LINE_W = 0.12, STATS_H = 6;
// Thème clair de l'Atelier (sdk/theme.css), mélanges de mips.css calculés sur fond blanc.
const INK = "#17171A", MUTED = "#73737A", FAINT = "#B2B2B6", LINE = "#E7E7E4", LINE2 = "#D9D9D5", HEAD = "#FAFAF8", ACCENT = "#B4472F", DANGER = "#B4342A";
const FILL: Record<string, string> = { IFC: "#CAD7EE", DEC: "#E5D7C2", EXE: "#C8DFD0", MEM: "#DCD5F4", WBK: "#F0F0EE", X: "#EAC6C3" };
const f = (n: number) => +n.toFixed(3);
const width = (fonts: FontSet, key: FontKey, size: number, s: string) => (fonts[key].advance(s) / fonts[key].unitsPerEm) * size;

function layout(p: AsmPipeProps, fonts: FontSet) {
  const run = scheduleOf(p), rows = rowsOf(run.slots, p.ways ?? 1), cell = p.cell ?? 8, rowH = Math.max(4.2, cell * 20 / 34);
  const column = (title: string, size: number, texts: string[]) =>
    Math.ceil(Math.max(width(fonts, FONT, HEAD_SIZE, title), ...texts.map(t => width(fonts, FONT, size, t))) + 2 * PAD);
  const numW = column("#", CODE_SIZE, run.slots.map(s => String(s.n)));
  const left = numW + column("opcode", CODE_SIZE, run.slots.map(s => opcode(s.text)));
  const stats = p.stats !== false && run.instructions ? totals(run, p.ways ?? 1) : [];
  if (run.note) stats.push({ text: `${stats.length ? " · " : ""}${run.note}`, strong: false });
  const top = stats.length ? STATS_H : 0;
  const statsW = stats.reduce((sum, t) => sum + width(fonts, t.strong ? BOLD : FONT, STATS_SIZE, t.text), 2 * PAD);
  const right = left + Math.max(5, run.span) * cell, places = p.ways === 2 && run.slots.length ? PLACES : 0;
  return { run, rows, stats, numW, left, right, cell, rowH, top, places, w: f(Math.max(right, statsW)), h: f(top + (1 + places + Math.max(1, rows.length)) * rowH) };
}

export function fitAsmPipe(o: SpecObject, fonts: FontSet): void {
  const l = layout(asmPipeProps(o), fonts), k = textScale(o);
  o.w = l.w * k; o.h = l.h * k;
}

export function createAsmPipe(page: Id, x: number, y: number, fonts: FontSet, source = SAMPLE_ASM): SpecObject {
  const props: AsmPipeProps = { source, depth: 5, ways: 1, dependencies: "bypass", taken: false, delaySlot: true, arrows: false, stats: true, cell: 8 };
  const o: SpecObject = { id: newId("o"), page, type: "asmpipe", x, y, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { ...props }, style: {} };
  fitAsmPipe(o, fonts);
  return o;
}

const stroke = (d: string, w: number, color: string): ScenePath => ({ d, fill: null, fillOpacity: 1, stroke: color, width: w, dash: null, cap: "butt", opacity: 1 });
const fill = (d: string, color: string): ScenePath => ({ d, fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
const rect = (x: number, y: number, w: number, h: number) => `M${f(x)} ${f(y)}L${f(x + w)} ${f(y)}L${f(x + w)} ${f(y + h)}L${f(x)} ${f(y + h)}Z`;

/** Hachures d'une case d'attente : bandes obliques de 2 px tous les 5 px, coupées aux bords. */
function hatch(x: number, y: number, w: number, h: number): string {
  let d = "";
  for (let k = 3 * PX; k < w + h; k += 5 * PX) {
    const end = Math.min(k + 2 * PX, w + h), at = (px: number, py: number) => `${f(x + px)} ${f(y + py)}`;
    const up = (s: number) => at(Math.min(s, w), s - Math.min(s, w)), down = (s: number) => at(s - Math.min(s, h), Math.min(s, h));
    d += `M${up(k)}${k < w && end > w ? `L${at(w, 0)}` : ""}L${up(end)}L${down(end)}${k < h && end > h ? `L${at(0, h)}` : ""}L${down(k)}Z`;
  }
  return d;
}

export function asmPipeScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  const p = asmPipeProps(o), { run, rows, stats, numW, left, right, cell, rowH, top, places, h } = layout(p, fonts);
  const { span } = run, slots = rows.map(r => r.slot);
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const X = (cycle: number) => left + (cycle - 1) * cell;
  const Y = (row: number) => top + (1 + places + row) * rowH;
  const write = (text: string, font: FontKey, size: number, x: number, middle: number, color: string) => {
    if (text) fragments.push({ text, font, size, color, x, y: middle + (fonts[font].ascent / fonts[font].unitsPerEm) * size * 0.34 });
  };
  const centered = (text: string, font: FontKey, size: number, cx: number, middle: number, color: string) =>
    write(text, font, size, cx - width(fonts, font, size, text) / 2, middle, color);

  let at = PAD;
  for (const t of stats) {
    const font = t.strong ? BOLD : FONT;
    write(t.text, font, STATS_SIZE, at, STATS_H / 2, t.strong ? INK : MUTED);
    at += width(fonts, font, STATS_SIZE, t.text);
  }
  if (!slots.length) {
    write("Aucune instruction", FONT, CODE_SIZE, PAD, top + rowH / 2, MUTED);
    return { paths, fragments, height: h };
  }

  const columns = Math.max(5, span);
  paths.push(fill(rect(0, top, right, rowH), HEAD));
  write("#", FONT, HEAD_SIZE, numW - PAD - width(fonts, FONT, HEAD_SIZE, "#"), top + rowH / 2, MUTED);
  write("opcode", FONT, HEAD_SIZE, numW + PAD, top + rowH / 2, MUTED);
  for (let c = 1; c <= columns; c++) centered(String(c), FONT, Math.min(HEAD_SIZE, cell * 0.45), X(c) + cell / 2, top + rowH / 2, MUTED);

  // Superscalaire : le buffer d'instructions, une ligne par place, au-dessus du chronogramme comme dans le cours.
  let barred = "";
  if (places) {
    paths.push(fill(rect(0, Y(-places), right, places * rowH), HEAD));
    write("buffer", FONT, HEAD_SIZE, numW + PAD, Y(-places) + rowH / 2, MUTED);
    for (let k = 0; k < places; k++) write(String(k), FONT, HEAD_SIZE, numW - PAD - width(fonts, FONT, HEAD_SIZE, String(k)), Y(k - places) + rowH / 2, MUTED);
    for (let c = 1; c <= columns; c++) {
      const held = bufferAt(run.buffer, c);
      for (let k = 0; k < places; k++) {
        const b = held[k], dropped = !!b && droppedAt(b, c), op = b?.op ?? "-", size = Math.min(HEAD_SIZE, HEAD_SIZE * (cell - 2 * PX) / width(fonts, FONT, HEAD_SIZE, op));
        const middle = Y(k - places) + rowH / 2, half = width(fonts, FONT, size, op) / 2;
        centered(op, FONT, size, X(c) + cell / 2, middle, !b ? MUTED : dropped ? DANGER : INK);
        if (dropped) barred += `M${f(X(c) + cell / 2 - half)} ${f(middle)}L${f(X(c) + cell / 2 + half)} ${f(middle)}`;
      }
    }
  }

  const names = stageNames(depthOf(p));
  // Étiquettes courtes (F D E M W) quand la case est trop petite pour le nom entier.
  const short = (stage: string) => stage.replace(/^IFC/, "F").replace(/^DEC$/, "D").replace(/^EXE$/, "E").replace(/^MEM/, "M").replace(/^WBK$/, "W");
  let hatches = "", frames = "", crosses = "", strikes = "";
  slots.forEach((slot, row) => {
    const y = Y(row), middle = y + rowH / 2, ink = slot.bubble ? FAINT : slot.flushed ? MUTED : INK;
    if (slot.n) write(String(slot.n), FONT, CODE_SIZE, numW - PAD - width(fonts, FONT, CODE_SIZE, String(slot.n)), middle, MUTED);
    const op = opcode(slot.text);
    write(op, FONT, CODE_SIZE, numW + PAD, middle, ink);
    if (slot.flushed) strikes += `M${f(numW + PAD)} ${f(middle)}L${f(numW + PAD + width(fonts, FONT, CODE_SIZE, op))} ${f(middle)}`;
    for (let c = slot.enter[0]!; c <= span; c++) {
      const cellNow = cellAt(slot, c, names);
      if (!cellNow) continue;
      if (cellNow.wait) hatches += hatch(X(c), y, cell, rowH);
      else paths.push({ ...fill(rect(X(c), y, cell, rowH), FILL[cellNow.stage.replace(/\d/, "")]!), fillOpacity: slot.bubble ? 0.55 : 1 });
      if (cellNow.stage === "X") {
        const cx = X(c) + cell / 2, r = Math.min(cell, rowH) * 0.17;
        crosses += `M${f(cx - r)} ${f(middle - r)}L${f(cx + r)} ${f(middle + r)}M${f(cx + r)} ${f(middle - r)}L${f(cx - r)} ${f(middle + r)}`;
        continue;
      }
      const received = slot.forwards.some(fw => receivedAt(slot, fw) === c);
      if (received) frames += rect(X(c) + PX, y + PX, cell - 2 * PX, rowH - 2 * PX);
      const font = received ? BOLD : FONT;
      const [label, size] = cell < 6.5 ? [short(cellNow.stage), Math.min(CODE_SIZE, cell * 0.5)] : [cellNow.stage, Math.min(CODE_SIZE, cell * 11 / 34)];
      centered(label, font, size, X(c) + cell / 2, middle, slot.bubble ? FAINT : cellNow.wait ? MUTED : INK);
    }
  });
  // Branchement pris : un trait, et l'étiquette visée devant l'IFC de la cible.
  let jumps = "";
  rows.forEach(({ slot, jump }, row) => {
    if (jump === null) return;
    const text = jumpText(jump), end = X(slot.enter[0]!) - PAD;
    jumps += `M0 ${f(Y(row))}L${f(right)} ${f(Y(row))}`;
    write(text, FONT, HEAD_SIZE, Math.max(left + PAD, end - width(fonts, FONT, HEAD_SIZE, text)), Y(row) + rowH / 2, DANGER);
  });
  if (hatches) paths.push(fill(hatches, LINE2));

  // Filets : sous chaque ligne et à droite de chaque cycle ; un peu plus marqué avant le premier cycle.
  const bottom = Y(slots.length);
  let grid = "";
  for (let row = -places; row <= slots.length; row++) grid += `M0 ${f(Y(row))}L${f(right)} ${f(Y(row))}`;
  for (let c = 1; c <= columns; c++) grid += `M${f(X(c + 1))} ${f(top)}L${f(X(c + 1))} ${f(bottom)}`;
  paths.push(stroke(grid, LINE_W, LINE), stroke(`M${f(left)} ${f(top)}L${f(left)} ${f(bottom)}`, LINE_W, LINE2));
  if (places) paths.push(stroke(`M0 ${f(Y(0))}L${f(right)} ${f(Y(0))}`, LINE_W, MUTED));
  if (jumps) paths.push(stroke(jumps, 0.25, DANGER));
  if (barred) paths.push(stroke(barred, 0.2, DANGER));
  if (strikes) paths.push(stroke(strikes, 0.2, MUTED));
  if (frames) paths.push(stroke(frames, 2 * PX, ACCENT));
  if (crosses) paths.push(stroke(crosses, 0.4, DANGER));

  if (p.arrows) {
    const rowOf = new Map<number, number>(slots.flatMap((s, row) => (s.n && !s.bubble ? [[s.n, row] as const] : [])));
    slots.forEach((slot, row) => {
      for (const fw of slot.forwards) {
        const edge = X(receivedAt(slot, fw));
        const x0 = edge - cell * 0.28, y0 = Y(rowOf.get(fw.producer)!) + rowH * 0.78, x1 = edge + cell * 0.2, y1 = Y(row) + rowH * 0.22;
        const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
        const head = Math.min(1.5, len * 0.6), bx = x1 - ux * head, by = y1 - uy * head, half = head * 0.45;
        paths.push(
          stroke(`M${f(x0)} ${f(y0)}L${f(bx)} ${f(by)}`, 0.35, ACCENT),
          fill(`M${f(x1)} ${f(y1)}L${f(bx - uy * half)} ${f(by + ux * half)}L${f(bx + uy * half)} ${f(by - ux * half)}Z`, ACCENT)
        );
      }
    });
  }
  return { paths, fragments, height: h };
}

export function validateAsmPipe(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (typeof p.source !== "string" || p.source.length > 20_000) e.push(`${path}.props.source : texte attendu`);
  if (p.depth !== undefined && p.depth !== 5 && p.depth !== 7) e.push(`${path}.props.depth : 5 ou 7 attendu`);
  if (p.ways !== undefined && p.ways !== 1 && p.ways !== 2) e.push(`${path}.props.ways : 1 ou 2 attendu`);
  if (p.dependencies !== undefined && !["bypass", "nobypass", "none"].includes(p.dependencies as string)) e.push(`${path}.props.dependencies : bypass ou nobypass attendu`);
  if (p.cell !== undefined && (typeof p.cell !== "number" || p.cell < 4 || p.cell > 20)) e.push(`${path}.props.cell : côté de 4 à 20 mm attendu`);
  for (const k of ["arrows", "stats", "taken", "delaySlot"]) if (p[k] !== undefined && typeof p[k] !== "boolean") e.push(`${path}.props.${k} : booléen attendu`);
  return e;
}
