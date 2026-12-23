import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockProps } from "../src/core/blocks/blocks.ts";
import { createTable } from "../src/core/tables/tables.ts";
import { plainDoc, plainText, type RtDoc } from "../src/core/text/richtext.ts";
import { findInDocument, findRanges, replaceInDocument } from "../src/core/docs/findText.ts";
import { evenCols, gridTable, gridText, parseGrid, pasteGrid, sortRows } from "../src/core/tables/grid.ts";
import { moveNextTo, objectName, parsePages, similarTo } from "../src/core/docs/objects.ts";
import { FONTS } from "./fonts.ts";

function setup() {
  const d: SpecDocument = createDocument("Recherche", "2026-12-23T10:00:00.000Z"), page = d.pages[0]!.id;
  const put = (o: SpecObject) => { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
  const text = (content: RtDoc, y = 20) => put({ id: newId("o"), page, type: "text", x: 20, y, w: 100, h: 10, rot: 0, locked: false, hidden: false, group: null, props: { content }, style: {} });
  return { d, page, put, text };
}

test("recherche : casse, accents et mots entiers", () => {
  assert.deepEqual(findRanges("Mémoire mémoire", "memoire"), [{ from: 0, to: 7 }, { from: 8, to: 15 }]);
  assert.deepEqual(findRanges("Mémoire mémoire", "mémoire", { matchCase: true }), [{ from: 8, to: 15 }]);
  assert.deepEqual(findRanges("clk clk_en clk", "clk", { word: true }), [{ from: 0, to: 3 }, { from: 11, to: 14 }]);
  assert.deepEqual(findRanges("aaaa", "aa"), [{ from: 0, to: 2 }, { from: 2, to: 4 }]);
  assert.deepEqual(findRanges("abc", ""), []);
});

test("recherche dans un document : blocs, ports, tableaux et textes ; remplacement identique à ce qui est trouvé", () => {
  const { d, page, put, text } = setup();
  const b = put(createBlock("fifo", page, 20, 60, FONTS));
  b.props = { ...b.props, title: "fifo_rx" };
  put(createTable(page, 20, 150, { cols: [40, 40], headerRows: 0, borders: "all", cells: [[{ text: plainDoc("fifo_rx plein") }, { text: plainDoc("") }]] }, FONTS));
  text(plainDoc("Le module fifo_rx."));
  const hits = findInDocument(d, "fifo_rx");
  assert.deepEqual(hits.map(h => h.where), ["", "", "case"]);
  assert.equal(findInDocument(d, "wr_clk")[0]!.where, "port");
  const r = replaceInDocument(d, "fifo_rx", "fifo_tx");
  assert.deepEqual([r.count, r.ids.length], [3, 3]);
  assert.equal(blockProps(b).title, "fifo_tx");
  assert.equal(findInDocument(d, "fifo_rx").length, 0);
  assert.deepEqual(validateDocument(d), []);
});

test("remplacement : à cheval sur du gras, vidage, occurrence seule, objet verrouillé", () => {
  const { d, text } = setup();
  const o = text({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "sur ce " }, { type: "text", text: "signal", marks: [{ type: "strong" }] }, { type: "text", text: " de sortie" }] }] });
  replaceInDocument(d, "ce signal de", "la voie de");
  assert.equal(plainText(o.props.content as RtDoc), "sur la voie de sortie");
  assert.deepEqual(validateDocument(d), []);
  replaceInDocument(d, "sur la voie de sortie", "");
  assert.equal(plainText(o.props.content as RtDoc), "");
  assert.deepEqual(validateDocument(d), []);
  const p = text(plainDoc("a a a"), 40), q = text(plainDoc("a"), 60);
  q.locked = true;
  assert.equal(replaceInDocument(d, "a", "b", {}, { obj: p.id, n: 1 }).count, 1);
  assert.equal(plainText(p.props.content as RtDoc), "a b a");
  assert.equal(replaceInDocument(d, "a", "b").count, 2);
  assert.equal(plainText(q.props.content as RtDoc), "a");
  assert.equal(findInDocument(d, "a")[0]!.replaceable, false);
});

