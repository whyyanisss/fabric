import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, validateDocument } from "../src/core/model/index.ts";
import { applyDefault, captureDefault, defaultKey } from "../src/core/model/defaults.ts";
import { createTable, TABLE_TEMPLATES } from "../src/core/tables/tables.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockProps } from "../src/core/blocks/blocks.ts";
import { signalTableProps } from "../src/core/blocks/signals.ts";
import { mergeAt, pieces, splitAt, textToFields } from "../src/core/bitfield/bitfield.ts";
import { FONTS } from "./fonts.ts";

const plain = (c: { text: unknown }) => JSON.stringify(c.text).match(/"text":"([^"]*)"/)?.[1] ?? "";

test("style par défaut : seul l'aspect est retenu, jamais le contenu", () => {
  const d = createDocument("D", "2026-11-30T10:00:00.000Z"), page = d.pages[0]!.id;
  const a = createTable(page, 10, 10, structuredClone(TABLE_TEMPLATES[0]!.props), FONTS);
  a.style = { headerFill: "#123456", textSize: 9 };
  a.props = { ...a.props, zebra: true, borders: "horizontal" };
  assert.equal(defaultKey(a), "table");
  const v = captureDefault(a)!;
  assert.deepEqual(v.props, { zebra: true, borders: "horizontal", headerRows: (a.props as { headerRows: number }).headerRows });
  assert.ok(!("cells" in v.props));
  const b = applyDefault(createTable(page, 10, 60, { cols: [20, 20], cells: [[{ text: { type: "doc", content: [] } }, { text: { type: "doc", content: [] } }]], headerRows: 0, borders: "all" }, FONTS), { table: v });
  assert.equal(b.style.headerFill, "#123456");
  assert.equal((b.props as { zebra?: boolean }).zebra, true);
  assert.equal((b.props as { headerRows: number }).headerRows, 0); // une seule ligne : pas d'en-tête imposé
  assert.equal((b.props as { cols: number[] }).cols.length, 2); // contenu intact
});

test("tableau des signaux d'un bloc : entrées, puis sorties ; plage d'une extraction en description", () => {
  const d = createDocument("D", "2026-11-30T10:00:00.000Z");
  const blk = createBlock("ram", d.pages[0]!.id, 10, 10, FONTS, { doc: d });
  const t = signalTableProps(blockProps(blk));
  assert.deepEqual(t.cells[0]!.map(plain), ["Signal", "Description"]);
  assert.deepEqual(t.cells.slice(1).map(r => plain(r[0]!)), ["clk", "we", "addr", "din", "dout"]);
  const sl = createBlock("slice", d.pages[0]!.id, 10, 10, FONTS, { doc: d });
  const ts = signalTableProps(blockProps(sl));
  assert.deepEqual(ts.cells.slice(1).map(r => plain(r[1]!)), ["", "a[7:4]", "a[3:0]"]);
  const o = createTable(d.pages[0]!.id, 0, 0, ts, FONTS);
  d.objects[o.id] = o; d.pages[0]!.order.push(o.id);
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);
});

test("barre : couper une case, fusionner deux cases, pièces dans l'ordre du dessin", () => {
  const fx = (p: { fields: { name: string; msb: number; lsb: number }[] }) => p.fields.map(x => `${x.name}[${x.msb}:${x.lsb}]`).join(" ");
  let p = { fields: textToFields("data [31:0]").fields };
  p = splitAt(p, 24);
  assert.equal(fx(p), "data[31:24] data[23:0]");
  assert.equal(splitAt(p, 24), p); // déjà une frontière
  p = { ...p, fields: p.fields.map((x, i) => (i === 1 ? { ...x, name: "lo" } : x)) };
  assert.equal(fx(mergeAt(p, 24)), "data[31:0]");
  // Case et zone réservée : le champ s'étend sur la zone.
  const q = { fields: textToFields("a [7:4]\nb [1:0]").fields, size: 8, base: 0 };
  assert.deepEqual(pieces(q).map(x => `${x.field?.name ?? "-"}${x.msb}:${x.lsb}`), ["a7:4", "-3:2", "b1:0"]);
  assert.equal(fx(mergeAt(q, 4)), "a[7:2] b[1:0]");
});
