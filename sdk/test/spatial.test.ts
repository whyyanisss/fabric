import assert from "node:assert/strict";
import { test } from "node:test";
import { nearest, step, union, type Box } from "../spatial.ts";

const box = (left: number, top: number, w = 40, h = 20): Box => ({ left, top, right: left + w, bottom: top + h });
const all = (o: Record<string, Box>) => Object.entries(o).map(([item, b]) => ({ item, box: b }));

test("dans une barre : le bouton suivant, pas celui d'après", () => {
  const bar = all({ a: box(0, 0), b: box(50, 0), c: box(100, 0) });
  assert.equal(nearest(box(0, 0), bar, "right"), "b");
  assert.equal(nearest(box(100, 0), bar, "left"), "b");
  assert.equal(nearest(box(100, 0), bar, "right"), null);
});

test("en face d'abord, même plus loin qu'un voisin de travers", () => {
  const list = all({ biais: box(60, 60), face: box(110, 0) });
  assert.equal(nearest(box(0, 0), list, "right"), "face");
  assert.equal(nearest(box(0, 0), all({ biais: box(60, 60) }), "right", true), null);
});

test("vers le bas : même colonne, et bords qui se touchent", () => {
  const list = all({ droite: box(50, 20), dessous: box(0, 20), loin: box(0, 60) });
  assert.equal(nearest(box(0, 0), list, "down"), "dessous");
  assert.equal(nearest(box(0, 60), list, "up"), "dessous");
});

test("un élément qui recouvre l'origine n'est d'aucun côté", () => {
  for (const d of ["up", "down", "left", "right"] as const) assert.equal(nearest(box(0, 0), all({ a: box(0, 0) }), d), null);
});

test("union", () => assert.deepEqual(union([box(0, 0), box(50, 30)]), { left: 0, top: 0, right: 90, bottom: 50 }));

test("lignes et cases mêlées : haut et bas changent de rangée et bouclent, gauche et droite y restent", () => {
  // Deux lignes, puis cinq cases sur trois colonnes.
  const cells = [[0, 0], [0, 26], [3, 60], [150, 60], [300, 60], [3, 120], [150, 120]].map(([left, top]) => ({ left: left!, top: top! }));
  assert.equal(step(cells, 0, "down"), 1);
  assert.equal(step(cells, 1, "down"), 2);
  assert.equal(step(cells, 3, "down"), 6);
  assert.equal(step(cells, 4, "down"), 6);
  assert.equal(step(cells, 6, "up"), 3);
  assert.equal(step(cells, 5, "down"), 0);
  assert.equal(step(cells, 0, "up"), 5);
  assert.equal(step(cells, 2, "right"), 3);
  assert.equal(step(cells, 4, "right"), 4);
  assert.equal(step(cells, 5, "left"), 5);
});
