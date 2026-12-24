import assert from "node:assert/strict";
import test from "node:test";
import { codes } from "../keys.ts";

test("une lettre du nom, jamais deux fois la même, aucun code préfixe d'un autre", () => {
  assert.deepEqual(codes(["Exporter", "Document", "Écrire", "→"]), ["E", "D", "C", "A"]);
  const many = codes(Array.from({ length: 60 }, (_, i) => `Bouton ${i}`));
  assert.equal(new Set(many).size, 60);
  for (const a of many) for (const b of many) if (a !== b) assert.ok(!b.startsWith(a), `${a} / ${b}`);
});
