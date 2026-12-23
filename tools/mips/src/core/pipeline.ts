/**
 * Chronogramme du pipeline, construit à partir des instructions réellement exécutées, en deux versions :
 *   - 5 étages : IFC, DEC, EXE, MEM, WBK ;
 *   - 7 étages : IFC1, IFC2, DEC, EXE, MEM1, MEM2, WBK.
 *
 * Modèle :
 *   - une instruction par cycle ; une dépendance non résolue la retient dans DEC (les suivantes attendent derrière) ;
 *   - avec envois (bypass) : un résultat de calcul est disponible après EXE, une donnée chargée après le dernier étage
 *     MEM ; les envois arrivent au début de DEC ou d'EXE, jamais dans MEM (un rangement attend sa donnée dans EXE) ;
 *   - sans envois : on lit le banc de registres dans DEC, au plus tôt au cycle WBK du producteur ;
 *   - branchements et sauts sont décidés dans DEC : leurs registres doivent y être disponibles. S'ils manquent,
 *     l'instruction attend avant DEC (au dernier étage de chargement) et n'y entre que pour être décidée ;
 *   - un branchement pris annule les instructions chargées à sa suite avant qu'il quitte DEC. Le delay slot (un seul,
 *     comme dans le jeu d'instructions) n'est pas annulé : il ne reste rien à perdre à 5 étages, 1 cycle à 7 ;
 *     sans delay slot, 1 cycle est perdu à 5 étages et 2 à 7 ;
 *   - HI / LO et l'unité de multiplication / division sont supposés prêts sans attente, la mémoire aussi.
 */

import type { Decoded, UseStage } from "./decode.ts";

export type Depth = 5 | 7;
export const DEPTHS: readonly Depth[] = [5, 7];

/** Nombre d'étages de chargement et de mémoire. */
const SPLIT: Readonly<Record<Depth, number>> = { 5: 1, 7: 2 };

const numbered = (name: string, count: number): string[] => (count === 1 ? [name] : Array.from({ length: count }, (_, i) => `${name}${i + 1}`));

export const stageNames = (depth: Depth): string[] =>
  [...numbered("IFC", SPLIT[depth]), "DEC", "EXE", ...numbered("MEM", SPLIT[depth]), "WBK"];

export interface Forward {
  reg: number;
  /** Dernier étage franchi par le producteur : EXE, MEM, MEM1 ou MEM2. */
  from: string;
  to: UseStage;
  /** Numéro de l'instruction qui produit la valeur. */
  producer: number;
}

export interface Slot {
  /** Numéro d'ordre, à partir de 1 ; 0 pour une instruction annulée. */
  n: number;
  pc: number;
  text: string;
  /** Premier cycle dans chacun des étages qui précèdent EXE (chargement, puis DEC). */
  enter: number[];
  /** Cycle d'EXE (les étages suivants se succèdent) ; pour une instruction annulée, cycle de l'annulation. */
  x: number;
  /** Chargée puis annulée. */
  flushed: boolean;
  /** Cycles de suspension (dans DEC, ou avant lui pour un branchement). */
  stalls: number;
  /** Dépendance qui a imposé la suspension. */
  cause: { reg: number; producer: number } | null;
  forwards: Forward[];
  /** Superscalaire : premiers cycles de MEM et de WBK quand ils ne suivent pas forcément EXE. */
  after?: number[];
  /** Superscalaire : lancée dans le même cycle que la ligne précédente (IFC et DEC communs). */
  shared?: boolean;
  /** Bulle matérielle « nop* » : ce n'est pas une instruction du code. */
  bubble?: boolean;
}

export interface PipelineInput {
  pc: number;
  info: Decoded;
  taken: boolean;
}

/** Instructions qui se trouvent en mémoire à la suite d'un branchement (après son delay slot s'il y en a un). */
export type WrongPath = readonly { pc: number; text: string }[];

/** Cycles occupés par une instruction placée. */
interface Placed { enter: number[]; x: number }

export interface PipelineStats {
  instructions: number;
  /** Du chargement (IFC) de la première instruction à celui de l'instruction qui suit la dernière. */
  cycles: number;
  /** Dernier cycle du chronogramme : WBK de la dernière instruction. */
  span: number;
  stalls: number;
  /** Cycles perdus aux branchements. */
  flushes: number;
}

export class Pipeline {
  readonly depth: Depth;
  readonly forwarding: boolean;
  readonly delaySlot: boolean;
  /** Dernières lignes du chronogramme. */
  slots: Slot[] = [];
  private readonly keep: number;
  private writers = new Map<number, { n: number; x: number; load: boolean }>();
  private last: Slot | null = null;
  /** Les deux dernières instructions : de quoi placer celles qui sont chargées pour rien. */
  private recent: Placed[] = [];
  /** Branchement pris dont les instructions de trop restent à annuler ; `after` : instructions à laisser passer. */
  private taken: { resolved: number; wrong: WrongPath; after: number } | null = null;
  private count = 0;
  private stallCycles = 0;
  private lostCycles = 0;

  constructor(options: { depth?: Depth; forwarding: boolean; delaySlot: boolean; keep?: number }) {
    this.depth = options.depth ?? 5;
    this.forwarding = options.forwarding;
    this.delaySlot = options.delaySlot;
    this.keep = options.keep ?? 2000;
  }

  get stats(): PipelineStats {
    const span = this.last ? this.last.x + SPLIT[this.depth] + 1 : 0;
    return { instructions: this.count, cycles: this.count + this.stallCycles + this.lostCycles, span, stalls: this.stallCycles, flushes: this.lostCycles };
  }

