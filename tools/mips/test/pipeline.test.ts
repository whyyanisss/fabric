import { test } from "node:test";
import assert from "node:assert/strict";
import { bufferAt, PLACES } from "../src/core/chart.ts";
import { cellAt, DEPTHS, stageNames, type Depth, type Pipeline, type Slot } from "../src/core/pipeline.ts";
import { Simulator } from "../src/core/simulator.ts";
import { tracePipelines } from "../src/core/trace.ts";
import { build } from "./helpers.ts";

function trace(source: string, delaySlot = false, depth: Depth = 5) {
  const sim = new Simulator(build(source), { delaySlot });
  const p = tracePipelines(sim);
  while (sim.step());
  assert.equal(sim.error, null);
  return p[depth];
}
const seven = (source: string, delaySlot = false) => trace(source, delaySlot, 7);

/** Chronogramme d'une ligne depuis le cycle 1 ; en minuscules, un cycle d'attente. */
const row = (p: Pipeline, s: Slot) => Array.from({ length: p.stats.span }, (_, i) => {
  const c = cellAt(s, i + 1, stageNames(p.depth));
  return c ? (c.wait ? c.stage.toLowerCase() : c.stage) : ".";
}).join(" ").replace(/( \.)+$/, "");
const diagram = (p: Pipeline) => p.slots.map(s => row(p, s));
const stalls = (p: { forwarded: Pipeline; plain: Pipeline }) => [p.forwarded.stats.stalls, p.plain.stats.stalls];

test("les étages de chaque pipeline", () => {
  assert.deepEqual(stageNames(5), ["IFC", "DEC", "EXE", "MEM", "WBK"]);
  assert.deepEqual(stageNames(7), ["IFC1", "IFC2", "DEC", "EXE", "MEM1", "MEM2", "WBK"]);
});

test("sans dépendance : une instruction par cycle", () => {
  const { forwarded, plain } = trace("addiu r8, r0, 1\naddiu r9, r0, 2\naddiu r10, r0, 3");
  for (const p of [forwarded, plain]) assert.deepEqual(p.stats, { instructions: 3, cycles: 3, span: 7, stalls: 0, flushes: 0 });
  assert.deepEqual(diagram(forwarded), ["IFC DEC EXE MEM WBK", ". IFC DEC EXE MEM WBK", ". . IFC DEC EXE MEM WBK"]);
});

test("résultat de calcul utilisé tout de suite : bypass EXE → EXE, ou 2 suspensions", () => {
  const { forwarded, plain } = trace("addiu r8, r0, 1\naddu r9, r8, r8\nnop");
  assert.equal(forwarded.stats.stalls, 0);
  assert.deepEqual(forwarded.slots[1]!.forwards, [{ reg: 8, from: "EXE", to: "EXE", producer: 1 }]);
  assert.deepEqual(diagram(plain), ["IFC DEC EXE MEM WBK", ". IFC DEC dec dec EXE MEM WBK", ". . IFC ifc ifc DEC EXE MEM WBK"]);
  assert.deepEqual(plain.slots[1]!.cause, { reg: 8, producer: 1 });
  assert.deepEqual(plain.slots[1]!.forwards, []);
});

test("à deux instructions d'écart : bypass MEM → EXE ; à trois : le banc de registres suffit", () => {
  const near = trace("addiu r8, r0, 1\nnop\naddu r9, r8, r0").forwarded;
  assert.deepEqual(near.slots[2]!.forwards, [{ reg: 8, from: "MEM", to: "EXE", producer: 1 }]);
  const far = trace("addiu r8, r0, 1\nnop\nnop\naddu r9, r8, r0");
  assert.deepEqual([far.forwarded.slots[3]!.forwards.length, ...stalls(far)], [0, 0, 0]);
});

test("chargement puis utilisation : 1 suspension avec bypass, 2 sans", () => {
  const p = trace("lw r8, 0(r29)\naddu r9, r8, r0");
  assert.deepEqual(diagram(p.forwarded), ["IFC DEC EXE MEM WBK", ". IFC DEC dec EXE MEM WBK"]);
  assert.deepEqual(p.forwarded.slots[1]!.forwards, [{ reg: 8, from: "MEM", to: "EXE", producer: 1 }]);
  assert.equal(p.plain.stats.stalls, 2);
  assert.equal(trace("lw r8, 0(r29)\nsw r8, 4(r29)").forwarded.stats.stalls, 1, "pas de bypass vers MEM : la donnée est attendue dans EXE");
});

