import { textScale } from "../text/styles.ts";
import type { Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM } from "../text/styles.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import { cellAt, stageNames } from "../../../../mips/src/core/pipeline.ts";
import { schedule, type Depth, type Schedule } from "./schedule.ts";

/**
 * Schéma d'exécution d'un code MIPS32 : les instructions à gauche, les cases du pipeline à droite, une colonne par
 * cycle. Le placement vient de schedule.ts (règles de l'Atelier MIPS32) ; ici le dessin, le même à l'écran et à l'export.
 */

export interface AsmPipeProps {
  source: string;
  /** 5 ou 7 étages. */
  depth?: Depth;
  /** 1 : scalaire ; 2 : superscalaire à 2 voies. */
  ways?: 1 | 2;
  /** « none » : valeur d'une version précédente, traitée comme « bypass ». */
  dependencies?: "bypass" | "nobypass" | "none";
  /** Flèches des envois (bypass). */
  arrows?: boolean;
  /** Ligne « instructions · cycles · CPI ». */
  stats?: boolean;
  /** Côté d'une case (mm). */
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
export const scheduleOf = (p: AsmPipeProps): Schedule => schedule(p.source, { depth: depthOf(p), ways: p.ways ?? 1, forwarding: p.dependencies !== "nobypass" });

/** « 6 instructions · 13 cycles · CPI 2,17 · 3 suspension(s) ». */
export function summary(p: AsmPipeProps, s: Schedule): string {
  const parts = [`${s.instructions} instruction${s.instructions > 1 ? "s" : ""}`, `${s.cycles} cycles`, `CPI ${(s.cycles / s.instructions).toFixed(2).replace(".", ",")}`];
  if ((p.ways ?? 1) === 1) parts.push(`${s.stalls} suspension(s)`);
  return parts.join(" · ");
}

const CODE_FONT: FontKey = "mono-regular", CODE_SIZE = 7.5 * PT_MM, STAGE_FONT: FontKey = "sans-semibold", NUM_FONT: FontKey = "sans-regular";
const STATS_SIZE = 6.5 * PT_MM, INK = "#111827", MUTED = "#94A3B8", ARROW = "#DC2626", HEAD_H = 4.5, STATS_H = 5;
const FILL: Record<string, string> = { IFC: "#DBEAFE", DEC: "#FEF9C3", EXE: "#FFEDD5", MEM: "#DCFCE7", WBK: "#F3E8FF" };
const f = (n: number) => +n.toFixed(3);
const width = (fonts: FontSet, key: FontKey, size: number, s: string) => (fonts[key].advance(s) / fonts[key].unitsPerEm) * size;

function layout(p: AsmPipeProps, fonts: FontSet) {
  const run = scheduleOf(p), cell = p.cell ?? 8;
  const text = run.slots.map(s => s.text);
  const codeW = Math.ceil(Math.max(16, ...text.map(t => width(fonts, CODE_FONT, CODE_SIZE, t))) + 4);
  const foot = [...(p.stats !== false && run.instructions ? [summary(p, run)] : []), ...(run.note ? [run.note] : [])];
  const w = f(Math.max(codeW + Math.max(5, run.cycles) * cell, ...foot.map(t => width(fonts, NUM_FONT, STATS_SIZE, t) + 2)) + 1);
  const h = f(HEAD_H + Math.max(1, run.slots.length) * cell + foot.length * STATS_H + 1);
  return { run, text, foot, codeW, cell, w, h };
}

export function fitAsmPipe(o: SpecObject, fonts: FontSet): void {
  const l = layout(asmPipeProps(o), fonts), k = textScale(o);
  o.w = l.w * k; o.h = l.h * k;
}

export function createAsmPipe(page: Id, x: number, y: number, fonts: FontSet, source = SAMPLE_ASM): SpecObject {
  const props: AsmPipeProps = { source, depth: 5, ways: 1, dependencies: "bypass", arrows: true, stats: true, cell: 8 };
  const o: SpecObject = { id: newId("o"), page, type: "asmpipe", x, y, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { ...props }, style: {} };
  fitAsmPipe(o, fonts);
  return o;
}

const stroke = (d: string, w: number, color: string, dash: number[] | null = null): ScenePath => ({ d, fill: null, fillOpacity: 1, stroke: color, width: w, dash, cap: "round", opacity: 1 });
const fill = (d: string, color: string): ScenePath => ({ d, fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
const rect = (x: number, y: number, w: number, h: number) => `M${f(x)} ${f(y)}L${f(x + w)} ${f(y)}L${f(x + w)} ${f(y + h)}L${f(x)} ${f(y + h)}Z`;

/** Cercle en quatre courbes de Bézier. */
function circle(cx: number, cy: number, r: number): string {
  const k = r * 0.5523, p = (x: number, y: number) => `${f(cx + x)} ${f(cy + y)}`;
  return `M${p(r, 0)}C${p(r, k)} ${p(k, r)} ${p(0, r)}C${p(-k, r)} ${p(-r, k)} ${p(-r, 0)}C${p(-r, -k)} ${p(-k, -r)} ${p(0, -r)}C${p(k, -r)} ${p(r, -k)} ${p(r, 0)}Z`;
}

export function asmPipeScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  const p = asmPipeProps(o), { run, text, foot, codeW, cell, h } = layout(p, fonts);
  const { slots, cycles } = run;
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const X = (cycle: number) => codeW + (cycle - 1) * cell;
  const Y = (row: number) => HEAD_H + row * cell;
  const centered = (t: string, font: FontKey, size: number, cx: number, y: number, color: string) =>
    fragments.push({ text: t, font, size, color, x: cx - width(fonts, font, size, t) / 2, y });
  const baseline = (font: FontKey, size: number, middle: number) => middle + (fonts[font].ascent / fonts[font].unitsPerEm) * size * 0.36;
  const footer = (top: number) => foot.forEach((t, i) =>
    fragments.push({ text: t, font: NUM_FONT, size: STATS_SIZE, color: "#475569", x: 1, y: top + 3.8 + i * STATS_H }));

  if (!slots.length) {
    fragments.push({ text: "Aucune instruction", font: NUM_FONT, size: CODE_SIZE, color: MUTED, x: 1, y: HEAD_H + 4 });
    footer(HEAD_H);
    return { paths, fragments, height: h };
  }
  let grid = "";
  for (let c = 1; c <= cycles + 1; c++) grid += `M${f(X(c))} ${f(HEAD_H)}L${f(X(c))} ${f(Y(slots.length))}`;
  paths.push(stroke(grid, 0.12, "#CBD5E1", [0.6, 0.8]));
  for (let c = 1; c <= cycles; c++) centered(String(c), NUM_FONT, 6 * PT_MM, X(c) + cell / 2, HEAD_H - 1.2, MUTED);

  const names = stageNames(depthOf(p));
  // Étiquettes courtes (F D E M W) quand la case est trop petite pour le nom entier.
  const short = (stage: string) => stage.replace(/^IFC/, "F").replace(/^DEC$/, "D").replace(/^EXE$/, "E").replace(/^MEM/, "M").replace(/^WBK$/, "W");
  const pad = 0.35, side = cell - 2 * pad;
  slots.forEach((slot, row) => {
    fragments.push({ text: text[row]!, font: CODE_FONT, size: CODE_SIZE, color: slot.bubble ? MUTED : INK, x: 1, y: baseline(CODE_FONT, CODE_SIZE, Y(row) + cell / 2) });
    // Deux instructions lancées ensemble : un seul IFC et un seul DEC, à cheval sur leurs deux lignes.
    const paired = slots[row + 1]?.shared === true, decode = slot.enter.at(-1)!;
    for (let c = slot.shared ? decode + 1 : slot.enter[0]!; c <= cycles; c++) {
      const at = cellAt(slot, c, names);
      if (!at) continue;
      const top = Y(row) + (paired && c <= decode ? cell / 2 : 0);
      const box = rect(X(c) + pad, top + pad, side, side);
      // Superscalaire : comme dans le cours, un rond pour chaque cycle de gel.
      if (at.wait && slot.after) {
        const cx = X(c) + cell / 2, cy = top + cell / 2, ring = circle(cx, cy, side * 0.18);
        paths.push(fill(box, "#FFFFFF"), stroke(box, 0.2, MUTED, [0.7, 0.6]), fill(ring, "#7DD3FC"), stroke(ring, 0.2, "#334155"));
        continue;
      }
      paths.push(fill(box, at.wait ? "#FFFFFF" : FILL[at.stage.replace(/\d/, "")]!), stroke(box, 0.2, at.wait ? MUTED : "#334155", at.wait ? [0.7, 0.6] : null));
      const label = cell < 6.5 ? short(at.stage) : at.stage;
      const size = Math.min(6.5 * PT_MM, cell * (label.length > 3 ? 0.25 : 0.3));
      centered(label, STAGE_FONT, size, X(c) + cell / 2, baseline(STAGE_FONT, size, top + cell / 2), at.wait ? MUTED : INK);
    }
  });

  if (p.arrows !== false) {
    const rowOf = new Map<number, number>(slots.flatMap((s, row) => (s.bubble ? [] : [[s.n, row] as const])));
    slots.forEach((slot, row) => {
      for (const fw of slot.forwards) {
        const edge = X(fw.to === "EXE" ? slot.x : slot.after ? slot.enter.at(-1)! : slot.x - 1);
        const x0 = edge - cell * 0.28, y0 = Y(rowOf.get(fw.producer)!) + cell - cell * 0.22, x1 = edge + cell * 0.28, y1 = Y(row) + cell * 0.22;
        const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
        const bx = x1 - ux * 1.8, by = y1 - uy * 1.8;
        paths.push(
          stroke(`M${f(x0)} ${f(y0)}L${f(bx)} ${f(by)}`, 0.45, ARROW),
          fill(`M${f(x1)} ${f(y1)}L${f(bx - uy * 0.8)} ${f(by + ux * 0.8)}L${f(bx + uy * 0.8)} ${f(by - ux * 0.8)}Z`, ARROW)
        );
      }
    });
  }
  footer(Y(slots.length));
  return { paths, fragments, height: h };
}

export function validateAsmPipe(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (typeof p.source !== "string" || p.source.length > 20_000) e.push(`${path}.props.source : texte attendu`);
  if (p.depth !== undefined && p.depth !== 5 && p.depth !== 7) e.push(`${path}.props.depth : 5 ou 7 attendu`);
  if (p.ways !== undefined && p.ways !== 1 && p.ways !== 2) e.push(`${path}.props.ways : 1 ou 2 attendu`);
  if (p.dependencies !== undefined && !["bypass", "nobypass", "none"].includes(p.dependencies as string)) e.push(`${path}.props.dependencies : bypass ou nobypass attendu`);
  if (p.cell !== undefined && (typeof p.cell !== "number" || p.cell < 4 || p.cell > 20)) e.push(`${path}.props.cell : côté de 4 à 20 mm attendu`);
  for (const k of ["arrows", "stats"]) if (p[k] !== undefined && typeof p[k] !== "boolean") e.push(`${path}.props.${k} : booléen attendu`);
  return e;
}
