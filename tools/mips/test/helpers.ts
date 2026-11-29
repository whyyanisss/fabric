// Programmes d'essai écrits comme dans un fichier .asm.
import { assemble, type Program } from "../src/core/assembler.ts";
import { Simulator } from "../src/core/simulator.ts";
import { parseSource } from "../src/core/source.ts";

export const build = (source: string): Program => assemble(parseSource(source));

/** Exécute jusqu'à l'arrêt, en répondant aux saisies avec `inputs`. */
export function execute(source: string, options: { delaySlot?: boolean; inputs?: (string | null)[] } = {}): Simulator & { output: string } {
  const sim = new Simulator(build(source), options);
  const queue = [...(options.inputs ?? [])];
  let output = "";
  for (let i = 0; i < 100000 && !sim.halted; i++) {
    sim.step();
    if (sim.pending) sim.answer(queue.length ? queue.shift()! : null);
    output += sim.drainOutput();
  }
  return Object.assign(sim, { output });
}
