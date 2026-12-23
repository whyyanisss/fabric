import { test } from "node:test";
import assert from "node:assert/strict";
import { expandTabs, newlineEdit, tabEdit, type TextEdit } from "../src/core/code/indent.ts";
import { tokens } from "../src/core/code/code.ts";
import { formatAsm, formatCpp, formatter } from "../src/core/code/format.ts";

const apply = (v: string, e: TextEdit) => v.slice(0, e.from) + e.text + v.slice(e.to);
const tab = (v: string, at = v.length, back = false) => apply(v, tabEdit(v, at, at, 8, back));

test("Tab aligne en colonnes quelle que soit la longueur de ce qui précède", () => {
  assert.equal(tab(""), " ".repeat(8));
  assert.equal(tab("loop:"), "loop:   ");
  assert.equal(tab("        lw"), "        lw      ");
  assert.equal(tab("a\nloop:"), "a\nloop:   ");
});

test("Maj+Tab revient au taquet précédent sans toucher au texte", () => {
  assert.equal(tab("        lw      ", 16, true), "        lw");
  assert.equal(tab("lw", 2, true), "lw");
});

test("plusieurs lignes choisies avancent puis reculent ensemble", () => {
  const v = "lw\naddu", e = tabEdit(v, 0, v.length, 8, false), out = apply(v, e);
  assert.equal(out, "        lw\n        addu");
  assert.equal(apply(out, tabEdit(out, 0, out.length, 8, true)), v);
});

test("une seule ligne choisie, en entier ou en partie : décalée, jamais effacée", () => {
  const v = "lw r8\naddu r9\nnop";
  for (const [a, b] of [[6, 13], [6, 14], [8, 10]] as const) {
    const e = tabEdit(v, a, b, 8, false), out = apply(v, e);
    assert.equal(out, "lw r8\n        addu r9\nnop");
    assert.equal(out.slice(e.start, e.end), "        addu r9", "la ligne reste choisie");
    assert.equal(apply(out, tabEdit(out, e.start, e.end, 8, true)), v);
  }
});

test("tabulations collées : développées jusqu'au taquet ; Entrée garde le retrait", () => {
  assert.equal(expandTabs("loop:\tlw\t$8, 0($4)", 8), "loop:   lw      $8, 0($4)");
  assert.equal(apply("    nop", newlineEdit("    nop", 7, 7)), "    nop\n    ");
});

test("assembleur : rX, $X et les noms ($t0) sont des registres, # ouvre un commentaire", () => {
  const found = tokens("lw r8, 0($4)\nadd $t0, R31, $sp # r1", "nasm");
  assert.deepEqual(found.filter(t => t.type === "register").map(t => t.text), ["r8", "$4", "$t0", "R31", "$sp"]);
  assert.equal(found.at(-1)!.type, "comment");
});

test("formatage : colonnes, commentaires alignés, chaînes intactes, stable", () => {
  const out = formatAsm('# boucle\nloop:lw r8,0(r4) # charge\n   addiu   r4 ,r4,4\nbne r8, r0, loop   ; suite\n\nmsg: .asciiz "a ,b # c"\nfin:\n\tnop');
  assert.equal(out, [
    '# boucle',
    'loop:   lw      r8, 0(r4)       # charge',
    '        addiu   r4, r4, 4',
    '        bne     r8, r0, loop    ; suite',
    '',
    'msg:    .asciiz "a ,b # c"',
    'fin:',
    '        nop'
  ].join("\n"));
  assert.equal(formatAsm(out), out);
});

test("formatage : une longue étiquette décale toute la colonne", () => {
  assert.equal(formatAsm("boucle_externe: nop\nnop"), "boucle_externe: nop\n                nop");
});

test("C++ : déclarations en colonnes comme l'extension Aligne, stable à la relance", () => {
  const out = formatCpp("struct S {\n\tint a;\n  uint32_t   bcd = 0;\n};");
  assert.equal(out, "struct S {\n    int       a;\n    uint32_t  bcd = 0;\n};");
  assert.equal(formatCpp(out), out);
  assert.equal(formatter("cpp"), formatCpp);
  assert.equal(formatter("verilog"), undefined);
});

test("C++ : réindentation d'après les accolades, corps sans accolade et switch compris", () => {
  const src = "void f() {\nif (a)\nb();\nswitch (m) {\ncase 1:\nx = y +\nz;\n}\n}";
  const want = "void f() {\n    if (a)\n        b();\n    switch (m) {\n        case 1:\n            x = y +\n                z;\n    }\n}";
  assert.equal(formatCpp(src), want);
  assert.equal(formatCpp(want), want);
});
