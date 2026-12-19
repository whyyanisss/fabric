/**
 * Placement des instructions d'un schéma d'exécution. C'est un outil de dessin : rien n'est assemblé, exécuté ni
 * vérifié (étiquettes, adresses, valeurs). Chaque ligne est placée une fois, telle qu'elle est écrite ; seuls les
 * registres lus et écrits comptent. Les règles de timing sont celles du modèle de pipeline de l'Atelier MIPS32, utilisé
 * tel quel :
 *
 *   - branchements et sauts par registre ont besoin de leurs registres dans DEC (ils attendent avant DEC) ;
 *   - calculs, chargements et rangements (adresse et donnée rangée) en ont besoin dans EXE (ils attendent avant EXE) ;
 *   - avec bypass, un résultat est prêt après EXE, une donnée chargée après MEM ; sans bypass, on lit le banc de
 *     registres dans DEC, au plus tôt au cycle WBK du producteur.
 *
 * Le superscalaire à 2 voies suit le processeur SS2 du cours (voir ss2.ts de l'Atelier MIPS32).
 */

import type { Decoded, UseStage } from "../../../../mips/src/core/decode.ts";
import { REG_ALIASES } from "../../../../mips/src/core/isa.ts";
import { Pipeline, type Depth, type Slot } from "../../../../mips/src/core/pipeline.ts";
import { parseLine, splitLines, type Line } from "../../../../mips/src/core/source.ts";
import { ss2 } from "../../../../mips/src/core/ss2.ts";

export type { Depth, Slot };

export interface ScheduleOptions {
  depth: Depth;
  ways: 1 | 2;
  forwarding: boolean;
}

export interface Schedule {
  /** `text` : l'instruction telle qu'elle est écrite (étiquette comprise). */
  slots: Slot[];
  instructions: number;
  cycles: number;
  stalls: number;
  note: string | null;
}

export const MAX_INSTRUCTIONS = 64;

/** Code enregistré → lignes du tableau. « # » et « // » ouvrent aussi un commentaire, comme « ; ». */
export function readAsm(source: string): Line[] {
  return splitLines(source).map(l => parseLine(/["']/.test(l) ? l : l.replace(/(^|\s)(#|\/\/)/, "$1;")));
}

const LOADS = new Set(["lw", "lb", "lbu", "lh", "lhu", "ll", "lwl", "lwr"]);
const STORES = new Set(["sw", "sb", "sh", "sc", "swl", "swr"]);
/** Tous leurs registres sont lus dans DEC. */
const BRANCHES = new Set(["beq", "bne", "blez", "bgtz", "bltz", "bgez", "beqz", "bnez", "blt", "bgt", "ble", "bge", "bltu", "bgtu", "bleu", "bgeu", "jr"]);
/** Aucun registre écrit : tous les opérandes sont lus. */
const NO_RESULT = new Set(["mult", "multu", "mthi", "mtlo"]);
const JUMPS = new Set(["j", "b", "jal", "bal", "jalr", "bltzal", "bgezal"]);

/** `r8`, `$8` ou `$t0` ; null : ce n'est pas un registre (valeur, étiquette…). */
function register(token: string): number | null {
  // `8($sp)` : le registre de base est entre parenthèses.
  const name = (/\(([^)]*)\)/.exec(token)?.[1] ?? token).trim().toLowerCase().replace(/^r(?=\d+$)/, "$");
  return REG_ALIASES.get(name) ?? null;
}

/** Ce qu'une ligne lit et écrit. Une instruction inconnue est dessinée comme un calcul. */
export function readInstruction(op: string, params: string, text: string): Decoded {
  const mn = op.toLowerCase();
  const regs = params.split(",").filter(t => t.trim()).map(register);
  const make = (reads: (number | null)[], write: number | null = null, stage: UseStage = "EXE"): Decoded => ({
    text,
    reads: [...new Set(reads)].filter((r): r is number => r !== null && r !== 0).map(reg => ({ reg, stage })),
    write: write || null,
    load: LOADS.has(mn),
    memory: LOADS.has(mn) || STORES.has(mn),
    branch: BRANCHES.has(mn) || JUMPS.has(mn)
  });

  if (mn === "nop" || mn === "j" || mn === "b") return make([]);
  if (mn === "jal" || mn === "bal") return make([], 31);
  if (mn === "jalr") return make([regs.at(-1) ?? null], regs.length > 1 ? regs[0]! : 31, "DEC");
  if (mn === "bltzal" || mn === "bgezal") return make(regs, 31, "DEC");
  if (BRANCHES.has(mn)) return make(regs, null, "DEC");
  if (mn === "syscall") return make([2]);
  if (STORES.has(mn)) return make(regs);
  // `div rs, rt` n'écrit que HI et LO ; la pseudo-instruction `div rd, rs, rt` écrit rd.
  if (NO_RESULT.has(mn) || ((mn === "div" || mn === "divu") && regs.length === 2)) return make(regs);
  return make(regs.slice(1), regs[0] ?? null);
}

export function schedule(source: string, options: ScheduleOptions): Schedule {
  // Une étiquette seule sur sa ligne nomme l'instruction suivante.
  let label = "", more = false;
  const list: Decoded[] = [];
  for (const line of readAsm(source)) {
    const op = line.op.trim(), params = line.params.trim();
    label = line.label.trim() || label;
    if (!op || op.startsWith(".")) continue;
    if (list.length === MAX_INSTRUCTIONS) { more = true; break; }
    const text = `${label ? `${label}: ` : ""}${op}${params ? ` ${params}` : ""}`;
    list.push(readInstruction(op, params, text));
    label = "";
  }
  let slots: Slot[], cycles: number, stalls: number;
  if (options.ways === 2) {
    slots = ss2(list, options.forwarding);
    cycles = Math.max(0, ...slots.map(s => s.after![1]!));
    stalls = slots.reduce((sum, s) => sum + s.stalls, 0);
  } else {
    const pipe = new Pipeline({ depth: options.depth, forwarding: options.forwarding, delaySlot: false });
    list.forEach((info, i) => pipe.push({ pc: 4 * i, taken: false, info }));
    ({ slots } = pipe);
    ({ cycles, stalls } = pipe.stats);
  }
  return { slots, instructions: list.length, cycles, stalls, note: more ? `limité aux ${MAX_INSTRUCTIONS} premières instructions` : null };
}
