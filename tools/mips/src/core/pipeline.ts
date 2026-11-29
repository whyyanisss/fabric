/**
 * Chronogramme du pipeline à 5 étages (IF, ID, EX, MEM, WB), construit à partir des instructions réellement exécutées.
 *
 * Modèle :
 *   - une instruction par cycle ; une dépendance non résolue la retient dans ID (les suivantes attendent dans IF) ;
 *   - avec envois (forwarding) : un résultat d'UAL est disponible après EX, une donnée chargée après MEM ;
 *   - sans envois : on lit le banc de registres dans ID, au plus tôt au cycle WB du producteur ;
 *   - branchements et sauts sont décidés dans ID : leurs registres doivent y être disponibles ;
 *   - sans delay slot, un branchement pris annule l'instruction déjà chargée (1 cycle perdu) ;
 *     avec delay slot, elle est exécutée et rien n'est perdu ;
 *   - HI / LO et l'unité de multiplication / division sont supposés prêts sans attente, la mémoire aussi.
 */

import type { Decoded, UseStage } from "./decode.ts";

export interface Forward {
  reg: number;
  from: "EX/MEM" | "MEM/WB";
  to: UseStage;
  /** Numéro de l'instruction qui produit la valeur. */
  producer: number;
}

export interface Slot {
  /** Numéro d'ordre, à partir de 1 ; 0 pour une instruction annulée. */
  n: number;
  pc: number;
  text: string;
  /** Premiers cycles dans IF et dans ID, cycle d'EX (MEM et WB suivent). */
  f: number;
  d: number;
  x: number;
  /** Chargée puis annulée : n'occupe que IF, de `f` à `x - 1`. */
  flushed: boolean;
  /** Cycles de suspension dans ID. */
  stalls: number;
  /** Dépendance qui a imposé la suspension. */
  cause: { reg: number; producer: number } | null;
  forwards: Forward[];
}

export interface PipelineInput {
  pc: number;
  info: Decoded;
  taken: boolean;
}

export interface PipelineStats {
  instructions: number;
  cycles: number;
  stalls: number;
  flushes: number;
}

export class Pipeline {
  readonly forwarding: boolean;
  readonly delaySlot: boolean;
  /** Dernières lignes du chronogramme. */
  slots: Slot[] = [];
  private readonly keep: number;
  private writers = new Map<number, Slot & { load: boolean }>();
  private last: Slot | null = null;
  /** Instruction à annuler avant la prochaine : le branchement précédent a été pris. */
  private flush: { pc: number; text: string } | null | undefined;
  private count = 0;
  private stallCycles = 0;
  private flushCount = 0;

  constructor(options: { forwarding: boolean; delaySlot: boolean; keep?: number }) {
    this.forwarding = options.forwarding;
    this.delaySlot = options.delaySlot;
    this.keep = options.keep ?? 2000;
  }

  get stats(): PipelineStats {
    return { instructions: this.count, cycles: this.last ? this.last.x + 2 : 0, stalls: this.stallCycles, flushes: this.flushCount };
  }

  /**
   * Ajoute l'instruction exécutée suivante. `wrongPath` décrit l'instruction qui la suit en mémoire : si ce
   * branchement est pris sans delay slot, c'est elle qui aura été chargée pour rien.
   */
  push(input: PipelineInput, wrongPath: { pc: number; text: string } | null = null): Slot {
    const prev = this.last;
    let f = prev ? prev.d : 1, d = prev ? prev.x : 2;
    if (prev && this.flush !== undefined) {
      // Le branchement quitte ID au cycle prev.x : la bonne instruction n'est chargée qu'à ce moment-là.
      if (this.flush) this.add({ n: 0, ...this.flush, f, d: prev.x, x: prev.x, flushed: true, stalls: 0, cause: null, forwards: [] });
      this.flushCount++;
      f = prev.x;
      d = prev.x + 1;
    }

    const n = ++this.count;
    let x = d + 1;
    let cause: Slot["cause"] = null;
    for (const { reg, stage } of input.info.reads) {
      const p = this.writers.get(reg);
      if (!p) continue;
      // Premier cycle d'EX possible pour cette dépendance.
      const ready = this.forwarding ? p.x + (p.load ? 2 : 1) + (stage === "ID" ? 1 : 0) : p.x + 3;
      if (ready > x) {
        x = ready;
        cause = { reg, producer: p.n };
      }
    }

    const forwards: Forward[] = [];
    if (this.forwarding) {
      for (const { reg, stage } of input.info.reads) {
        const p = this.writers.get(reg);
        // La dernière lecture du banc (dernier cycle de ID) précède l'écriture : la valeur vient d'un envoi.
        if (!p || x - 1 >= p.x + 2) continue;
        const at = stage === "EX" ? x : x - 1;
        forwards.push({ reg, from: at === p.x + 1 ? "EX/MEM" : "MEM/WB", to: stage, producer: p.n });
      }
    }

    const slot: Slot = { n, pc: input.pc, text: input.info.text, f, d, x, flushed: false, stalls: x - d - 1, cause, forwards };
    this.stallCycles += slot.stalls;
    this.add(slot);
    this.last = slot;
    if (input.info.write !== null) this.writers.set(input.info.write, { ...slot, load: input.info.load });
    this.flush = input.taken && !this.delaySlot ? wrongPath : undefined;
    return slot;
  }

  private add(slot: Slot): void {
    this.slots.push(slot);
    if (this.slots.length > this.keep * 1.5) this.slots.splice(0, this.slots.length - this.keep);
  }
}

export type Cell = "IF" | "ID" | "EX" | "MEM" | "WB" | "if" | "id" | "X";

/** Contenu de la case (instruction, cycle) ; en minuscules, un cycle d'attente ; X, l'annulation. */
export function cellAt(s: Slot, cycle: number): Cell | null {
  if (cycle < s.f) return null;
  if (s.flushed) return cycle === s.f ? "IF" : cycle < s.x ? "if" : cycle === s.x ? "X" : null;
  if (cycle < s.d) return cycle === s.f ? "IF" : "if";
  if (cycle < s.x) return cycle === s.d ? "ID" : "id";
  return (["EX", "MEM", "WB"] as const)[cycle - s.x] ?? null;
}