test("tableur : collage, copie, et texte ordinaire laissé tranquille", () => {
  assert.deepEqual(parseGrid("a\tb\r\n1\t2\r\n"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseGrid('a\t"x\ny"'), [["a", "x\ny"]]);
  assert.deepEqual(parseGrid("| a | b |\n|---|---|\n| 1 | 2 |"), [["a", "b"], ["1", "2"]]);
  for (const t of ["bonjour", "deux\nlignes", "\tif (x)\n\t\ty();", "a, b et c"]) assert.equal(parseGrid(t), null, t);
  assert.deepEqual(parseGrid("a;b\n1;2", true), [["a", "b"], ["1", "2"]]);
  const p = gridTable([["Nom", "Valeur"], ["x", "1"]], 170);
  assert.equal(p.headerRows, 1);
  const big = pasteGrid(p, 1, 1, [["7", "8"], ["9", "10"]]);
  assert.deepEqual([big.cells.length, big.cols.length], [3, 3]);
  assert.equal(gridText(big, 1, 1, 2, 2), "7\t8\n9\t10");
});

test("tri des lignes : nombres, hexadécimal, texte ; en-tête et cases vides", () => {
  const t = (rows: string[]) => gridTable([["Col", "n"], ...rows.map((r, i) => [r, String(i)])], 170);
  const col = (p: ReturnType<typeof t>) => p.cells.map(r => plainText(r[0]!.text));
  assert.deepEqual(col(sortRows(t(["10", "9", "", "1,5"]), 0, 1)!), ["Col", "1,5", "9", "10", ""]);
  assert.deepEqual(col(sortRows(t(["10", "9", "", "1,5"]), 0, -1)!), ["Col", "10", "9", "1,5", ""]);
  assert.deepEqual(col(sortRows(t(["0x20", "0x1F"]), 0, 1)!), ["Col", "0x1F", "0x20"]);
  assert.deepEqual(col(sortRows(t(["r10", "r2", "Été"]), 0, 1)!), ["Col", "Été", "r2", "r10"]);
  assert.equal(sortRows({ ...t(["a", "b"]), merges: [{ r: 1, c: 0, rs: 2, cs: 1 }] }, 0, 1), null);
  assert.equal(new Set(evenCols(t(["a long, très long texte"])).cols).size, 1);
});

test("plage de pages : « 1-3, 5 », bornes ouvertes, erreurs", () => {
  assert.deepEqual(parsePages("", 3), [1, 2, 3]);
  assert.deepEqual(parsePages("1-3, 5", 6), [1, 2, 3, 5]);
  assert.deepEqual(parsePages("5-, 1", 6), [1, 5, 6]);
  assert.deepEqual(parsePages("1 - 2 ; 2", 6), [1, 2]);
  for (const bad of ["x", "3-1", "9", "-", "0"]) assert.equal(parsePages(bad, 6), null, bad);
});

test("objets : noms, même genre, ordre", () => {
  const { d, page, put, text } = setup();
  const t = text(plainDoc("Bonjour")), a = put(createBlock("add", page, 20, 60, FONTS)), b = put(createBlock("add", page, 60, 60, FONTS)), r = put(createBlock("reg", page, 100, 60, FONTS));
  assert.equal(objectName(t), "Texte « Bonjour »");
  assert.deepEqual(similarTo(d, a.id), [a.id, b.id]);
  moveNextTo(d, t.id, b.id, true);
  assert.deepEqual(d.pages[0]!.order, [a.id, b.id, t.id, r.id]);
  moveNextTo(d, r.id, a.id, false);
  assert.deepEqual(d.pages[0]!.order, [r.id, a.id, b.id, t.id]);
});
