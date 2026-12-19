import type { SpecObject } from "../../core/model/types.ts";
import { asmPipeProps, scheduleOf } from "../../core/asmpipe/asmpipe.ts";

/** Section « Pipeline assembleur » du panneau : le code et les réglages se modifient dans la fenêtre dédiée. */
export function asmPipeSection(o: SpecObject, dis: string): string {
  const n = scheduleOf(asmPipeProps(o)).instructions;
  return `<section><h5>Pipeline assembleur <span>${n} instr.</span></h5>
    <button data-p="edit" title="Double-clic sur le schéma, ou Entrée"${dis}>Modifier le code…</button>
  </section>`;
}
