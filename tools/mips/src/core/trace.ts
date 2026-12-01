/** Branche le chronogramme sur le simulateur : chaque instruction exécutée alimente tous les modèles. */

import { decode } from "./decode.ts";
import { TEXT_BASE } from "./isa.ts";
import { DEPTHS, Pipeline, type Depth } from "./pipeline.ts";
import type { Simulator } from "./simulator.ts";

export interface Pipelines {
  /** Avec envois (bypass). */
  forwarded: Pipeline;
  /** Sans envois : pour comparer. */
  plain: Pipeline;
}

/** Les modèles à 5 et à 7 étages, alimentés ensemble : on passe de l'un à l'autre sans relancer le programme. */
export function tracePipelines(sim: Simulator, keep?: number): Record<Depth, Pipelines> {
  const program = sim.program;
  const names = new Map<number, string>();
  for (const [name, addr] of program.labels) if (addr >= TEXT_BASE && addr < program.textEnd) names.set(addr, name);
  const label = (addr: number) => names.get(addr);
  const build = (depth: Depth): Pipelines => {
    const options = { depth, delaySlot: sim.delaySlot, keep };
    return { forwarded: new Pipeline({ ...options, forwarding: true }), plain: new Pipeline({ ...options, forwarding: false }) };
  };
  const out: Record<Depth, Pipelines> = { 5: build(5), 7: build(7) };

  sim.onExecute = e => {
    const input = { pc: e.pc, taken: e.taken, info: decode(e.word, e.pc, { v0: e.v0, label }) };
    // Les instructions que le matériel chargerait à tort : à la suite du branchement, après son delay slot.
    const wrong: { pc: number; text: string }[] = [];
    if (e.taken) {
      for (let pc = e.pc + (sim.delaySlot ? 8 : 4); wrong.length < 2 && pc < program.textEnd; pc += 4) wrong.push({ pc, text: decode(sim.read(pc, 4), pc, { label }).text });
    }
    for (const depth of DEPTHS) {
      out[depth].forwarded.push(input, wrong);
      out[depth].plain.push(input, wrong);
    }
  };
  return out;
}
