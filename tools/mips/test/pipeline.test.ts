import { test } from "node:test";
import assert from "node:assert/strict";
import { cellAt, type Pipeline, type Slot } from "../src/core/pipeline.ts";
import { Simulator } from "../src/core/simulator.ts";
import { tracePipelines } from "../src/core/trace.ts";
import { build } from "./helpers.ts";

function trace(source: string, delaySlot = false) {
  const sim = new Simulator(build(source), { delaySlot });
  const p = tracePipelines(sim);
  while (sim.step());
  assert.equal(sim.error, null);
  return p;
}

/** Chronogramme d'une ligne, cycle par cycle à partir du cycle 1. */
const row = (p: Pipeline, s: Slot) => Array.from({ length: p.stats.cycles }, (_, i) => cellAt(s, i + 1) ?? ".").join(" ").replace(/( \.)+$/, "");
const diagram = (p: Pipeline) => p.slots.map(s => row(p, s));

test("sans dépendance : une instruction par cycle", () => {
  const { forwarded, plain } = trace("addiu r8, r0, 1\naddiu r9, r0, 2\naddiu r10, r0, 3");
  for (const p of [forwarded, plain]) assert.deepEqual(p.stats, { instructions: 3, cycles: 7, stalls: 0, flushes: 0 });
  assert.deepEqual(diagram(forwarded), ["IF ID EX MEM WB", ". IF ID EX MEM WB", ". . IF ID EX MEM WB"]);
});

test("résultat d'UAL utilisé tout de suite : envoi EX/MEM, ou 2 suspensions", () => {
  const { forwarded, plain } = trace("addiu r8, r0, 1\naddu r9, r8, r8\nnop");
  assert.equal(forwarded.stats.stalls, 0);
  assert.deepEqual(forwarded.slots[1]!.forwards, [{ reg: 8, from: "EX/MEM", to: "EX", producer: 1 }]);
  assert.deepEqual(diagram(plain), ["IF ID EX MEM WB", ". IF ID id id EX MEM WB", ". . IF if if ID EX MEM WB"]);
  assert.deepEqual(plain.slots[1]!.cause, { reg: 8, producer: 1 });
  assert.deepEqual(plain.slots[1]!.forwards, []);
});

test("à deux instructions d'écart : envoi MEM/WB ; à trois : le banc de registres suffit", () => {
  const near = trace("addiu r8, r0, 1\nnop\naddu r9, r8, r0").forwarded;
  assert.deepEqual(near.slots[2]!.forwards, [{ reg: 8, from: "MEM/WB", to: "EX", producer: 1 }]);
  const far = trace("addiu r8, r0, 1\nnop\nnop\naddu r9, r8, r0");
  assert.deepEqual([far.forwarded.slots[3]!.forwards.length, far.forwarded.stats.stalls, far.plain.stats.stalls], [0, 0, 0]);
});

test("chargement puis utilisation : 1 suspension avec envois, 2 sans", () => {
  const { forwarded, plain } = trace("lw r8, 0(r29)\naddu r9, r8, r0");
  assert.deepEqual(diagram(forwarded), ["IF ID EX MEM WB", ". IF ID id EX MEM WB"]);
  assert.deepEqual(forwarded.slots[1]!.forwards, [{ reg: 8, from: "MEM/WB", to: "EX", producer: 1 }]);
  assert.equal(plain.stats.stalls, 2);
  assert.equal(trace("lw r8, 0(r29)\nsw r8, 4(r29)").forwarded.stats.stalls, 1, "la donnée rangée est attendue à l'entrée d'EX");
});

test("le branchement lit ses registres dans ID : 1 suspension après un calcul, 2 après un chargement", () => {
  const alu = trace("addiu r8, r0, 1\nbeq r8, r0, fin\nfin: nop").forwarded;
  assert.equal(alu.slots[1]!.stalls, 1);
  assert.deepEqual(alu.slots[1]!.forwards, [{ reg: 8, from: "EX/MEM", to: "ID", producer: 1 }]);
  assert.equal(trace("lw r8, 0(r29)\nbeq r8, r8, fin\nfin: nop").forwarded.slots[1]!.stalls, 2);
  assert.equal(trace("addiu r8, r0, 1\nbeq r8, r0, fin\nfin: nop").plain.slots[1]!.stalls, 2);
});

test("branchement pris sans delay slot : l'instruction chargée est annulée", () => {
  const { forwarded } = trace("b fin\naddiu r8, r0, 1\nfin: nop");
  assert.deepEqual(diagram(forwarded), ["IF ID EX MEM WB", ". IF X", ". . IF ID EX MEM WB"]);
  assert.deepEqual([forwarded.slots[1]!.text, forwarded.slots[1]!.flushed], ["addiu r8, r0, 1", true]);
  assert.deepEqual(forwarded.stats, { instructions: 2, cycles: 7, stalls: 0, flushes: 1 });
  assert.equal(forwarded.slots[0]!.text, "beq r0, r0, fin", "la cible garde le nom du label");
});

test("branchement non pris : rien n'est perdu", () => {
  assert.deepEqual(trace("bne r0, r0, fin\nnop\nfin: nop").forwarded.stats, { instructions: 3, cycles: 7, stalls: 0, flushes: 0 });
});

test("avec delay slot : l'instruction suivante est utile, aucun cycle perdu", () => {
  const { forwarded } = trace("b fin\naddiu r8, r0, 1\nnop\nfin: nop", true);
  assert.deepEqual(forwarded.stats, { instructions: 3, cycles: 7, stalls: 0, flushes: 0 });
});

test("branchement suspendu puis pris : l'attente et l'annulation s'enchaînent", () => {
  const { forwarded } = trace("addiu r8, r0, 1\nbne r8, r0, fin\naddiu r9, r0, 1\nfin: nop");
  assert.deepEqual(diagram(forwarded), ["IF ID EX MEM WB", ". IF ID id EX MEM WB", ". . IF if X", ". . . . IF ID EX MEM WB"]);
});

test("r0 ne crée pas de dépendance ; l'appel système attend ses arguments", () => {
  assert.equal(trace("addiu r0, r0, 5\naddu r8, r0, r0").plain.stats.stalls, 0);
  const p = trace("li r2, 10\nsyscall").plain;
  assert.deepEqual([p.slots[1]!.stalls, p.slots[1]!.cause], [2, { reg: 2, producer: 1 }]);
});

test("les cycles se décomposent en 4 + instructions + suspensions + annulations", () => {
  const source = `
    li r8, 50
    li r9, 0
    boucle: lw r10, 0(r29)
    addu r9, r9, r10
    addiu r8, r8, -1
    bne r8, r0, boucle
    li r2, 10
    syscall`;
  for (const delaySlot of [false, true]) {
    // Avec delay slot, « li r2, 10 » occupe le créneau : le programme reste correct.
    const { forwarded, plain } = trace(source, delaySlot);
    for (const p of [forwarded, plain]) {
      const s = p.stats;
      assert.equal(s.cycles, 4 + s.instructions + s.stalls + s.flushes);
    }
    assert.ok(forwarded.stats.cycles < plain.stats.cycles);
  }
});

test("le chronogramme ne garde que les dernières lignes, sans fausser les totaux", () => {
  const sim = new Simulator(build("li r8, 3000\nb: addiu r8, r8, -1\nbne r8, r0, b"));
  const p = tracePipelines(sim, 100);
  while (sim.step());
  assert.ok(p.forwarded.slots.length <= 150);
  assert.equal(p.forwarded.stats.instructions, 6001);
});
