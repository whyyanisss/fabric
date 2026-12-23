import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, groupObjects, validateDocument, type SpecDocument } from "../src/core/model/index.ts";
import { breakBelow, shiftBelow, spaceLine } from "../src/core/model/space.ts";

/** Page A4 et des rectangles donnés par [y, h]. */
function setup(...boxes: [number, number][]): { d: SpecDocument; page: string; y: (i: number) => number } {
  const d = createDocument("E", "2026-12-23T10:00:00.000Z"), p = d.pages[0]!;
  boxes.forEach(([y, h], i) => {
    d.objects[`s${i}`] = { id: `s${i}`, page: p.id, type: "shape", x: 30, y, w: 40, h, rot: 0, locked: false, hidden: false, group: null, props: { shape: "rect" }, style: {} };
    p.order.push(`s${i}`);
  });
  return { d, page: p.id, y: i => d.objects[`s${i}`]!.y };
}
const wire = (d: SpecDocument, id: string, from: unknown, to: unknown, waypoints?: [number, number][]) => {
  const p = d.pages[0]!;
  d.objects[id] = { id, page: p.id, type: "connector", x: 0, y: 0, w: 1, h: 1, rot: 0, locked: false, hidden: false, group: null, props: { from, to, route: "straight", points: [[0, 0], [1, 1]], heads: { start: "none", end: "none" }, ...(waypoints ? { waypoints } : {}) }, style: {} };
  p.order.push(id);
};

test("espace : ce qui commence sous la ligne descend, le reste ne bouge pas", () => {
  const { d, page, y } = setup([20, 10], [40, 40], [60, 10], [100, 10]);
  d.objects.s3!.locked = true;
  assert.equal(shiftBelow(d, page, 50, 5), 5);
  assert.deepEqual([0, 1, 2, 3].map(y), [20, 40, 65, 100], "au-dessus, à cheval et verrouillé : en place");
  assert.equal(shiftBelow(d, page, 280, 5), null, "rien plus bas");
});

test("espace : refermer s'arrête à la ligne", () => {
  const { d, page, y } = setup([20, 10], [58, 10]);
  assert.equal(shiftBelow(d, page, 50, -5), -5);
  assert.equal(shiftBelow(d, page, 50, -5), -3);
  assert.equal(shiftBelow(d, page, 50, -5), 0);
  assert.equal(y(1), 50);
});

test("espace : un groupe à cheval reste entier", () => {
  const { d, page, y } = setup([20, 10], [60, 10], [80, 10]);
  groupObjects(d, ["s0", "s1"]);
  shiftBelow(d, page, 50, 5);
  assert.deepEqual([0, 1, 2].map(y), [20, 60, 85]);
});

test("espace : bouts libres et coudes d'un fil suivent, chacun de son côté de la ligne", () => {
  const { d, page } = setup([20, 10]);
  wire(d, "w", { x: 10, y: 30 }, { x: 10, y: 90 }, [[20, 40], [20, 70]]);
  shiftBelow(d, page, 50, 5);
  const p = d.objects.w!.props as { from: unknown; to: unknown; waypoints: unknown };
  assert.deepEqual([p.from, p.to, p.waypoints], [{ x: 10, y: 30 }, { x: 10, y: 95 }, [[20, 40], [20, 75]]]);
});

test("espace : viser la moitié haute d'un objet l'emmène", () => {
  const { d, page } = setup([40, 20]);
  assert.equal(spaceLine(d, page, 50, 45), 40);
  assert.equal(spaceLine(d, page, 50, 55), 55);
  assert.equal(spaceLine(d, page, 150, 45), 45, "à côté de l'objet : la ligne du curseur");
});

test("espace : arrêt au bas de la page, puis la suite passe sur une nouvelle page", () => {
  const { d, page, y } = setup([20, 10], [100, 10], [250, 10]);
  const p = d.pages[0]!, end = p.size.h - p.margins[2];
  assert.equal(shiftBelow(d, page, 50, 500), end - 260);
  assert.equal(shiftBelow(d, page, 50, 5), 0);
  const next = breakBelow(d, page, 50)!;
  assert.equal(d.pages[1], next);
  assert.deepEqual([p.order, next.order], [["s0"], ["s1", "s2"]]);
  assert.equal(y(1), next.margins[0]);
  assert.equal(y(2) - y(1), 150);
  assert.deepEqual(validateDocument(d), []);
});

test("espace : au bas de la page à un arrondi près, rien ne sort", () => {
  const { d, page, y } = setup([20, 10], [271.63, 10.3723]);
  assert.equal(shiftBelow(d, page, 50, 5), 0);
  d.objects.s1!.y = 286.63;
  assert.equal(shiftBelow(d, page, 50, 5), null, "dans la marge : un pied de page, qui reste");
  assert.equal(y(1), 286.63);
});

test("espace : un texte de cours garde un début sur sa page", () => {
  const { d, page, y } = setup([20, 10], [60, 200]);
  Object.assign(d.objects.s1!, { type: "text", props: { flow: true, content: { type: "doc", content: [{ type: "paragraph" }] } } });
  shiftBelow(d, page, 50, 500);
  assert.equal(y(1), 272);
});

test("espace : pas de nouvelle page si un fil relie les deux parties", () => {
  const { d, page } = setup([20, 10], [100, 10]);
  wire(d, "w", { x: 10, y: 30 }, { x: 10, y: 90 });
  assert.equal(breakBelow(d, page, 50), null);
  assert.equal(d.pages.length, 1);
});
