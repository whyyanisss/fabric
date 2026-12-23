import assert from "node:assert/strict";
import { test } from "node:test";
import { excerpt } from "../thumbnail.ts";

const lines = Array.from({ length: 40 }, (_, i) => `ligne ${i}`);

test("aperçu : sans recherche, le début du texte", () => {
  assert.deepEqual(excerpt(lines, "", 3), lines.slice(0, 3).map(text => ({ text, hit: false })));
});

test("aperçu : commence un peu avant la première ligne trouvée", () => {
  const out = excerpt(lines, "LIGNE 25", 10);
  assert.equal(out[0]!.text, "ligne 21");
  assert.deepEqual(out.filter(l => l.hit).map(l => l.text), ["ligne 25"]);
});

test("aperçu : une ligne trouvée au début ne coupe rien, une absente non plus", () => {
  assert.equal(excerpt(lines, "ligne 3", 10)[0]!.text, "ligne 0");
  assert.equal(excerpt(lines, "introuvable", 10)[0]!.text, "ligne 0");
});
