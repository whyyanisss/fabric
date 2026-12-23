import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTR_DOC } from "../src/core/doc.ts";
import { assemble } from "../src/core/assembler.ts";
import { emptyLine, parseLine, parseSource, segments, writeSource } from "../src/core/source.ts";

const line = (label: string, op: string, params: string, comment = "") => ({ label, op, params, comment });

test("une ligne se découpe en label, opcode, paramètres et commentaire", () => {
  assert.deepEqual(parseLine("main:  addiu r8, r0, 1 ; initialise"), line("main", "addiu", "r8, r0, 1", "initialise"));
  assert.deepEqual(parseLine("   syscall"), line("", "syscall", ""));
  assert.deepEqual(parseLine("; seul"), line("", "", "", "seul"));
  assert.deepEqual(parseLine("fin:"), line("fin", "", ""));
  assert.deepEqual(parseLine(""), emptyLine());
});

test("un « ; » entre guillemets reste dans les paramètres", () => {
  assert.deepEqual(parseLine('msg: .asciiz "a; b \\" ; c" ; vrai'), line("msg", ".asciiz", '"a; b \\" ; c"', "vrai"));
  assert.deepEqual(parseLine("li r4, ';' ; point-virgule"), line("", "li", "r4, ';'", "point-virgule"));
  assert.deepEqual(parseLine("nop l'oubli ; c"), line("", "nop", "l'oubli", "c"), "une apostrophe isolée ne cache pas le commentaire");
});

test("écriture alignée ou simple, relue à l'identique", () => {
  const lines = [line("main", "li", "r8, 1", "un"), line("", "", "", "titre"), emptyLine(), line("boucle", "nop", ""), line("", "syscall", "")];
  assert.equal(writeSource(lines, true), "main:    li      r8, 1 ; un\n; titre\n\nboucle:  nop\n         syscall\n");
  assert.equal(writeSource(lines, false), "main: li r8, 1 ; un\n; titre\n\nboucle: nop\nsyscall\n");
  for (const aligned of [true, false]) assert.deepEqual(parseSource(writeSource(lines, aligned)), lines);
});

test("tableau vide et fichier vide", () => {
  assert.equal(writeSource([emptyLine()], true), "");
  assert.deepEqual(parseSource(""), [emptyLine()]);
  assert.deepEqual(parseSource("﻿nop\r\n\r\n\r\n"), [line("", "nop", "")]);
});

test("chaque instruction documentée est connue de l'assembleur", () => {
  const sample: Record<string, string> = { ".data": "", ".text": "", ".word": "1", ".half": "1", ".byte": "1", ".ascii": '"a"', ".asciiz": '"a"', ".space": "1", ".align": "2", ".globl": "main" };
  for (const d of INSTR_DOC) {
    if (!d.mnemonic) continue;
    if (d.mnemonic.startsWith(".")) {
      assemble([{ label: "", op: ".data", params: "" }, { label: "", op: d.mnemonic, params: sample[d.mnemonic]! }, { label: "", op: ".text", params: "" }, { label: "", op: "nop", params: "" }]);
      continue;
    }
    // La syntaxe documentée, avec des opérandes réels à la place des noms.
    const params = d.syntax.slice(d.mnemonic.length).trim()
      .replace(/off\(rs\)/, "0(r8)").replace(/\b(rd|rs|rt)\b/g, "r8").replace(/\b(imm|sa)\b/g, "1").replace(/\blabel\b/g, "main");
    assert.doesNotThrow(() => assemble([{ label: "main", op: d.mnemonic, params }]), `${d.syntax} → ${params}`);
  }
});

test("aperçu : une ligne se colore sans changer un espace", () => {
  const kinds = (s: string) => segments(s).map(p => [p.kind, p.text]);
  assert.deepEqual(kinds("_For:  Lw    r9, -4 (r5) ; src"), [["label", "_For:"], ["op", "  Lw"], ["params", "    r9, -4 (r5) "], ["comment", "; src"]]);
  assert.deepEqual(kinds("         Nop"), [["op", "         Nop"]]);
  assert.deepEqual(kinds("; seul"), [["comment", "; seul"]]);
  for (const s of ["", "  ", 'm: .asciiz "a:b ; c" ; d', "\tJ _Endif"]) assert.equal(segments(s).map(p => p.text).join(""), s);
});
