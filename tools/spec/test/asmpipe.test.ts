import { test } from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_ASM, asmPipeScene, createAsmPipe, scheduleOf } from "../src/core/asmpipe/asmpipe.ts";
import { readAsm, schedule, type ScheduleOptions } from "../../mips/src/core/schedule.ts";
import { cellAt, stageNames } from "../../mips/src/core/pipeline.ts";
import { bufferAt, PLACES, rowsOf } from "../../mips/src/core/chart.ts";
import { FONTS } from "./fonts.ts";

const base: ScheduleOptions = { depth: 5, ways: 1, forwarding: true, taken: false, delaySlot: true };
const run = (src: string, more: Partial<ScheduleOptions> = {}) => schedule(readAsm(src), { ...base, ...more });
const rows = (src: string, more: Partial<ScheduleOptions> = {}) => run(src, more).slots.map(s => [...s.enter, s.x]);
/** Suspensions de la dernière instruction, et étage où elle reçoit son bypass. */
const last = (src: string, forwarding = true) => {
  const s = run(src, { forwarding }).slots.at(-1)!;
  return [s.stalls, s.forwards.map(f => `${f.from}>${f.to}`).join()] as const;
};

const ALU = "add r8, r1, r2\n", LOAD = "lw r8, 0(r1)\n";

test("branchements et sauts par registre : registres nécessaires dans DEC", () => {
  for (const use of ["beq r8, r0, x", "bne r8, r3, x", "blez r8, x", "bgtz r8, x", "bltz r8, x", "bgez r8, x", "jr r8", "jalr r8"]) {
    assert.deepEqual(last(ALU + use), [1, "EXE>DEC"], use);
    // Le dernier DEC tombe au cycle WBK du chargement : lu dans le banc de registres, sans bypass.
    assert.deepEqual(last(LOAD + use), [2, ""], use);
  }
});

test("calculs : registres nécessaires dans EXE", () => {
  assert.deepEqual(last(ALU + "addi r9, r8, 1"), [0, "EXE>EXE"]);
  assert.deepEqual(last(LOAD + "addi r9, r8, 1"), [1, "MEM>EXE"]);
});

test("chargements et rangements : adresse et donnée rangée nécessaires dans EXE", () => {
  for (const use of ["lw r9, 0(r8)", "sw r9, 0(r8)", "sw r8, 0(r3)", "sb r8, 0(r3)"]) {
    assert.deepEqual(last(ALU + use), [0, "EXE>EXE"], use);
    assert.deepEqual(last(LOAD + use), [1, "MEM>EXE"], use);
  }
});

test("sans bypass : lecture dans DEC au cycle WBK du producteur", () => {
  for (const use of ["addi r9, r8, 1", "sw r8, 0(r3)", "beq r8, r0, x"]) assert.deepEqual(last(ALU + use, false), [2, ""], use);
});

test("dessin seulement : chaque ligne une fois, telle qu'écrite, sans rien vérifier", () => {
  const s = scheduleOf({ source: SAMPLE_ASM });
  assert.equal(s.instructions, 6);
  assert.deepEqual(s.slots.map(x => x.text).slice(0, 2), ["loop: lw r8, 0(r4)", "addi r9, r8, 1"]);
  assert.deepEqual(run("debut:\n lw $t0, 4($sp)\n beq r6, r0, loop\n\nloop:").slots.map(x => x.text), ["debut: lw $t0, 4($sp)", "beq r6, r0, loop"]);
  assert.deepEqual(run("li r1, 0x12345678\nfoo r2, r1\n.word 3\nj nulle_part").slots.map(x => x.text), ["li r1, 0x12345678", "foo r2, r1", "j nulle_part"]);
  assert.equal(run("").instructions, 0);
});

test("commentaires « ; » ou « # »", () => {
  assert.equal(readAsm("lw r1, 0(r2) # a\nnop ; b").map(l => l.comment).join(), "a,b");
});

