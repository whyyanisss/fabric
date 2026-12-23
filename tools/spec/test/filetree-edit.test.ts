import { test } from "node:test";
import assert from "node:assert/strict";
import * as ops from "../src/core/filetree/edit.ts";
import { iconChoices, parseTree, type TreeNode } from "../src/core/filetree/filetree.ts";

/** 0 p · 1 a · 2 x · 3 y · 4 z · 5 b · 6 c.sv */
const T = () => parseTree("p/\n  a/\n    x\n    y\n    z\n  b/\n  c.sv");
const show = (r: ops.Edited | null) => r && [r.nodes.map(n => "-".repeat(n.depth) + n.name + (n.folder ? "/" : "")).join(" "), r.at];

test("nouvelle ligne : dans un dossier déplié, sinon après la ligne et son contenu", () => {
  assert.deepEqual(show(ops.addBelow(T(), 5)), ["p/ -a/ --x --y --z -b/ -- -c.sv", 6]);
  assert.deepEqual(show(ops.addBelow(T(), 2)), ["p/ -a/ --x -- --y --z -b/ -c.sv", 3]);
  assert.deepEqual(show(ops.addBelow(ops.toggleOpen(T(), 1).nodes, 1)), ["p/ -a/ --x --y --z - -b/ -c.sv", 5]);
});

test("sortir du dossier n'emporte pas les lignes suivantes", () => {
  assert.deepEqual(show(ops.outdent(T(), 3)), ["p/ -a/ --x --z -y -b/ -c.sv", 4]);
  assert.equal(ops.outdent(T(), 0), null);
});

test("ranger dans le dossier du dessus, jamais dans un fichier à extension", () => {
  assert.deepEqual(show(ops.indent(T(), 6)), ["p/ -a/ --x --y --z -b/ --c.sv", 6]);
  assert.deepEqual(show(ops.indent(T(), 3)), ["p/ -a/ --x/ ---y --z -b/ -c.sv", 3]);
  assert.equal(ops.indent(parseTree("main.c\nb"), 1), null);
  assert.equal(ops.indent(T(), 1), null);
});

test("monter et descendre : parmi les voisines, puis hors du dossier", () => {
  assert.deepEqual(show(ops.shift(T(), 5, -1)), ["p/ -b/ -a/ --x --y --z -c.sv", 1]);
  assert.deepEqual(show(ops.shift(T(), 1, 1)), ["p/ -b/ -a/ --x --y --z -c.sv", 2]);
  assert.deepEqual(show(ops.shift(T(), 2, -1)), ["p/ -x -a/ --y --z -b/ -c.sv", 1]);
  assert.deepEqual(show(ops.shift(T(), 4, 1)), ["p/ -a/ --x --y -z -b/ -c.sv", 4]);
  assert.equal(ops.shift(T(), 0, -1), null);
});

test("glisser : niveaux permis, contenu emporté, dossier replié rouvert", () => {
  assert.equal(ops.depthRange(T(), 1, 3), null);
  assert.deepEqual(ops.depthRange(T(), 6, 6), [0, 2]);
  assert.deepEqual(show(ops.moveTo(T(), 1, 7, 9)), ["p/ -b/ -c.sv -a/ --x --y --z", 3]);
  assert.deepEqual(show(ops.moveTo(T(), 1, 6, 2)), ["p/ -b/ --a/ ---x ---y ---z -c.sv", 2]);
  const r = ops.moveTo(ops.toggleOpen(T(), 5).nodes, 2, 6, 2)!;
  assert.equal(r.nodes.find((n: TreeNode) => n.name === "b")!.open, undefined);
});

test("« / » dans un nom crée les dossiers", () => {
  const one: TreeNode[] = [{ name: "", depth: 0, folder: false }];
  assert.deepEqual(show(ops.rename(one, 0, "rtl/")), ["rtl/ -", 1]);
  assert.deepEqual(show(ops.rename(one, 0, "a/b/c.sv")), ["a/ -b/ --c.sv", 2]);
  assert.deepEqual(show(ops.rename(one, 0, "/")), ["", 0]);
});

test("collage : ligne vide remplacée, dossier rempli, liste de chemins", () => {
  const filled = ["p/ -a/ --x --y --z -b/ --m/ ---n -c.sv", 6];
  assert.deepEqual(show(ops.paste(ops.addBelow(T(), 5)!.nodes, 6, "m/\n  n")), filled);
  assert.deepEqual(show(ops.paste(T(), 5, "m\n└── n")), filled);
  assert.deepEqual(show(ops.paste([], 0, "src/a.c\nsrc/b.c\nREADME.md")), ["src/ -a.c -b.c README.md", 0]);
});

test("fin de saisie : lignes sans nom retirées", () => {
  const n = (name: string, depth: number, folder = false): TreeNode => ({ name, depth, folder });
  assert.deepEqual(ops.tidy([n("a", 0, true), n(" ", 1, true), n("", 2), n("b ", 1)]).map(x => x.name), ["a", "b"]);
  assert.deepEqual(ops.tidy([n("", 0)]), []);
});

test("icônes proposées : jamais un dossier, même ouvert, pour un fichier", () => {
  assert.ok(iconChoices(false).length > 50 && iconChoices(false).every(id => !id.startsWith("folder")));
  assert.ok(iconChoices(true).length > 50 && iconChoices(true).every(id => id.startsWith("folder") && !id.endsWith("-open")));
});
