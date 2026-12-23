/** Branche le chronogramme sur le simulateur : chaque instruction exécutée alimente tous les modèles. */

import { decode } from "./decode.ts";
import { TEXT_BASE } from "./isa.ts";
import { DEPTHS, Pipeline, type Depth } from "./pipeline.ts";
import type { Executed, Simulator } from "./simulator.ts";
import { Superscalar } from "./ss2.ts";

export interface Pipelines {
  /** Avec envois (bypass). */
  forwarded: Pipeline;
  /** Sans envois : pour comparer. */
  plain: Pipeline;
}

export type Traces = Record<Depth, Pipelines> & {
  /** Superscalaire à 2 voies (SS2, 5 étages). */
  ss2: { forwarded: Superscalar; plain: Superscalar };
};

/**
 * Tous les modèles sont alimentés ensemble : on passe de l'un à l'autre sans relancer le programme. `past` : ce qui est
 * déjà exécuté, à rejouer (retour en arrière : un chronogramme ne se défait pas).
 */
export function tracePipelines(sim: Simulator, keep?: number, past: readonly Executed[] = []): Traces {
  const program = sim.program;
  const names = new Map<number, string>();
  for (const [name, addr] of program.labels) if (addr >= TEXT_BASE && addr < program.textEnd) names.set(addr, name);
  const label = (addr: number) => names.get(addr);
  const build = (depth: Depth): Pipelines => {
    const options = { depth, delaySlot: sim.delaySlot, keep };
    return { forwarded: new Pipeline({ ...options, forwarding: true }), plain: new Pipeline({ ...options, forwarding: false }) };
  };
  const wide = (forwarding: boolean) => new Superscalar({ forwarding, delaySlot: sim.delaySlot, keep });
  const out: Traces = { 5: build(5), 7: build(7), ss2: { forwarded: wide(true), plain: wide(false) } };

  const push = (e: Executed) => {
    const input = { pc: e.pc, taken: e.taken, info: decode(e.word, e.pc, { v0: e.v0, label }) };
    // Les instructions que le matériel chargerait à tort : à la suite du branchement, après son delay slot.
    const wrong: { pc: number; text: string }[] = [];
    if (e.taken) {
      for (let pc = e.pc + (sim.delaySlot ? 8 : 4); wrong.length < 3 && pc < program.textEnd; pc += 4) wrong.push({ pc, text: decode(sim.read(pc, 4), pc, { label }).text });
    }
    for (const depth of DEPTHS) {
      // Un pipeline scalaire ne charge jamais plus de deux instructions à tort.
      out[depth].forwarded.push(input, wrong.slice(0, 2));
      out[depth].plain.push(input, wrong.slice(0, 2));
    }
    out.ss2.forwarded.push(input, wrong);
    out.ss2.plain.push(input, wrong);
  };
  past.forEach(push);
  sim.onExecute = push;
  return out;
}
