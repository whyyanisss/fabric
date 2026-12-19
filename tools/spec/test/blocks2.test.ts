import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMarkdown, toMarkdown } from "../src/core/text/markdown.ts";
import { layoutRichText, plainText, validateRichText, type RtDoc } from "../src/core/text/index.ts";
import { schema } from "../src/webview/editor/schema.ts";
import { FONTS } from "./fonts.ts";

const MD = `#### Petit titre

Voir [le cours](https://exemple.fr/a) puis la suite.

---

- [ ] à faire
- [x] fait
- simple
`;

test("titre 4, filet, lien et cases à cocher : lus depuis le Markdown, valides, relus à l'identique", () => {
  const d = fromMarkdown(MD);
  assert.deepEqual(validateRichText(d), []);
  assert.deepEqual(d.content.map(b => b.type), ["heading", "paragraph", "rule", "bullet_list"]);
  assert.equal((d.content[0] as { attrs: { level: number } }).attrs.level, 4);
  const list = d.content[3] as { content: { attrs?: { checked?: boolean } }[] };
  assert.deepEqual(list.content.map(i => i.attrs?.checked), [false, true, undefined]);
  const once = toMarkdown(d);
  assert.equal(toMarkdown(fromMarkdown(once)), once);
  assert.ok(once.includes("[le cours](https://exemple.fr/a)") && once.includes("- [x] fait") && once.includes("\n---\n"));
});

test("la mise en page dessine le filet, les cases et le lien (couleur et soulignement)", () => {
  const l = layoutRichText(fromMarkdown(MD), 120, FONTS);
  const rules = l.rects.filter(r => r.h > 0 && r.h < 0.5 && r.w === 120);
  assert.equal(rules.length, 1, "un filet pleine largeur");
  const boxes = l.rects.filter(r => r.stroke);
  assert.equal(boxes.length, 2, "deux cases");
  assert.notEqual(boxes[0]!.fill, boxes[1]!.fill, "cochée ≠ décochée");
  assert.ok(l.fragments.some(f => f.color === "#1D4ED8" && f.text.includes("cours")), "le lien est bleu");
  assert.ok(l.rects.some(r => r.fill === "#1D4ED8" && r.h < 0.5), "et souligné");
  assert.ok(l.lines.some(x => x.head && x.text === "Petit titre"), "le titre 4 reste avec ce qui le suit");
});

test("les validations refusent un lien sans adresse, une case non booléenne, un niveau 5", () => {
  const bad = (c: unknown) => validateRichText({ type: "doc", content: [c] } as unknown as RtDoc).length;
  assert.ok(bad({ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "link" }] }] }));
  assert.ok(bad({ type: "bullet_list", content: [{ type: "list_item", attrs: { checked: "oui" }, content: [{ type: "paragraph" }] }] }));
  assert.ok(bad({ type: "heading", attrs: { level: 5 } }));
  assert.equal(bad({ type: "rule" }), 0);
  assert.equal(plainText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }, { type: "rule" }] }), "x");
});

test("le schéma de l'éditeur accepte ces blocs et les restitue", () => {
  const d = fromMarkdown(MD);
  const node = schema.nodeFromJSON(d);
  node.check();
  assert.deepEqual(validateRichText(node.toJSON() as RtDoc), []);
  const li = node.child(3).child(0);
  assert.equal(li.attrs.checked, false);
  assert.ok(node.child(1).child(1).marks.some(m => m.type.name === "link" && m.attrs.href === "https://exemple.fr/a"));
});

test("un titre replié masque sa section, jusqu'au titre de même niveau ou supérieur", () => {
  const d = fromMarkdown("# A\n\ntexte a\n\n## A1\n\ntexte a1\n\n# B\n\ntexte b");
  const texts = (x: RtDoc) => layoutRichText(x, 120, FONTS).lines.map(l => l.text);
  assert.deepEqual(texts(d), ["A", "texte a", "A1", "texte a1", "B", "texte b"]);
  const folded = structuredClone(d) as RtDoc;
  (folded.content[0] as { attrs: Record<string, unknown> }).attrs.folded = true;
  assert.deepEqual(validateRichText(folded), []);
  assert.deepEqual(texts(folded), ["A", "B", "texte b"], "A1 est dans la section de A");
  const sub = structuredClone(d) as RtDoc;
  (sub.content[2] as { attrs: Record<string, unknown> }).attrs.folded = true;
  assert.deepEqual(texts(sub), ["A", "texte a", "A1", "B", "texte b"], "replier A1 ne touche pas A");
  const h = layoutRichText(folded, 120, FONTS).height, full = layoutRichText(d, 120, FONTS).height;
  assert.ok(h < full);
});
