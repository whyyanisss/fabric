import { test } from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_ASM, scheduleOf } from "../src/core/asmpipe/asmpipe.ts";
import { readAsm, schedule, type ScheduleOptions } from "../src/core/asmpipe/schedule.ts";
import { cellAt, stageNames } from "../../mips/src/core/pipeline.ts";

const base: ScheduleOptions = { depth: 5, ways: 1, forwarding: true };
const run = (src: string, more: Partial<ScheduleOptions> = {}) => schedule(src, { ...base, ...more });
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
const chart = (src: string, forwarding = true) => {
  const s = run(src, { ways: 2, forwarding }), names = stageNames(5);
  return s.slots.map(slot => {
    let line = "";
    for (let c = 1; c <= s.cycles; c++) {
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
  assert.deepEqual([s.instructions, s.cycles], [6, 10]);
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
  assert.deepEqual(scheduleOf({ source: "add r1,r2,r3", ways: 2, depth: 7 }).cycles, 5);
});