test("un branchement attend avant DEC, un calcul avant EXE", () => {
  // [IFC, DEC, EXE] de chaque ligne.
  assert.deepEqual(rows("addu r6, r6, r7\nlw r6, 0(r4)\nbeq r6, r0, loop\nnop"), [[1, 2, 3], [2, 3, 4], [3, 6, 7], [6, 7, 8]]);
  assert.deepEqual(rows("lw r8, 0(r4)\naddi r9, r8, 1"), [[1, 2, 3], [2, 3, 5]]);
});

// Cases d'une ligne, cycle par cycle : « . » avant le chargement, minuscule quand l'instruction attend.
const chart = (src: string, more: Partial<ScheduleOptions> = {}) => {
  const s = run(src, { ways: 2, ...more }), names = stageNames(5);
  return s.slots.map(slot => {
    let line = "";
    for (let c = 1; c <= s.span; c++) {
      const at = cellAt(slot, c, names), letter = at ? at.stage[0]! : ".";
      line += at?.wait ? letter.toLowerCase() : letter;
    }
    return `${slot.text.split(" ")[0]!.padEnd(6)}${line}`;
  });
};
const arrows = (src: string) => run(src, { ways: 2 }).slots.flatMap(s => s.forwards.map(f => `${s.text}: r${f.reg} ${f.from}>${f.to}`));

// Cours « Le processeur superscalaire (SS2) », exemple 0.
const EX0 = "lw r6, 0(r5)\nsll r6, r6, 1\nsw r6, 0(r5)\naddiu r5, r5, 4\nbne r5, r7, loop\nnop";
// Exemple 1 : la boucle déroulée.
const EX1 = "lw r6, 0(r5)\nlw r8, 4(r5)\naddiu r5, r5, 8\nsll r6, r6, 1\nsll r8, r8, 1\nsw r6, -8(r5)\nbne r5, r7, loop\nsw r8, -4(r5)";

test("SS2, exemple 0 du cours : bulles nop*, attentes et bypass", () => {
  assert.deepEqual(chart(EX0), [
    "lw    IDEMW.....",
    "nop*  IDEMW.....",
    "sll   .IDdEMW...",
    "nop*  .IDdEMW...",
    "sw    ..IiDEMW..",
    "addiu ..IiDEMW..",
    "bne   ....IiDEMW",
    "nop   ....IiDEMW"
  ]);
  assert.deepEqual(arrows(EX0), ["sll r6, r6, 1: r6 MEM>EXE", "sw r6, 0(r5): r6 EXE>EXE", "bne r5, r7, loop: r5 EXE>DEC"]);
  const s = run(EX0, { ways: 2 });
  assert.deepEqual([s.instructions, s.cycles, s.span], [6, 6, 10]);
});

test("SS2, exemple 1 du cours : voies indépendantes et un seul accès mémoire", () => {
  assert.deepEqual(chart(EX1), [
    "lw    IDEMW....",
    "lw    IDEeMW...",
    "addiu .IDEMW...",
    "sll   .IDdEMW..",
    "sll   ..IDdEMW.",
    "sw    ...IDEMW.",
    "bne   ....IDEMW",
    "sw    ....IDEMW"
  ]);
});

test("SS2 : jamais deux instructions dépendantes au même lancement", () => {
  assert.deepEqual(chart("add r1,r2,r3\nadd r4,r1,r1"), ["add   IDEMW.", "nop*  IDEMW.", "add   .IDEMW", "nop*  .IDEMW"]);
});

test("SS2, règle 8 : un branchement attend que son delay slot soit dans le tampon", () => {
  assert.deepEqual(chart("add r1,r2,r3\nbeq r4,r5,x\nnop"), ["add   IDEMW.", "nop*  IDEMW.", "beq   .IDEMW", "nop   .IDEMW"]);
});

