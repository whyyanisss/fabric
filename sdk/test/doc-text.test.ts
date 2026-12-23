import { test } from "node:test";
import assert from "node:assert/strict";
import { findIn, textsOf } from "../doc-text.ts";

const doc = JSON.stringify({
  pages: [{ id: "p1", name: "Page 1" }],
  objects: {
    o1: { type: "text", props: { content: { type: "doc", content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Pipeline" }] },
      { type: "paragraph", content: [{ type: "text", text: "Un " }, { type: "text", text: "aléa", marks: [{ type: "strong" }] }, { type: "text", text: " de données" }] },
      { type: "callout", attrs: { kind: "key" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Bypass" }, { type: "math", attrs: { tex: "x^2" } }] }] }
    ] } } },
    o2: { type: "block", props: { title: "Registre PC" } }
  },
  assets: { a1: { title: "ne pas lire" } }
});

test("textsOf : paragraphes recollés, blocs imbriqués, titres de blocs ; les ressources sont ignorées", () => {
  assert.deepEqual(textsOf(doc), ["Pipeline", "Un aléa de données", "Bypass$x^2$", "Registre PC"]);
  assert.deepEqual(textsOf("pas du json"), []);
});

test("findIn : tous les mots, sans accents ni casse", () => {
  assert.deepEqual(findIn(doc, "ALEA donnees"), ["Un aléa de données"]);
  assert.deepEqual(findIn(doc, "registre"), ["Registre PC"]);
  assert.deepEqual(findIn(doc, "introuvable"), []);
  assert.deepEqual(findIn(doc, "  "), []);
});
