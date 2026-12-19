import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutRichText, validateRichText, type RtDoc, type RtMark } from "../src/core/text/index.ts";
import { FONTS } from "./fonts.ts";

const doc = (text: string, marks: RtMark[]): RtDoc => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }, { type: "text", text: "abc", marks }] }] });
const lay = (marks: RtMark[]) => layoutRichText(doc("x ", marks), 100, FONTS);

test("les nouvelles marques sont valides", () => {
  for (const type of ["underline", "strike", "highlight", "sup", "sub"] as const) assert.deepEqual(validateRichText(doc("x", [{ type }])), []);
  assert.ok(validateRichText(doc("x", [{ type: "nope" as "sup" }])).length > 0);
});

test("souligné et barré : une barre de la largeur du texte", () => {
  const base = lay([]);
  for (const type of ["underline", "strike"] as const) {
    const l = lay([{ type }]);
    assert.equal(l.rects.length, base.rects.length + 1);
    const r = l.rects.at(-1)!, f = l.fragments[0]!;
    assert.ok(r.w > 0 && r.h > 0);
    assert.ok(type === "underline" ? r.y > f.y : r.y < f.y, type);
  }
});

test("surlignage : un fond sous le texte, avant tout autre rectangle", () => {
  const l = lay([{ type: "highlight" }]);
  assert.equal(l.rects[0]!.fill, "#FEF08A");
});

test("exposant et indice : plus petits et décalés, sans changer la hauteur du bloc", () => {
  const base = lay([]), sup = lay([{ type: "sup" }]), sub = lay([{ type: "sub" }]);
  assert.equal(sup.height, base.height);
  assert.equal(sub.height, base.height);
  const f = (l: typeof base) => l.fragments.find(x => x.text === "abc")!;
  assert.ok(f(sup).size < base.fragments[0]!.size && f(sup).y < base.fragments[0]!.y);
  assert.ok(f(sub).size < base.fragments[0]!.size && f(sub).y > base.fragments[0]!.y);
});
