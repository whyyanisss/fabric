import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, validateDocument } from "../src/core/model/index.ts";
import { followDocFonts, ownFontTexts } from "../src/core/model/docFont.ts";
import { layoutTextObject } from "../src/core/scene/scene.ts";
import { FONTS } from "./fonts.ts";

test("polices : les textes qui ont la leur reprennent celles du document", () => {
  const d = createDocument("P", "2026-12-23T10:00:00.000Z"), p = d.pages[0]!;
  d.meta.fonts = { sans: "Georgia", extra: ["Arial", "Courier New"] };
  const add = (id: string, style: Record<string, unknown>) => {
    d.objects[id] = { id, page: p.id, type: "text", x: 20, y: 20, w: 80, h: 5, rot: 0, locked: false, hidden: false, group: null, props: { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "int i;" }] }] } }, style };
    p.order.push(id);
  };
  add("a", { font: "x1", textSize: 10 });
  add("b", { font: "x2", textColor: "#111111" });
  add("c", {});
  assert.equal(ownFontTexts(d).length, 2);
  followDocFonts(d, f => f === "Courier New");
  assert.equal(ownFontTexts(d).length, 0);
  assert.deepEqual(d.meta.fonts, { sans: "Georgia" });
  assert.deepEqual(d.objects.a!.style, { textSize: 10 });
  assert.deepEqual(["a", "b", "c"].map(id => layoutTextObject(d.objects[id]!, FONTS).fragments[0]!.font), ["sans-regular", "mono-regular", "sans-regular"]);
  assert.equal(layoutTextObject(d.objects.b!, FONTS).fragments[0]!.color, "#111111");
  assert.deepEqual(validateDocument(d), []);
});
