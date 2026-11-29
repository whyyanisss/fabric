/** Branche le chronogramme sur le simulateur : chaque instruction exécutée alimente les deux modèles. */

import { decode } from "./decode.ts";
import { TEXT_BASE } from "./isa.ts";
import { Pipeline } from "./pipeline.ts";
import type { Simulator } from "./simulator.ts";

export interface Pipelines {
  /** Avec envois (forwarding). */
  forwarded: Pipeline;
  /** Sans envois : pour comparer. */
  plain: Pipeline;
}

export function tracePipelines(sim: Simulator, keep?: number): Pipelines {
  const program = sim.program;
  const names = new Map<number, string>();
  for (const [name, addr] of program.labels) if (addr >= TEXT_BASE && addr < program.textEnd) names.set(addr, name);
  const label = (addr: number) => names.get(addr);
  const options = { delaySlot: sim.delaySlot, keep };
  const out: Pipelines = { forwarded: new Pipeline({ ...options, forwarding: true }), plain: new Pipeline({ ...options, forwarding: false }) };

  sim.onExecute = e => {
    const input = { pc: e.pc, taken: e.taken, info: decode(e.word, e.pc, { v0: e.v0, label }) };
    const next = e.pc + 4;
    const wrong = e.taken && next < program.textEnd ? { pc: next, text: decode(sim.read(next, 4), next, { label }).text } : null;
    out.forwarded.push(input, wrong);
    out.plain.push(input, wrong);
  };
  return out;
}
