import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, validateDocument } from "../src/core/model/index.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockProps, blockScene } from "../src/core/blocks/blocks.ts";
import { addOutput, bitByBit, bytes, equalParts, fillRest, overlaps, setInputWidth, setOutRange, sliceExpr, sliceParts, unusedRuns } from "../src/core/blocks/slice.ts";
import { FONTS } from "./fonts.ts";

const ranges = (p: ReturnType<typeof blockProps>) => sliceParts(p).outs.map(o => `${o.name}[${o.bits![0]}:${o.bits![1]}]${o.width}`).join(" ");

test("extraction de bits : modèle du catalogue, découpages tout faits, bits inutilisés", () => {
  const d = createDocument("S", "2026-11-30T10:00:00.000Z");
  const o = createBlock("slice", d.pages[0]!.id, 20, 20, FONTS, { doc: d });
  d.objects[o.id] = o; d.pages[0]!.order.push(o.id);
  let p = blockProps(o);
  assert.equal(ranges(p), "hi[7:4]4 lo[3:0]4");
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);
  p = setInputWidth(p, 32);
  assert.equal(ranges(equalParts(p, 4)), "s3[31:24]8 s2[23:16]8 s1[15:8]8 s0[7:0]8");
  assert.equal(ranges(equalParts(p, 3)), "s2[31:20]12 s1[19:10]10 s0[9:0]10");
  assert.equal(sliceParts(bytes(setInputWidth(p, 12))).outs.map(x => x.bits!.join(":")).join(" "), "11:8 7:0");
  assert.equal(sliceParts(bitByBit(setInputWidth(p, 4))).outs.length, 4);
  // Venturi : entrée de 8, lo [2:0], s1 [7:6] → bits [5:3] inutilisés ; compléter ajoute r0 [5:3].
  let q = setInputWidth(blockProps(o), 8);
  q = setOutRange(q, sliceParts(q).outs[0]!.id, 7, 6);
  q = setOutRange(q, sliceParts(q).outs[1]!.id, 2, 0);
  assert.deepEqual(unusedRuns(q), [[5, 3]]);
  q = fillRest(q);
  assert.deepEqual(unusedRuns(q), []);
  assert.match(ranges(q), /r0\[5:3\]3/);
  // + sortie : première plage libre, sinon le bit 0 ; recouvrements signalés.
  assert.match(overlaps(addOutput(q))[0]!, /recouvrent/);
  // Entrée réduite : sorties ramenées ou retirées.
  assert.equal(ranges(setInputWidth(q, 4)), "r0[3:3]1 lo[2:0]3");
  assert.equal(sliceExpr(q, sliceParts(q).outs[0]!), "a[7:6]");
});

test("extraction de bits : marqueurs colorés et plages écrites à côté des sorties", () => {
  const d = createDocument("S", "2026-11-30T10:00:00.000Z");
  const o = createBlock("slice", d.pages[0]!.id, 20, 20, FONTS, { doc: d });
  const texts = blockScene(o, FONTS).fragments.map(f => f.text);
  assert.ok(texts.includes("[7:4]") && texts.includes("[3:0]"), texts.join(","));
});