test("le branchement lit ses registres dans DEC : 1 suspension après un calcul, 2 après un chargement", () => {
  const alu = trace("addiu r8, r0, 1\nbeq r8, r0, fin\nfin: nop").forwarded;
  assert.equal(alu.slots[1]!.stalls, 1);
  assert.deepEqual(alu.slots[1]!.forwards, [{ reg: 8, from: "EXE", to: "DEC", producer: 1 }]);
  assert.equal(trace("lw r8, 0(r29)\nbeq r8, r8, fin\nfin: nop").forwarded.stats.stalls, 2);
  assert.equal(trace("addiu r8, r0, 1\nbeq r8, r0, fin\nfin: nop").plain.stats.stalls, 2);
});

test("branchement pris sans delay slot : l'instruction chargée est annulée", () => {
  const { forwarded } = trace("b fin\naddiu r8, r0, 1\nfin: nop");
  assert.deepEqual(diagram(forwarded), ["IFC DEC EXE MEM WBK", ". IFC X", ". . IFC DEC EXE MEM WBK"]);
  assert.deepEqual([forwarded.slots[1]!.text, forwarded.slots[1]!.flushed], ["addiu r8, r0, 1", true]);
  assert.deepEqual(forwarded.stats, { instructions: 2, cycles: 3, span: 7, stalls: 0, flushes: 1 });
  assert.equal(forwarded.slots[0]!.text, "beq r0, r0, fin", "la cible garde le nom du label");
});

test("branchement non pris : rien n'est perdu", () => {
  for (const depth of DEPTHS) assert.equal(trace("bne r0, r0, fin\nnop\nfin: nop", false, depth).forwarded.stats.flushes, 0);
});

test("avec delay slot : à 5 étages, aucun cycle perdu", () => {
  const { forwarded } = trace("b fin\naddiu r8, r0, 1\nnop\nfin: nop", true);
  assert.deepEqual(forwarded.stats, { instructions: 3, cycles: 3, span: 7, stalls: 0, flushes: 0 });
  assert.equal(forwarded.slots.some(s => s.flushed), false);
});

test("branchement suspendu puis pris : l'attente et l'annulation s'enchaînent", () => {
  const { forwarded } = trace("addiu r8, r0, 1\nbne r8, r0, fin\naddiu r9, r0, 1\nfin: nop");
  assert.deepEqual(diagram(forwarded), ["IFC DEC EXE MEM WBK", ". IFC ifc DEC EXE MEM WBK", ". . . IFC X", ". . . . IFC DEC EXE MEM WBK"]);
});

test("r0 ne crée pas de dépendance ; l'appel système attend ses arguments", () => {
  assert.equal(trace("addiu r0, r0, 5\naddu r8, r0, r0").plain.stats.stalls, 0);
  const p = trace("li r2, 10\nsyscall").plain;
  assert.deepEqual([p.slots[1]!.stalls, p.slots[1]!.cause], [2, { reg: 2, producer: 1 }]);
});

/* ---------- 7 étages ---------- */

test("7 étages sans dépendance : un cycle par instruction, d'IFC à IFC", () => {
  const p = seven("addiu r8, r0, 1\naddiu r9, r0, 2\naddiu r10, r0, 3");
  assert.deepEqual(p.forwarded.stats, { instructions: 3, cycles: 3, span: 9, stalls: 0, flushes: 0 });
  assert.deepEqual(diagram(p.forwarded), [
    "IFC1 IFC2 DEC EXE MEM1 MEM2 WBK",
    ". IFC1 IFC2 DEC EXE MEM1 MEM2 WBK",
    ". . IFC1 IFC2 DEC EXE MEM1 MEM2 WBK"
  ]);
});

test("7 étages, dépendances sur un calcul : bypass depuis EXE, MEM1 puis MEM2", () => {
  const from = (gap: number) => seven(`addiu r8, r0, 1\n${"nop\n".repeat(gap)}addu r9, r8, r0`).forwarded;
  assert.deepEqual([0, 1, 2, 3].map(g => from(g).slots.at(-1)!.forwards.map(f => f.from)), [["EXE"], ["MEM1"], ["MEM2"], []]);
  assert.deepEqual([0, 1, 2, 3].map(g => from(g).stats.stalls), [0, 0, 0, 0]);
  assert.deepEqual([0, 1, 2, 3].map(g => seven(`addiu r8, r0, 1\n${"nop\n".repeat(g)}addu r9, r8, r0`).plain.stats.stalls), [3, 2, 1, 0]);
});

test("7 étages : un chargement fait attendre 2 cycles, 3 pour un branchement", () => {
  const p = seven("lw r8, 0(r29)\naddu r9, r8, r0");
  assert.deepEqual(diagram(p.forwarded), ["IFC1 IFC2 DEC EXE MEM1 MEM2 WBK", ". IFC1 IFC2 DEC dec dec EXE MEM1 MEM2 WBK"]);
  assert.deepEqual(p.forwarded.slots[1]!.forwards, [{ reg: 8, from: "MEM2", to: "EXE", producer: 1 }]);
  assert.deepEqual(stalls(p), [2, 3]);
  assert.equal(seven("lw r8, 0(r29)\nsw r8, 4(r29)").forwarded.stats.stalls, 2);
  assert.equal(seven("addiu r8, r0, 1\nbeq r8, r0, f\nf: nop").forwarded.stats.stalls, 1);
  assert.equal(seven("lw r8, 0(r29)\nbeq r8, r8, f\nf: nop").forwarded.stats.stalls, 3);
});

