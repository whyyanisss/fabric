import { test } from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_TREE, iconId, normalize, parseTree, subtreeEnd, treeToText, validateFileTree, visibleNodes } from "../src/core/filetree/filetree.ts";

const names = (t: { name: string; depth: number }[]) => t.map(n => `${n.depth}:${n.name}`);

test("texte en retrait → nœuds, dossiers reconnus par « / » ou par leurs enfants", () => {
  const t = parseTree("Cache/\n  build\n  rtl\n    cache.sv\n  Makefile");
  assert.deepEqual(names(t), ["0:Cache", "1:build", "1:rtl", "2:cache.sv", "1:Makefile"]);
  assert.deepEqual(t.map(n => n.folder), [true, false, true, false, false]);
});

test("sortie de la commande tree", () => {
  const t = parseTree("Cache\n├── build\n├── rtl\n│   └── cache.sv\n└── tb");
  assert.deepEqual(names(t), ["0:Cache", "1:build", "1:rtl", "2:cache.sv", "1:tb"]);
});

test("aller-retour texte", () => {
  assert.deepEqual(parseTree(treeToText(SAMPLE_TREE)), normalize(SAMPLE_TREE).map(n => ({ name: n.name, depth: n.depth, folder: n.folder })));
});

test("profondeurs recadrées et sous-arbres", () => {
  const t = normalize([{ name: "a", depth: 5, folder: false }, { name: "b", depth: 9, folder: false }]);
  assert.deepEqual(t.map(n => n.depth), [0, 1]);
  assert.equal(subtreeEnd(SAMPLE_TREE, 0), SAMPLE_TREE.length);
});

test("un dossier replié cache ses enfants", () => {
  const t = normalize([{ name: "a", depth: 0, folder: true, open: false }, { name: "b", depth: 1, folder: false }, { name: "c", depth: 0, folder: false }]);
  assert.deepEqual(visibleNodes(t).map(v => v.node.name), ["a", "c"]);
});

test("validation", () => {
  assert.deepEqual(validateFileTree({ props: { nodes: SAMPLE_TREE } }, "o"), []);
  assert.ok(validateFileTree({ props: { nodes: [{ name: "x", depth: 0, folder: false, icon: "inconnue" }] } }, "o").length);
});

test("icônes choisies d'après le nom, comme Material Icon Theme", () => {
  assert.equal(iconId({ name: "build", folder: true }), "folder-dist");
  assert.equal(iconId({ name: "build", folder: true }, true), "folder-dist-open");
  assert.equal(iconId({ name: "scripts", folder: true }), "folder-scripts");
  assert.equal(iconId({ name: "cache", folder: true }), "folder-temp");
  assert.equal(iconId({ name: "rtl", folder: true }), "folder");
  assert.equal(iconId({ name: "cache.sv", folder: false }), "verilog");
  assert.equal(iconId({ name: "Makefile", folder: false }), "makefile");
  assert.equal(iconId({ name: "inconnu.zzz", folder: false }), "file");
  assert.equal(iconId({ name: "rtl", folder: true, icon: "folder-src" }), "folder-src");
});
