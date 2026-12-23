import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXAMPLES } from "../src/core/examples.ts";
import { DATA_BASE, STACK_TOP } from "../src/core/isa.ts";
import { MAX_BACK, Simulator, type Executed } from "../src/core/simulator.ts";
import { tracePipelines } from "../src/core/trace.ts";
import { build, execute } from "./helpers.ts";

/** Tout ce qui définit l'état du programme. */
const state = (s: Simulator) => JSON.stringify([
  [...s.reg], s.hi, s.lo, s.pc, s.steps, s.delayTarget, s.halted, s.error, s.pending,
  Array.from({ length: 64 }, (_, i) => s.peek(DATA_BASE + i)), Array.from({ length: 128 }, (_, i) => s.peek(STACK_TOP - 124 + i))
]);

test("exemples : ils s'exécutent, avec le résultat annoncé, et tool.json les propose tous", () => {
  const expected: Record<string, string> = { somme: "30", factorielle: "120", chaine: "12", tri: "3 7 19 25 42 ", aleas: "1" };
  for (const e of EXAMPLES) {
    const sim = execute(e.source);
    assert.equal(sim.error, null, e.id);
    assert.equal(sim.output, expected[e.id], e.id);
  }
  const { templates } = JSON.parse(readFileSync(new URL("../tool.json", import.meta.url), "utf8")) as { templates: { id: string }[] };
  assert.deepEqual(templates.map(t => t.id), ["", ...EXAMPLES.map(e => e.id)]);
});

test("reculer redonne exactement chaque état précédent, puis tout se rejoue à l'identique", () => {
  for (const delaySlot of [false, true]) for (const e of EXAMPLES) {
    const sim = new Simulator(build(e.source), { delaySlot }), states = [state(sim)];
    // Avec delay slot, ces programmes n'ont pas de nop : ils peuvent dévier, mais doivent toujours se défaire.
    for (let i = 0; i < 400 && !sim.halted; i++) { sim.step(); states.push(state(sim)); }
    const end = states.length;
    for (let i = end - 2; i >= 0; i--) { assert.ok(sim.back()); assert.equal(state(sim), states[i], `${e.id}, état ${i}`); }
    assert.equal(sim.back(), null);
    for (let i = 1; i < end; i++) { sim.step(); assert.equal(state(sim), states[i]); }
  }
});

test("reculer : saisie en attente, saisie lue, erreur, affichage", () => {
  const sim = new Simulator(build("li r2, 5\nsyscall\nmove r4, r2\nli r2, 1\nsyscall\nlw r8, 1(r0)"));
  sim.step(); sim.step();
  assert.equal(sim.pending, "entier");
  assert.deepEqual(sim.back(), { retired: false, printed: 0, asked: false });
  assert.equal(sim.pending, null);
  sim.step();
  sim.answer("123");
  assert.equal(sim.reg[2], 123);
  assert.deepEqual(sim.back(), { retired: true, printed: 0, asked: true });
  assert.equal(sim.reg[2], 5);
  sim.step(); sim.answer("123"); sim.step(); sim.step(); sim.step();
  assert.equal(sim.drainOutput(), "123");
  sim.step();
  assert.ok(sim.error);
  assert.equal(sim.back()!.retired, false);
  assert.equal(sim.error, null);
  assert.equal(sim.back()!.printed, 3);
});

test("au-delà de MAX_BACK instructions, plus de retour ni de journal", () => {
  const sim = new Simulator(build("main: addiu r8, r8, 1\nj main"));
  for (let i = 0; i <= MAX_BACK; i++) sim.step();
  assert.equal(sim.canBack, false);
  assert.equal(sim.back(), null);
});

test("chronogramme rejoué : le même que sans retour en arrière", () => {
  const source = EXAMPLES.find(e => e.id === "aleas")!.source, straight = new Simulator(build(source)), past: Executed[] = [];
  const expected = tracePipelines(straight, 400), feed = straight.onExecute!;
  straight.onExecute = e => { past.push({ ...e }); feed(e); };
  while (!straight.halted) straight.step();
  assert.deepEqual(tracePipelines(new Simulator(build(source)), 400, past), expected);
});