test("SS2, règle 13 : deux écritures du même registre ne sont pas en WBK ensemble", () => {
  assert.deepEqual(chart("add r1,r2,r3\nadd r1,r4,r5"), ["add   IDEMW.", "add   IDEMmW"]);
});

test("superscalaire : toujours 5 étages", () => {
  assert.deepEqual(scheduleOf({ source: "add r1,r2,r3", ways: 2, depth: 7 }).span, 5);
});

/* ---------- Branchements pris ---------- */

const FORWARD = "beq r1, r0, fin\nadd r2, r3, r4\nadd r5, r3, r4\nadd r6, r3, r4\nfin: sub r7, r3, r4\nnop";

test("branchement pris vers l'avant : annulation, puis la cible", () => {
  assert.deepEqual(chart(FORWARD, { ways: 1, taken: true, delaySlot: false }), ["beq   IDEMW...", "add   .IX.....", "fin:  ..IDEMW.", "nop   ...IDEMW"]);
  assert.deepEqual(chart(FORWARD, { ways: 1, taken: true }), ["beq   IDEMW...", "add   .IDEMW..", "fin:  ..IDEMW.", "nop   ...IDEMW"]);
  assert.equal(run(FORWARD, { taken: true, delaySlot: false }).flushes, 1);
  assert.deepEqual(run(FORWARD, { depth: 7, taken: true }).slots.map(s => s.flushed), [false, false, true, false, false]);
});

test("branchement non pris : le delay slot ne change rien", () => {
  assert.deepEqual(rows(FORWARD), rows(FORWARD, { delaySlot: false }));
  assert.equal(run(FORWARD).slots.length, 6);
});

test("boucle prise : la cible est montrée une fois, puis le dessin s'arrête", () => {
  const s = run(`${SAMPLE_ASM}\nadd r1, r2, r3`, { taken: true });
  assert.deepEqual(s.slots.map(x => x.text.split(" ")[0]), ["loop:", "addi", "sw", "addiu", "bne", "nop", "loop:"]);
  assert.equal(run("x: b x", { taken: true, delaySlot: false }).slots.length, 2);
});

test("cible inconnue : les instructions annulées ferment le dessin", () => {
  for (const jump of ["jr r31", "beq r1, r0, ailleurs"]) {
    const s = run(`${jump}\nadd r2, r3, r4\nadd r5, r3, r4`, { taken: true, delaySlot: false });
    assert.deepEqual(s.slots.map(x => x.flushed), [false, true], jump);
    assert.deepEqual([s.cycles, s.span], [2, 5]);
  }
  assert.equal(run("nop\nb x", { taken: true }).slots.length, 2);
});

test("superscalaire, boucle prise : la cible garde sa vraie voisine de lancement", () => {
  assert.deepEqual(chart(`loop: ${EX1}`, { taken: true }).slice(-2), ["loop: ......IDEMW.", "lw    ......IDEeMW"]);
  assert.deepEqual(chart("x: add r1,r2,r3\nadd r4,r5,r6\nb x\nnop", { taken: true }).slice(-2), ["x:    ...IDEMW", "add   ...IDEMW"]);
});

/* ---------- Cycles d'IFC à IFC, buffer d'instructions ---------- */

/** Une ligne par place du buffer, une colonne par cycle. */
const buffer = (src: string, cycles: number, more: Partial<ScheduleOptions> = {}) => {
  const s = run(src, { ways: 2, ...more });
  return Array.from({ length: PLACES }, (_, k) => Array.from({ length: cycles }, (_, c) => bufferAt(s.buffer, c + 1)[k]?.op ?? "-").join(" "));
};

test("cours : 7 cycles par tour pour l'exemple 0, 6 pour l'exemple 1, d'IFC à IFC", () => {
  const turn = (src: string) => { const s = run(`loop: ${src}`, { ways: 2, taken: true }); return [s.instructions, s.cycles]; };
  assert.deepEqual(turn(EX0), [6, 7]);
  assert.deepEqual(turn(EX1), [8, 6]);
});