test("7 étages : les instructions qui suivent une suspension patientent dans les étages précédents", () => {
  const p = seven("lw r8, 0(r29)\naddu r9, r8, r0\nnop\nnop").forwarded;
  assert.deepEqual(diagram(p).slice(2), [
    ". . IFC1 IFC2 ifc2 ifc2 DEC EXE MEM1 MEM2 WBK",
    ". . . IFC1 ifc1 ifc1 IFC2 DEC EXE MEM1 MEM2 WBK"
  ]);
});

test("7 étages, branchement pris sans delay slot : deux instructions annulées", () => {
  const p = seven("b fin\naddiu r8, r0, 1\naddiu r9, r0, 1\naddiu r10, r0, 1\nfin: nop").forwarded;
  assert.deepEqual(diagram(p), [
    "IFC1 IFC2 DEC EXE MEM1 MEM2 WBK",
    ". IFC1 IFC2 X",
    ". . IFC1 X",
    ". . . IFC1 IFC2 DEC EXE MEM1 MEM2 WBK"
  ]);
  assert.deepEqual(p.stats, { instructions: 2, cycles: 4, span: 10, stalls: 0, flushes: 2 });
});

test("7 étages avec delay slot : il est exécuté, une seule instruction est annulée", () => {
  const p = seven("b fin\naddiu r8, r0, 1\naddiu r9, r0, 1\nfin: nop", true).forwarded;
  assert.deepEqual(diagram(p), [
    "IFC1 IFC2 DEC EXE MEM1 MEM2 WBK",
    ". IFC1 IFC2 DEC EXE MEM1 MEM2 WBK",
    ". . IFC1 X",
    ". . . IFC1 IFC2 DEC EXE MEM1 MEM2 WBK"
  ]);
  assert.deepEqual([p.slots[2]!.text, p.stats.flushes], ["addiu r9, r0, 1", 1]);
});

test("7 étages, branchement suspendu puis pris", () => {
  const p = seven("lw r8, 0(r29)\nbeq r8, r8, fin\nnop\nnop\nfin: nop").forwarded;
  assert.deepEqual(diagram(p), [
    "IFC1 IFC2 DEC EXE MEM1 MEM2 WBK",
    ". IFC1 IFC2 ifc2 ifc2 ifc2 DEC EXE MEM1 MEM2 WBK",
    ". . IFC1 ifc1 ifc1 ifc1 IFC2 X",
    ". . . . . . IFC1 X",
    ". . . . . . . IFC1 IFC2 DEC EXE MEM1 MEM2 WBK"
  ]);
});

/* ---------- Totaux ---------- */

test("les cycles se décomposent en instructions + suspensions + cycles perdus, d'IFC à IFC", () => {
  const source = `
    li r8, 50
    li r9, 0
    boucle: lw r10, 0(r29)
    addu r9, r9, r10
    addiu r8, r8, -1
    bne r8, r0, boucle
    li r2, 10
    syscall`;
  for (const delaySlot of [false, true]) for (const depth of DEPTHS) {
    // Avec delay slot, « li r2, 10 » occupe le créneau : le programme reste correct.
    const { forwarded, plain } = trace(source, delaySlot, depth);
    for (const p of [forwarded, plain]) {
      const s = p.stats;
      assert.equal(s.cycles, s.instructions + s.stalls + s.flushes, `${depth} ${delaySlot}`);
      assert.equal(s.span, depth - 1 + s.cycles, "le WBK de la dernière tombe profondeur − 1 cycles plus loin");
    }
    assert.ok(forwarded.stats.cycles < plain.stats.cycles);
    // 49 retours au début de la boucle : 0, 1 ou 2 cycles perdus à chaque fois.
    assert.equal(forwarded.stats.flushes, 49 * (depth === 5 ? (delaySlot ? 0 : 1) : (delaySlot ? 1 : 2)));
  }
});

