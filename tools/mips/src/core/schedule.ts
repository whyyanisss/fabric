/**
 * Placement d'un code tel qu'il est écrit, pour l'Atelier MIPS32 et pour le bloc « Pipeline assembleur » de SPEC. C'est
 * un outil de dessin : rien n'est assemblé, exécuté ni vérifié (étiquettes, adresses, valeurs). Seuls les registres lus
 * et écrits comptent. Les règles de timing sont celles du modèle de pipeline (pipeline.ts), utilisé tel quel :
 *
 *   - branchements et sauts par registre ont besoin de leurs registres dans DEC (ils attendent avant DEC) ;
 *   - calculs, chargements et rangements (adresse et donnée rangée) en ont besoin dans EXE (ils attendent avant EXE) ;
 *   - avec bypass, un résultat est prêt après EXE, une donnée chargée après MEM ; sans bypass, on lit le banc de
 *     registres dans DEC, au plus tôt au cycle WBK du producteur.
 *
 * Branchements non pris : chaque ligne est placée une fois, dans l'ordre. Pris : les instructions chargées à tort sont
 * annulées et on continue à la cible. Une cible plus haut dans le code (boucle) n'est montrée que par sa première
 * instruction ; une cible inconnue (registre, étiquette absente) termine le dessin.
 *
 * Le superscalaire à 2 voies suit le processeur SS2 du cours (voir ss2.ts).
 */

import type { Decoded, UseStage } from "./decode.ts";
import { REG_ALIASES } from "./isa.ts";
import { Pipeline, type Depth, type PipelineInput, type PipelineStats, type Slot, type WrongPath } from "./pipeline.ts";
import { parseLine, splitLines, type Line } from "./source.ts";
import { Superscalar, type Buffered } from "./ss2.ts";

export interface ScheduleOptions {
  depth: Depth;
  ways: 1 | 2;
  forwarding: boolean;
  /** Branchements et sauts pris. */
  taken: boolean;
  /** L'instruction qui suit un branchement pris est exécutée. */
  delaySlot: boolean;
}

export interface Schedule extends PipelineStats {
  /** `text` : l'instruction telle qu'elle est écrite (étiquette comprise). */
  slots: Slot[];
  /** Superscalaire : contenu du buffer d'instructions. */
  buffer: Buffered[];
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

/** Étiquette visée par un branchement ou un saut ; null : la cible est dans un registre. */
function targetOf(op: string, params: string): string | null {
  const mn = op.toLowerCase();
  return mn === "jr" || mn === "jalr" ? null : params.split(",").at(-1)!.trim() || null;
}

interface Step { input: PipelineInput; wrong: WrongPath }

/** Tour de boucle suivant, en superscalaire : de quoi remplir le buffer jusqu'à la fin du dessin. */
const AHEAD = 16;

/** Ordre de passage des instructions ; `loop` : rang (à partir de 1) de la cible d'une boucle, dernière instruction montrée. */
function route(list: readonly Decoded[], targets: readonly (number | null)[], { taken, delaySlot }: ScheduleOptions): { steps: Step[]; loop: number | null } {
  const steps: Step[] = [];
  let loop: number | null = null;
  const add = (i: number, jump = false) => {
    const from = i + (delaySlot ? 2 : 1);
    const wrong = jump ? list.slice(from, from + 3).map((d, k) => ({ pc: 4 * (from + k), text: d.text })) : [];
    steps.push({ input: { pc: 4 * i, info: list[i]!, taken: jump }, wrong });
  };
  for (let i = 0; i < list.length && (loop === null || steps.length < loop + AHEAD);) {
    if (!taken || !list[i]!.branch) { add(i++); continue; }
    add(i, true);
    if (delaySlot) {
      // Le code s'arrête avant le delay slot : la suite n'est pas connue.
      if (i + 1 === list.length) break;
      add(i + 1);
    }
    const target = targets[i]!;
    if (target === null || target >= list.length) break;
    if (target <= i) loop ??= steps.length + 1;
    i = target;
  }
  return { steps, loop };
}

export function schedule(lines: readonly Line[], options: ScheduleOptions): Schedule {
  // Une étiquette seule sur sa ligne nomme l'instruction suivante.
  let label = "", more = false;
  const list: Decoded[] = [], names: (string | null)[] = [], labels = new Map<string, number>();
  for (const line of lines) {
    const op = line.op.trim(), params = line.params.trim();
    label = line.label.trim() || label;
    if (line.label.trim()) labels.set(line.label.trim(), list.length);
    if (!op || op.startsWith(".")) {
      // L'étiquette d'une donnée ne nomme pas d'instruction.
      if (op && !/^\.(text|globl|align|set)$/i.test(op)) { if (label) labels.delete(label); label = ""; }
      continue;
    }
    if (list.length === MAX_INSTRUCTIONS) { more = true; break; }
    const text = `${label ? `${label}: ` : ""}${op}${params ? ` ${params}` : ""}`;
    list.push(readInstruction(op, params, text));
    names.push(targetOf(op, params));
    label = "";
  }
  const { steps, loop } = route(list, names.map(n => (n === null ? null : labels.get(n) ?? null)), options);
  const note = more ? `limité aux ${MAX_INSTRUCTIONS} premières instructions` : null;

  if (options.ways === 1) {
    const pipe = new Pipeline({ depth: options.depth, forwarding: options.forwarding, delaySlot: options.delaySlot, keep: Infinity });
    for (const { input, wrong } of steps.slice(0, loop === null ? steps.length : loop - 1)) pipe.push(input, wrong.slice(0, 2));
    if (loop === null) {
      pipe.finish();
      return { slots: pipe.slots, buffer: [], ...pipe.stats, note };
    }
    // La cible n'est là que pour montrer où le tour finit : elle appartient au suivant.
    const target = pipe.push({ ...steps[loop - 1]!.input, taken: false }), { instructions, cycles, stalls, flushes, span } = pipe.stats;
    return {
      slots: pipe.slots, buffer: [], note, span, flushes,
      instructions: instructions - 1, cycles: cycles - 1 - target.stalls, stalls: stalls - target.stalls
    };
  }
  const model = new Superscalar({ forwarding: options.forwarding, delaySlot: options.delaySlot, keep: Infinity });
  for (const { input, wrong } of steps) model.push(input, wrong);
  const view = model.view();
  if (loop === null) return { slots: view.slots, buffer: view.buffer, ...view.stats, note };
  // La cible de la boucle, avec ce qui est lancé dans le même cycle qu'elle, montre où le tour finit.
  const at = view.slots.findIndex(s => s.n === loop);
  let end = at + 1;
  while (view.slots[end]?.shared) end++;
  const turn = view.slots.slice(0, at), slots = view.slots.slice(0, end);
  return {
    slots, buffer: view.buffer, note,
    instructions: loop - 1,
    cycles: view.slots[at]!.enter.at(-1)! - 2,
    span: Math.max(...slots.map(s => s.after?.[1] ?? 0)),
    stalls: turn.reduce((sum, s) => sum + s.stalls, 0),
    flushes: new Set(turn.filter(s => s.flushed).map(s => s.x)).size
  };
}