  /** Premier cycle de chargement possible derrière les instructions `ahead`. */
  private fetch(ahead: readonly Placed[]): number {
    const prev = ahead.at(-1);
    return prev ? Math.max(prev.enter[0]! + 1, prev.enter[1]!) : 1;
  }

  /** Cycles d'entrée d'une instruction qui commence au cycle `first` derrière `ahead`. */
  private flow(first: number, ahead: readonly Placed[]): number[] {
    const prev = ahead.at(-1), enter = [first];
    // On avance d'un étage par cycle, sans doubler la précédente, dès que le suivant a une place.
    for (let k = 1; k <= SPLIT[this.depth]; k++) {
      enter.push(Math.max(enter[k - 1]! + 1, prev ? prev.enter[k + 1] ?? prev.x : 0));
    }
    return enter;
  }

  /** Ajoute les instructions chargées pour rien ; renvoie le cycle à partir duquel la bonne peut être chargée. */
  private cancel(resolved: number, wrong: WrongPath): number {
    const ahead = [...this.recent];
    for (const instruction of wrong) {
      const first = this.fetch(ahead);
      if (first >= resolved) break;
      const enter = this.flow(first, ahead);
      this.add({ n: 0, ...instruction, enter: enter.filter(c => c < resolved), x: resolved, flushed: true, stalls: 0, cause: null, forwards: [] });
      // Elle attend au dernier étage de chargement ou dans DEC tant qu'elle n'est pas annulée.
      ahead.push({ enter, x: resolved });
    }
    return Math.max(resolved, this.fetch(this.recent));
  }

  /** Ajoute l'instruction exécutée suivante ; `wrong` ne sert que si elle est un branchement pris. */
  push(input: PipelineInput, wrong: WrongPath = []): Slot {
    const prev = this.last, split = SPLIT[this.depth];
    let first = this.fetch(this.recent);
    if (prev && this.taken) {
      if (this.taken.after > 0) this.taken.after--;
      else {
        first = this.cancel(this.taken.resolved, this.taken.wrong);
        this.taken = null;
      }
    }
    const enter = this.flow(first, this.recent);
    const decode = enter[split]!;
    if (prev) this.lostCycles += decode - prev.x;

    const n = ++this.count;
    let x = Math.max(decode + 1, prev ? prev.x + 1 : 0);
    let cause: Slot["cause"] = null;
    let inDecode = false;
    for (const { reg, stage } of input.info.reads) {
      const p = this.writers.get(reg);
      if (!p) continue;
      // Premier cycle d'EXE possible pour cette dépendance.
      const ready = this.forwarding ? p.x + (p.load ? split + 1 : 1) + (stage === "DEC" ? 1 : 0) : p.x + split + 2;
      if (ready > x) {
        x = ready;
        cause = { reg, producer: p.n };
        inDecode = stage === "DEC";
      }
    }

    const forwards: Forward[] = [];
    if (this.forwarding) {
      for (const { reg, stage } of input.info.reads) {
        const p = this.writers.get(reg);
        // La dernière lecture du banc (dernier cycle de DEC) précède l'écriture : la valeur vient d'un envoi.
        if (!p || x - 1 >= p.x + split + 1) continue;
        const done = (stage === "EXE" ? x : x - 1) - p.x;
        forwards.push({ reg, from: done === 1 ? "EXE" : numbered("MEM", split)[done - 2]!, to: stage, producer: p.n });
      }
    }

    const slot: Slot = { n, pc: input.pc, text: input.info.text, enter, x, flushed: false, stalls: x - decode - 1, cause, forwards };
    // La valeur est attendue dans DEC : l'attente se fait devant lui, et les suivantes patientent derrière.
    if (inDecode) enter[split] = x - 1;
    this.stallCycles += slot.stalls;
    this.add(slot);
    this.last = slot;
    this.recent = [...this.recent.slice(-1), { enter, x }];
    if (input.info.write !== null) this.writers.set(input.info.write, { n, x, load: input.info.load });
    if (input.taken) this.taken = { resolved: x, wrong, after: this.delaySlot ? 1 : 0 };
    return slot;
  }

  /** Fin du code sur un branchement pris : montre les instructions qu'il annule. */
  finish(): void {
    if (this.taken?.after === 0) {
      const first = this.cancel(this.taken.resolved, this.taken.wrong);
      this.lostCycles += this.flow(first, this.recent)[SPLIT[this.depth]]! - this.last!.x;
    }
    this.taken = null;
  }

  private add(slot: Slot): void {
    this.slots.push(slot);
    if (this.slots.length > this.keep * 1.5) this.slots.splice(0, this.slots.length - this.keep);
  }
}

/** `wait` : l'instruction patiente dans l'étage ; « X » : elle est annulée. */
export interface Cell { stage: string; wait: boolean }

/** Contenu de la case (instruction, cycle) ; `names` : les étages du pipeline, dans l'ordre. */
export function cellAt(s: Slot, cycle: number, names: readonly string[]): Cell | null {
  if (cycle < s.enter[0]!) return null;
  if (s.flushed && cycle >= s.x) return cycle === s.x ? { stage: "X", wait: false } : null;
  if (cycle < s.x) {
    let k = s.enter.length - 1;
    while (s.enter[k]! > cycle) k--;
    return { stage: names[k]!, wait: cycle > s.enter[k]! };
  }
  if (s.after) {
    const [m, w] = s.after as [number, number], e = names.indexOf("EXE");
    if (cycle > w) return null;
    const [at, from] = cycle === w ? [e + 2, w] : cycle >= m ? [e + 1, m] : [e, s.x];
    return { stage: names[at]!, wait: cycle > from };
  }
  const stage = names[names.indexOf("EXE") + cycle - s.x];
  return stage ? { stage, wait: false } : null;
}
