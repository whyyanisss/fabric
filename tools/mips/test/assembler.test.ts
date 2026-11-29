import { test } from "node:test";
import assert from "node:assert/strict";
import { hexImage, rowAt } from "../src/core/assembler.ts";
import { decode } from "../src/core/decode.ts";
import { AsmError } from "../src/core/expr.ts";
import { DATA_BASE, TEXT_BASE } from "../src/core/isa.ts";
import { build } from "./helpers.ts";

const hex = (source: string) => build(source).words.map(w => w.toString(16).padStart(8, "0"));

test("codage des formats R, I et J", () => {
  assert.deepEqual(hex(`
    addu $t0, $t1, $t2
    sll r8, r9, 4
    sllv r8, r9, r10
    addiu r29, r29, -8
    lui r4, 0x1001
    lw r8, 4(r29)
    sw $ra, -4($sp)
    mult r8, r9
    mfhi r2
    jr r31
    jalr r25
    syscall`), ["012a4021", "00094100", "01494004", "27bdfff8", "3c041001", "8fa80004", "afbffffc", "01090018", "00001010", "03e00008", "0320f809", "0000000c"]);
});

test("branchements et sauts vers des labels, en avant et en arrière", () => {
  const p = build(`
    main:  addiu r8, r0, 3
    boucle: addiu r8, r8, -1
           bne r8, r0, boucle
           beq r0, r0, fin
           j main
    fin:   bgezal r0, boucle`);
  assert.deepEqual(p.words.map(w => w & 0xffff).slice(2, 4), [0xfffe, 1]);
  assert.equal(p.words[4], 0x08100000);
  assert.equal(p.entry, TEXT_BASE);
  assert.equal(p.labels.get("fin"), TEXT_BASE + 20);
});

test("les pseudo-instructions se développent et gardent leur ligne source", () => {
  const p = build(`
    .data
    x: .word 5
    .text
    li r8, 0x12345678
    li r9, 40000
    li r10, -3
    la r11, x
    lw r12, x
    blt r8, r9, 0x00400000
    div r13, r8, r9
    nop`);
  assert.deepEqual(p.words.map((w, i) => decode(w, TEXT_BASE + 4 * i).text), [
    "lui r8, 0x1234", "ori r8, r8, 0x5678", "ori r9, r0, 0x9c40", "addiu r10, r0, -3",
    "lui r11, 0x1001", "ori r11, r11, 0x0000", "lui r1, 0x1001", "lw r12, 0(r1)",
    "slt r1, r8, r9", "bne r1, r0, 0x00400000", "div r8, r9", "mflo r13", "nop"
  ]);
  assert.deepEqual(p.rows, [4, 4, 5, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11]);
  assert.equal(rowAt(p, TEXT_BASE + 4), 4);
  assert.equal(rowAt(p, p.textEnd), undefined);
  assert.equal(rowAt(p, TEXT_BASE + 2), undefined);
});

test("section de données : alignement, chaînes, labels dans .word, images hexadécimales", () => {
  const p = build(`
    .data
    msg:  .asciiz "ab;c"   ; le point-virgule de la chaîne n'ouvre pas de commentaire
    n:    .word 0x11223344, msg, suite+4
    o:    .byte 1, 'A', -1
    h:    .half 0x0506
    suite: .space 2
    .text
    nop`);
  assert.deepEqual([...p.labels].filter(([, a]) => a >= DATA_BASE).map(([n, a]) => [n, a - DATA_BASE]), [["msg", 0], ["n", 8], ["o", 20], ["h", 24], ["suite", 26]]);
  assert.equal(hexImage(p, "data"), "633b6261\n00000000\n11223344\n10010000\n1001001e\n00ff4101\n00000506\n");
  assert.equal(hexImage(p, "code"), "00000000\n");
});

test("un label seul sur sa ligne suit l'alignement de la donnée qui vient après", () => {
  const p = build(`
    .data
    .byte 1
    tab:
    fin:
          .word 7
    marque:
          .align 3
          .half 2
    vide: .ascii ""
          .word 3
    .text
    nop`);
  const at = (n: string) => p.labels.get(n)! - DATA_BASE;
  assert.deepEqual([at("tab"), at("fin"), at("marque"), at("vide")], [4, 4, 8, 10]);
});

test("les erreurs désignent la ligne fautive", () => {
  const fails = (source: string, row: number, message: RegExp) =>
    assert.throws(() => build(source), (e: unknown) => e instanceof AsmError && e.row === row && message.test(e.message), source);
  fails("nop\nfoo r1", 1, /Instruction inconnue : 'foo'/);
  fails("add r1, r2", 0, /'add' attend 3 opérande\(s\), 2 trouvé\(s\)/);
  fails("nop\naddi r1, r2, 70000", 1, /Immédiat hors limites/);
  fails("add r1, r2, r32", 0, /Registre inconnu : 'r32'/);
  fails("nop\nbeq r0, r0, ailleurs", 1, /Label inconnu : 'ailleurs'/);
  fails("a: nop\na: nop", 1, /Label déjà défini/);
  fails(".data\nadd r1, r1, r1", 1, /ajoute '.text' avant/);
  fails(".word 1", 0, /autorisée seulement dans .data/);
  fails(".data\n.byte 300\n.text\nnop", 1, /.byte hors limites/);
  fails(".data\n.word 1, nulle\n.text\nnop", 1, /Label inconnu/);
  fails(".data\n.space 100000000", 1, /.space trop grand/);
  fails("lw r1, 40000(r2)", 0, /Immédiat hors limites/);
  fails("constructor", 0, /Instruction inconnue/);
  fails(".data\nx: .word 1", 1, /Aucune instruction/);
});

test("le désassembleur redonne le même mot", () => {
  const source = "add r1, r2, r3\nsra r4, r5, 31\nsrav r4, r5, r6\njalr r2, r3\nandi r1, r2, 0xffff\nsltiu r1, r2, -1\nlbu r3, -32768(r4)\nbltz r1, 0x00400000\nmul r1, r2, r3\nbreak";
  const words = build(source).words;
  assert.deepEqual(build(words.map((w, i) => decode(w, TEXT_BASE + 4 * i).text).join("\n")).words, words);
});
