/** La suite des accès mémoire à rejouer : tirée d'un programme MIPS ou écrite à la main. */

import { assemble, rowAt } from "../../../mips/src/core/assembler.ts";
import { AsmError, parseNumber } from "../../../mips/src/core/expr.ts";
import { hex8 } from "../../../mips/src/core/isa.ts";
import { Simulator } from "../../../mips/src/core/simulator.ts";
import { parseSource } from "../../../mips/src/core/source.ts";
import { tracePipelines } from "../../../mips/src/core/trace.ts";

/** I : chargement d'instruction ; L : lecture de donnée ; E : écriture. */
export type AccessKind = "I" | "L" | "E";

export interface Access {
  kind: AccessKind;
  addr: number;
  /** Ligne (à partir de 0) du programme ou de la liste. */
  row: number;
}

export interface Trace {
  accesses: Access[];
  /** Instructions exécutées (0 pour une liste d'adresses). */
  instructions: number;
  /** Cycles du pipeline sans défaut de cache, avec envois ; null pour une liste d'adresses. */
  pipelineCycles: number | null;
  /** Pourquoi la trace s'arrête avant la fin normale. */
  warning: string | null;
}

export interface TraceError { row: number | null; message: string }

export const MAX_INSTRUCTIONS = 200_000;

export function programTrace(text: string, options: { delaySlot?: boolean; inputs?: readonly string[]; limit?: number } = {}): Trace | TraceError {
  let sim: Simulator;
  try { sim = new Simulator(assemble(parseSource(text)), { delaySlot: options.delaySlot }); }
  catch (e) {
    if (e instanceof AsmError) return { row: e.row, message: e.message };
    throw e;
  }
  const accesses: Access[] = [];
  const pipes = tracePipelines(sim, 1);
  const feed = sim.onExecute!;
  sim.onExecute = e => {
    feed(e);
    const row = rowAt(sim.program, e.pc)!;
    accesses.push({ kind: "I", addr: e.pc, row });
    if (e.access) accesses.push({ kind: e.access.write ? "E" : "L", addr: e.access.addr, row });
  };

  const inputs = [...options.inputs ?? []], limit = options.limit ?? MAX_INSTRUCTIONS;
  let warning: string | null = null;
  while (!sim.halted) {
    if (sim.steps >= limit) {
      warning = `Programme interrompu après ${limit} instructions : la trace est partielle.`;
      break;
    }
    sim.step();
    if (sim.pending) {
      if (!inputs.length) {
        warning = `Le programme demande une saisie (${sim.pending}) : ajoute-la dans « Saisies du programme ».`;
        break;
      }
      sim.answer(inputs.shift()!);
    }
  }
  if (sim.error !== null) warning = `Erreur d'exécution à 0x${hex8(sim.errorPc!)} : ${sim.error}. La trace s'arrête là.`;
  return { accesses, instructions: sim.steps, pipelineCycles: pipes[5].forwarded.stats.cycles, warning };
}

/**
 * Liste d'adresses : `L 0x1000`, `E 4100`, `I 0x400000`, ou plusieurs adresses sur une ligne (`0 4 8, 0x40`).
 * La lettre vaut pour toute la ligne ; sans lettre, ce sont des lectures. `;` ou `#` ouvrent un commentaire.
 */
export function listTrace(text: string): Trace | TraceError {
  const accesses: Access[] = [];
  const lines = text.split(/\r\n|\r|\n/);
  for (let row = 0; row < lines.length; row++) {
    const words = lines[row]!.replace(/[;#].*/, "").split(/[\s,]+/).filter(Boolean);
    let kind: AccessKind = "L";
    const first = words[0]?.toUpperCase();
    if (first === "L" || first === "R" || first === "E" || first === "W" || first === "I") {
      kind = first === "R" ? "L" : first === "W" ? "E" : first;
      words.shift();
      if (!words.length) return { row, message: `Adresse manquante après « ${first} »` };
    }
    for (const word of words) {
      let v: number | null = null;
      try { v = parseNumber(word); }
      catch (e) { if (!(e instanceof AsmError)) throw e; }
      if (v === null || v < 0 || v > 0xffffffff) return { row, message: `Adresse invalide : '${word}'` };
      accesses.push({ kind, addr: v, row });
    }
  }
  return { accesses, instructions: 0, pipelineCycles: null, warning: null };
}
