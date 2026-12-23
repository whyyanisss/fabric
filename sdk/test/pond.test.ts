import assert from "node:assert/strict";
import { test } from "node:test";
import { COATS, dye, girth } from "../pond.ts";

test("le corps d'une carpe est continu, plus large à l'avant qu'à l'attache de la queue", () => {
  for (let u = .01; u < 1; u += .01) assert.ok(Math.abs(girth(u) - girth(u - .01)) < .1, `rupture à ${u.toFixed(2)}`);
  assert.ok(girth(.3) > .99 && girth(1) < .3 && girth(0) > 0);
  assert.equal(girth(1.2), 0);
});

test("chaque robe garde son fond et montre ses taches", () => {
  for (const coat of COATS) {
    const seen = new Set<string>();
    for (let u = 0; u <= 1; u += .02) for (let q = -1; q <= 1; q += .1) seen.add(dye(coat, u, q));
    assert.deepEqual([...seen].sort(), [...new Set([coat.base, ...coat.spots.map(s => s[4])])].sort());
  }
});