test("scalaire : le tour finit à l'IFC de la cible, qui n'est pas comptée", () => {
  for (const delaySlot of [false, true]) for (const depth of [5, 7] as const) {
    const s = run(SAMPLE_ASM, { taken: true, delaySlot, depth });
    assert.equal(s.cycles, s.slots.at(-1)!.enter[0]! - 1);
    assert.equal(s.instructions, delaySlot ? 6 : 5);
  }
});

test("buffer : le schéma du cours pour l'exemple 0, x et y compris", () => {
  assert.deepEqual(buffer(`loop: ${EX0}`, 11, { taken: true }), [
    "- lw sll sw sw bne bne - lw sll sw",
    "- sll sw addiu addiu nop nop - sll sw addiu",
    "- - addiu bne bne x x - - addiu bne",
    "- - - nop nop y y - - - nop"
  ]);
});

test("buffer : jamais plus de quatre instructions, avec ou sans bypass ni delay slot", () => {
  for (const forwarding of [false, true]) for (const delaySlot of [false, true]) for (const taken of [false, true]) for (const src of [EX0, EX1, SAMPLE_ASM.slice(6), FORWARD]) {
    const s = run(`loop: ${src}`, { ways: 2, forwarding, delaySlot, taken });
    for (let c = 1; c <= s.span; c++) assert.ok(bufferAt(s.buffer, c).length <= PLACES, `${src} cycle ${c}`);
  }
});

test("dessin : l'opcode seul, sans étiquette ni opérandes", () => {
  const o = createAsmPipe("p", 0, 0, FONTS), texts = asmPipeScene(o, FONTS).fragments.map(t => t.text);
  for (const op of ["lw", "addi", "sw", "addiu", "bne", "nop"]) assert.ok(texts.includes(op), op);
  assert.ok(!texts.some(t => /loop|0\(r4\)|dépendances|→|attend/.test(t)));
});

test("dessin : toutes les coordonnées sont valides et restent dans le bloc", () => {
  for (const ways of [1, 2] as const) for (const depth of [5, 7] as const) for (const cell of [4, 8, 14]) for (const taken of [false, true]) {
    const o = createAsmPipe("p", 0, 0, FONTS, `${FORWARD}\nlw r1, 0(r2)\nbeq r1, r0, fin\nnop`);
    o.props = { ...o.props, ways, depth, cell, taken, delaySlot: false, arrows: true };
    const scene = asmPipeScene(o, FONTS);
    for (const p of scene.paths) assert.doesNotMatch(p.d, /NaN|undefined|Infinity/);
    for (const t of scene.fragments) assert.ok(t.x >= 0 && t.y > 0 && t.y <= scene.height, t.text);
  }
});

test("superscalaire, branchement pris : pas de ligne annulée, la cible est annoncée", () => {
  const src = "loop: beq r1, r0, fin\nnop\naddiu r8, r0, 1\nfin: sw r8, 0(r4)\nbne r4, r5, loop\nnop";
  const slots = run(src, { ways: 2, taken: true }).slots, rows = rowsOf(slots, 2);
  assert.ok(slots.some(s => s.flushed));
  assert.equal(rows.some(r => r.slot.flushed), false);
  assert.deepEqual(rows.filter(r => r.jump !== null).map(r => [r.jump, r.slot.n]), [["fin", 3], ["loop", 6]]);
  assert.equal(rowsOf(slots, 1).length, slots.length);
  // Cible placée juste après le delay slot : le saut se voit quand même.
  assert.deepEqual(rowsOf(run("beq r1, r0, fin\nnop\nfin: nop\nnop", { ways: 2, taken: true }).slots, 2).map(r => r.jump), [null, null, "fin", null]);
  assert.ok(rowsOf(run(src, { ways: 2 }).slots, 2).every(r => r.jump === null));
});
