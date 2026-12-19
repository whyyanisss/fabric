import { test } from "node:test";
import assert from "node:assert/strict";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { createDocument, parseDocument, serializeDocument } from "../src/core/model/index.ts";
import { repairDocument } from "../src/core/model/repair.ts";
import { FONTS } from "./fonts.ts";

function docWithBlocks() {
  const d = createDocument("t", "2026-12-19T10:00:00.000Z");
  const page = d.pages[0]!;
  const a = createBlock("add", page.id, 10, 10, FONTS), b = createBlock("reg", page.id, 60, 10, FONTS);
  for (const o of [a, b]) { d.objects[o.id] = o; page.order.push(o.id); }
  return { d, a, b };
}

test("réparer : catégorie et forme retirées remplacées, blocs conservés", () => {
  const { d, a, b } = docWithBlocks();
  a.props.category = "regulation";
  b.props.form = "triangle";
  b.props.gate = "inconnue";
  const r = repairDocument(serializeDocument(d))!;
  assert.equal(parseDocument(serializeDocument(r.doc)).status, "ok");
  assert.deepEqual(Object.keys(r.doc.objects).sort(), [a.id, b.id].sort());
  assert.equal(r.doc.objects[a.id]!.props.category, "arithmetic");
  assert.equal(r.notes.length, 3);
});

test("réparer : un objet illisible est retiré avec sa place dans la page ; rien à proposer sinon", () => {
  const { d, a, b } = docWithBlocks();
  (a.props as Record<string, unknown>).ports = "cassé";
  const r = repairDocument(serializeDocument(d))!;
  assert.deepEqual(Object.keys(r.doc.objects), [b.id]);
  assert.deepEqual(r.doc.pages[0]!.order, [b.id]);
  assert.equal(parseDocument(serializeDocument(r.doc)).status, "ok");
  assert.equal(repairDocument("{ pas du json"), null);
  assert.equal(repairDocument(serializeDocument(docWithBlocks().d)), null, "document valide : rien à réparer");
});

test("réparer : l'ancien symbole Gain devient le bloc triangle", () => {
  const { d, a } = docWithBlocks();
  a.props.symbol = "gain";
  const r = repairDocument(serializeDocument(d))!;
  assert.equal(r.doc.objects[a.id]!.props.gate, "buf");
  assert.equal(r.doc.objects[a.id]!.props.symbol, undefined);
  assert.equal(parseDocument(serializeDocument(r.doc)).status, "ok");
});
