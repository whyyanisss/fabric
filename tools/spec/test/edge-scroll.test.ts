import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeSpeed } from "../src/core/geometry/edgeScroll.ts";

test("défilement au bord : nul au centre, lent à l'entrée de la bande, plus rapide au bord", () => {
  assert.equal(edgeSpeed(400, 100, 0, 800), 0);
  const slow = edgeSpeed(750, 100, 0, 800), fast = edgeSpeed(798, 100, 0, 800);
  assert.ok(slow > 0 && slow < 100);
  assert.ok(fast > slow);
  assert.equal(edgeSpeed(2000, 100, 0, 800), 700); // hors de la vue : plafonné
  assert.ok(edgeSpeed(5, 400, 0, 800) < 0);
});

test("défilement au bord : un objet saisi près du bord ne défile que si on va vers ce bord", () => {
  assert.equal(edgeSpeed(780, 780, 0, 800), 0);
  assert.equal(edgeSpeed(770, 790, 0, 800), 0);
  assert.ok(edgeSpeed(795, 780, 0, 800) > 0);
});