test("chaque étage n'est occupé que par une instruction à la fois", () => {
  const source = "li r8, 20\nb1: lw r9, 0(r29)\nbeq r9, r8, b2\naddu r9, r9, r9\nb2: addiu r8, r8, -1\nsw r9, 4(r29)\nbgtz r8, b1\nnop";
  for (const delaySlot of [false, true]) for (const depth of DEPTHS) {
    const p = trace(source, delaySlot, depth);
    for (const model of [p.forwarded, p.plain]) {
      const names = stageNames(depth);
      for (let cycle = 1; cycle <= model.stats.span; cycle++) {
        const used = model.slots.map(s => cellAt(s, cycle, names)?.stage).filter(s => s && s !== "X");
        assert.equal(new Set(used).size, used.length, `${depth} étages, cycle ${cycle} : ${used.join(" ")}`);
      }
    }
  }
});

test("le chronogramme ne garde que les dernières lignes, sans fausser les totaux", () => {
  const sim = new Simulator(build("li r8, 3000\nb: addiu r8, r8, -1\nbne r8, r0, b"));
  const p = tracePipelines(sim, 100);
  while (sim.step());
  assert.ok(p[5].forwarded.slots.length <= 150);
  assert.equal(p[7].forwarded.stats.instructions, 6001);
});

/* ---------- Superscalaire ×2 ---------- */

/** Chronogramme SS2 : une lettre par cycle, minuscule quand l'instruction attend. */
function wide(source: string, delaySlot = true) {
  const sim = new Simulator(build(source), { delaySlot });
  const p = tracePipelines(sim);
  while (sim.step());
  assert.equal(sim.error, null);
  const { slots, stats, buffer } = p.ss2.forwarded.view();
  const lines = slots.map(s => `${s.text.split(" ")[0]!.padEnd(6)}${Array.from({ length: stats.span }, (_, i) => {
    const c = cellAt(s, i + 1, stageNames(5)), letter = c ? c.stage[0]! : ".";
    return c?.wait ? letter.toLowerCase() : letter;
  }).join("")}`);
  return { lines, stats, slots, buffer, models: p };
}

test("superscalaire : deux instructions indépendantes par cycle", () => {
  const { lines, stats } = wide("addiu r8, r0, 1\naddiu r9, r0, 2\naddiu r10, r0, 3\naddiu r11, r0, 4");
  assert.deepEqual(lines, ["addiu IDEMW.", "addiu IDEMW.", "addiu .IDEMW", "addiu .IDEMW"]);
  assert.deepEqual(stats, { instructions: 4, cycles: 2, span: 6, stalls: 0, flushes: 0 });
});

test("superscalaire : un saut pris retarde la cible d'un cycle et annule ce qui la précédait", () => {
  const { lines, stats } = wide("b fin\nnop\naddiu r8, r0, 1\naddiu r9, r0, 1\nfin: nop");
  assert.deepEqual(lines, [
    "beq   IDEMW..",
    "nop   IDEMW..",
    "addiu .IX....",
    "addiu .IX....",
    "nop   ..IDEMW",
    "nop*  ..IDEMW"
  ]);
  assert.deepEqual([stats.instructions, stats.flushes], [3, 1]);
});

test("superscalaire : une cible non alignée est chargée seule", () => {
  const { lines } = wide("b fin\nnop\nnop\nfin: addiu r8, r0, 1\naddiu r9, r0, 1");
  assert.deepEqual(lines.slice(-4), ["addiu ..IDEMW.", "nop*  ..IDEMW.", "addiu ...IDEMW", "nop*  ...IDEMW"]);
});

test("superscalaire : consulter en cours d'exécution ne change pas le résultat", () => {
  const source = "li r8, 30\nb: lw r9, 0(r29)\naddu r10, r9, r8\naddiu r8, r8, -1\nbne r8, r0, b\nnop";
  for (const delaySlot of [false, true]) {
    const sim = new Simulator(build(source), { delaySlot });
    const p = tracePipelines(sim);
    while (sim.step()) p.ss2.forwarded.view();
    const step = p.ss2.forwarded.view(), once = wide(source, delaySlot);
    assert.deepEqual(step, { slots: once.slots, stats: once.stats, buffer: once.buffer });
    assert.equal(step.stats.instructions, once.models[5].forwarded.stats.instructions);
    assert.ok(step.stats.cycles < once.models[5].forwarded.stats.cycles);
  }
});

test("superscalaire : à l'exécution, le buffer tient en quatre places et chaque instruction y passe avant son DEC", () => {
  const source = "li r8, 30\nb: lw r9, 0(r29)\naddu r10, r9, r8\naddiu r8, r8, -1\nbne r8, r0, b\nnop";
  for (const delaySlot of [false, true]) {
    const { buffer, slots, stats } = wide(source, delaySlot);
    for (let c = 1; c <= stats.span; c++) assert.ok(bufferAt(buffer, c).length <= PLACES, `cycle ${c}`);
    assert.deepEqual(buffer.filter(b => !b.cancelled).map(b => b.to), slots.filter(s => s.n).map(s => s.enter.at(-1)));
    assert.ok(buffer.some(b => b.cancelled));
  }
});
