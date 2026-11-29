import { test } from "node:test";
import assert from "node:assert/strict";
import { DATA_BASE, STACK_TOP } from "../src/core/isa.ts";
import { Simulator } from "../src/core/simulator.ts";
import { build, execute } from "./helpers.ts";

test("factorielle récursive : pile, appels, affichage", () => {
  const sim = execute(`
    main:  li r4, 10
           jal fact
           move r4, r2
           li r2, 1
           syscall
           li r2, 10
           syscall
    fact:  addiu r29, r29, -8
           sw r31, 4(r29)
           sw r4, 0(r29)
           li r2, 1
           blez r4, retour
           addiu r4, r4, -1
           jal fact
           lw r4, 0(r29)
           mul r2, r2, r4
    retour: lw r31, 4(r29)
           addiu r29, r29, 8
           jr r31`);
  assert.equal(sim.error, null);
  assert.equal(sim.output, "3628800");
  assert.equal(sim.reason, "Programme terminé (exit)");
  assert.equal(sim.reg[29], STACK_TOP);
});

test("arithmétique 32 bits : signes, décalages, HI / LO", () => {
  const sim = execute(`
    li r8, -7
    li r9, 2
    div r8, r9
    mflo r10
    mfhi r11
    mult r8, r8
    mflo r12
    multu r8, r9
    mfhi r13
    sra r14, r8, 1
    srl r15, r8, 28
    sltu r16, r8, r9
    slt r17, r8, r9
    li r18, 0x80000000
    li r19, -1
    div r18, r19
    mflo r20
    div r9, r0
    mflo r21
    nor r0, r8, r9`);
  assert.deepEqual([10, 11, 14].map(i => sim.reg[i]! | 0), [-3, -1, -4]);
  assert.deepEqual([12, 13, 15, 16, 17].map(i => sim.reg[i]), [49, 1, 15, 0, 1]);
  assert.deepEqual([sim.reg[20], sim.reg[21], sim.reg[0]], [0x80000000, 0x80000000, 0]);
  assert.equal(sim.reason, "Fin du programme (le code se termine sans syscall exit)");
});

test("mémoire petit-boutiste, extensions de signe", () => {
  const sim = execute(`
    .data
    v: .word 0x8081f2f3
    .text
    la r8, v
    lb r9, 0(r8)
    lbu r10, 0(r8)
    lh r11, 2(r8)
    lhu r12, 2(r8)
    sb r9, 1(r8)
    sh r10, 2(r8)
    lw r13, v`);
  assert.deepEqual([9, 10, 11, 12, 13].map(i => sim.reg[i]), [0xfffffff3, 0xf3, 0xffff8081, 0x8081, 0x00f3f3f3]);
  assert.equal(sim.read(DATA_BASE, 4), 0x00f3f3f3);
});

test("erreurs d'exécution : adresse de l'instruction fautive", () => {
  const error = (source: string) => { const s = execute(source); return [s.error, s.errorPc]; };
  assert.deepEqual(error("li r8, 0x7fffffff\naddi r8, r8, 1"), ["Dépassement arithmétique (overflow)", 0x00400008]);
  assert.deepEqual(error("lw r8, 2(r0)"), ["Accès mémoire non aligné à 0x00000002", 0x00400000]);
  assert.deepEqual(error("jr r0"), ["PC invalide : 0x00000000 (en dehors du code)", 0]);
  assert.deepEqual(error("li r2, 99\nsyscall"), ["Syscall non supporté : $v0 = 99", 0x00400004]);
  assert.deepEqual(error("break"), ["Instruction 'break' exécutée", 0x00400000]);
});

test("delay slot : l'instruction qui suit un branchement pris est exécutée", () => {
  const source = `
    jal f
    addiu r8, r8, 1
    addiu r9, r9, 1
    li r2, 10
    syscall
    f: jr r31
    addiu r10, r10, 1`;
  const without = execute(source);
  assert.deepEqual([8, 9, 10].map(i => without.reg[i]), [1, 1, 0]);
  const delayed = execute(source, { delaySlot: true });
  // Avec delay slot, jal revient après lui : r8 n'est incrémenté qu'une fois.
  assert.deepEqual([8, 9, 10].map(i => delayed.reg[i]), [1, 1, 1]);
});

test("saisies : le simulateur attend la réponse, puis reprend", () => {
  const sim = new Simulator(build(`
    .data
    tampon: .space 16
    .text
    li r2, 5
    syscall
    move r8, r2
    la r4, tampon
    li r5, 4
    li r2, 8
    syscall
    li r2, 4
    syscall
    li r2, 12
    syscall`));
  while (!sim.pending) sim.step();
  assert.equal(sim.pending, "entier");
  const pc = sim.pc, steps = sim.steps;
  assert.equal(sim.step(), false, "rien ne bouge pendant l'attente");
  assert.deepEqual([sim.pc, sim.steps], [pc, steps]);
  sim.answer("-42");
  assert.deepEqual([sim.reg[2]! | 0, sim.pc, sim.steps, sim.pending], [-42, pc + 4, steps + 1, null]);
  while (!sim.pending) sim.step();
  assert.equal(sim.pending, "chaîne");
  sim.answer("bonjour");
  while (!sim.pending) sim.step();
  assert.equal(sim.drainOutput(), "bon", "tronquée à la taille du tampon");
  sim.answer("Z");
  assert.equal(sim.reg[2], 90);
});

test("saisie invalide ou annulée : arrêt avec message", () => {
  assert.equal(execute("li r2, 5\nsyscall", { inputs: ["douze"] }).error, "Entier invalide : 'douze'");
  assert.equal(execute("li r2, 5\nsyscall", { inputs: [null] }).error, "Entrée annulée par l'utilisateur");
});

test("appels d'affichage", () => {
  const sim = execute(`
    .data
    s: .asciiz "été "
    .text
    la r4, s
    li r2, 4
    syscall
    li r4, -1
    li r2, 1
    syscall
    li r2, 36
    syscall
    li r2, 34
    syscall
    li r4, 10
    li r2, 11
    syscall
    li r2, 35
    syscall
    li r4, 3
    li r2, 17
    syscall`);
  assert.equal(sim.output, "été -142949672950xffffffff\n" + "1010".padStart(32, "0"));
  assert.equal(sim.reason, "Programme terminé (exit2, code 3)");
});

test("reset remet l'état initial", () => {
  const sim = execute(".data\nv: .word 1\n.text\nli r8, 9\nsw r8, v");
  sim.reset();
  assert.deepEqual([sim.reg[8], sim.read(DATA_BASE, 4), sim.steps, sim.halted], [0, 1, 0, false]);
});
