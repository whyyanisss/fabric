/** Ce que le chronogramme écrit et marque, commun à l'Atelier MIPS32 (HTML) et au bloc de SPEC (dessin sur la page). */

import type { Forward, PipelineStats, Slot } from "./pipeline.ts";
import type { Buffered } from "./ss2.ts";

/** Ce qui est arrivé à l'instruction, en toutes lettres (infobulle) : annulation, suspension, bypass reçus. */
export function note(s: Slot): string {
  if (s.flushed) return "Chargée après un branchement pris, puis annulée";
  return [
    ...(s.stalls && s.cause ? [`${s.stalls} cycle(s) de suspension : r${s.cause.reg} est produit par l'instruction ${s.cause.producer}`] : []),
    ...s.forwards.map(f => `r${f.reg} : bypass ${f.from} → ${f.to} (instruction ${f.producer})`)
  ].join("\n");
}

/** Cycle où un bypass est reçu : au début d'EXE, ou dans le dernier cycle de DEC. */
export const receivedAt = (s: Slot, f: Forward): number => (f.to === "EXE" ? s.x : s.after ? s.enter.at(-1)! : s.x - 1);

/** Places du buffer d'instructions du superscalaire. */
export const PLACES = 4;

/** Le nom de l'instruction seul, sans étiquette ni opérandes. */
export const opcode = (text: string): string => text.replace(/^[^\s:]+:\s*/, "").split(/\s/)[0]!;

/** Contenu du buffer à un cycle, dans l'ordre ; `op` : l'opcode seul, comme dans le cours. */
export const bufferAt = (buffer: readonly Buffered[], cycle: number): (Buffered & { op: string })[] =>
  buffer.filter(b => b.from <= cycle && cycle <= b.to).map(b => ({ ...b, op: opcode(b.text) }));

/** « 13 cycles · 6 instructions · CPI 2,17 · … », en morceaux ; les pertes ne sont comptées qu'en scalaire. */
export function totals(s: PipelineStats, ways: 1 | 2): { text: string; strong: boolean }[] {
  const lost = ways === 2 ? "" : ` · ${s.stalls} suspension(s) · ${s.flushes} cycle(s) perdu(s) aux branchements`;
  return [
    { text: String(s.cycles), strong: true }, { text: ` cycles · ${s.instructions} instructions · CPI `, strong: false },
    { text: (s.cycles / s.instructions).toFixed(2).replace(".", ","), strong: true }, { text: lost, strong: false }
  ];
}
