import assert from "node:assert/strict";
import { test } from "node:test";
import { createDocument } from "../src/core/model/document.ts";
import { outlineRows } from "../src/core/docs/outline.ts";
import type { SpecDocument } from "../src/core/model/types.ts";

const H = (level: number, text: string, folded = false) => ({ type: "heading", attrs: { level, folded: folded || null }, content: [{ type: "text", text }] });
const P = { type: "paragraph", content: [{ type: "text", text: "texte" }] };

function build(...zones: object[][]) {
  const doc = createDocument("d") as SpecDocument, hs: Parameters<typeof outlineRows>[1] = [];
  zones.forEach((content, z) => {
    const obj = `z${z}`;
    (doc.objects as Record<string, unknown>)[obj] = { id: obj, type: "text", props: { content: { type: "doc", content } } };
    content.forEach((b, block) => {
      const n = b as ReturnType<typeof H>;
      if (n.type === "heading") hs.push({ page: 1, level: n.attrs.level, text: n.content[0]!.text, x: 0, y: 0, obj, block, folded: n.attrs.folded === true });
    });
  });
  return { doc, hs };
}

test("plan : replier un titre cache ses sous-titres dans la liste, pas dans le document", () => {
  const { doc, hs } = build([H(1, "A"), H(2, "A1"), P], [H(2, "A2")], [H(1, "B")]);
  const before = JSON.stringify(doc);
  assert.deepEqual(outlineRows(doc, hs, new Set()).map(r => [r.text, r.children]), [["A", true], ["A1", false], ["A2", false], ["B", false]]);
  const rows = outlineRows(doc, hs, new Set(["z0:0"]));
  assert.deepEqual(rows.map(r => r.text), ["A", "B"]);
  assert.equal(rows[0]!.collapsed, true);
  assert.equal(rows[0]!.hides, false, "replier ne masque rien");
  assert.equal(JSON.stringify(doc), before);
});

test("plan : une section masquée grise ses sous-titres, dans sa zone de texte seulement", () => {
  const { doc, hs } = build([H(1, "A", true), P, H(2, "A1"), H(1, "B")], [H(2, "B1")]);
  assert.deepEqual(outlineRows(doc, hs, new Set()).map(r => [r.text, r.hides, r.hidden]), [["A", true, false], ["A1", false, true], ["B", false, false], ["B1", false, false]]);
  const { doc: d2, hs: h2 } = build([H(1, "A", true), P], [H(2, "A1")]);
  assert.equal(outlineRows(d2, h2, new Set())[1]!.hidden, false);
});

test("plan : seul un titre suivi d'un contenu peut masquer sa section", () => {
  const { doc, hs } = build([H(1, "A"), H(1, "B"), P], [H(2, "seul")]);
  assert.deepEqual(outlineRows(doc, hs, new Set()).map(r => r.hideable), [false, true, false]);
});
