import { addSignal, cyclesOf, fitTiming, removeSignals, renameSignal, resizeCycles, setCycles, timingProps } from "../../core/timing/timing.ts";
import type { TimingEdit } from "../canvas/interact.ts";
import { edit, fonts, props, sel, sync } from "../app/context.ts";

/** Chronogrammes (J16) : édition visuelle des cycles. */

/* ---------- Chronogrammes : édition visuelle (J16) ---------- */

/** Dernière valeur de bus saisie, et sa couleur (= blanc, 3 jaune, 4 orange, 5 bleu…). */
let busLabel = "", busColor = "=";
/** Étiquette et couleur du prochain bus posé (lues ou modifiées par le panneau de droite). */
export function busState(label?: string, color?: string): { label: string; color: string } {
  if (label !== undefined) busLabel = label;
  if (color !== undefined) busColor = color;
  return { label: busLabel, color: busColor };
}

export function timingEdit(id: string, op: TimingEdit): void {
  const o = sync.doc?.objects[id];
  if (!o || o.type !== "timing" || !fonts) return;
  const tc = sel.tcell?.id === id ? sel.tcell : null;
  edit(d => {
    const t = d.objects[id]!;
    let p = timingProps(t);
    if (op.op === "set" && tc) p = setCycles(p, tc, { ch: op.ch, ...(op.label !== undefined ? { label: op.label } : {}) });
    else if (op.op === "continue" && tc) p = setCycles(p, tc, "continue");
    else if (op.op === "cycles") p = resizeCycles(p, op.k);
    else if (op.op === "addSignal") p = addSignal(p, tc ? Math.max(tc.r1, tc.r2) : p.signals.length - 1, `sig${p.signals.length}`);
    else if (op.op === "removeSignals" && tc) p = removeSignals(p, tc.r1, tc.r2);
    else if (op.op === "rename" && tc) p = renameSignal(p, Math.min(tc.r1, tc.r2), op.name);
    else return;
    t.props = p as unknown as Record<string, unknown>;
    fitTiming(t, fonts!);
  }, true);
  // Sélection gardée dans le chronogramme (nouveau signal : il devient la sélection).
  const p = timingProps(sync.doc!.objects[id]!), rows = p.signals.length, n = cyclesOf(p);
  if (op.op === "addSignal") { const r = tc ? Math.max(tc.r1, tc.r2) + 1 : rows - 1; sel.tcell = { id, r1: r, r2: r, c1: 0, c2: 0 }; }
  else if (sel.tcell?.id === id) {
    const cl = (v: number, m: number) => Math.max(0, Math.min(m - 1, v));
    sel.tcell = { id, r1: cl(sel.tcell.r1, rows), r2: cl(sel.tcell.r2, rows), c1: cl(sel.tcell.c1, n), c2: cl(sel.tcell.c2, n) };
  }
  sel.draw();
  props.render(true);
}

/** Touches quand des cycles sont choisis : 0 1 x z niveaux, p n horloge, = bus, . ou Suppr prolonger, flèches. */
export function timingKey(e: KeyboardEvent): boolean {
  const tc = sel.tcell!, k = e.key;
  const set = (ch: string, label?: string) => timingEdit(tc.id, { op: "set", ch, ...(label !== undefined ? { label } : {}) });
  if (k === "0" || k === "l" || k === "L") set("0");
  else if (k === "1" || k === "h" || k === "H") set("1");
  else if (k === "x" || k === "X") set("x");
  else if (k === "z" || k === "Z") set("z");
  else if (k === "p" || k === "P") set("p");
  else if (k === "n" || k === "N") set("n");
  else if (k === "=" || k === "b" || k === "B") { set(busColor, busLabel); props.focusTitle(); }
  else if (k === "." || k === "Delete" || k === "Backspace") timingEdit(tc.id, { op: "continue" });
  else if (k === "Enter") props.focusTitle();
  else if (k.startsWith("Arrow")) {
    const o = sync.doc?.objects[tc.id];
    if (!o) return false;
    const p = timingProps(o), dr = k === "ArrowUp" ? -1 : k === "ArrowDown" ? 1 : 0, dc = k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : 0;
    const r = Math.max(0, Math.min(p.signals.length - 1, tc.r2 + dr)), c = Math.max(0, Math.min(cyclesOf(p) - 1, tc.c2 + dc));
    sel.tcell = e.shiftKey ? { ...tc, r2: r, c2: c } : { id: tc.id, r1: r, r2: r, c1: c, c2: c };
    sel.draw();
    props.render(true);
  } else return false;
  return true;
}
