import { test } from "node:test";
import assert from "node:assert/strict";
import { align, buildGuides, distribute, equalGap, intersects, nearestGuide, rectFrom, resizeBox, snapMove, union, type Box } from "../src/core/geometry/geometry.ts";

const page = { w: 210, h: 297, margins: [15, 15, 15, 15] as [number, number, number, number] };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test("union, rectangle normalisé, intersection", () => {
  assert.deepEqual(union([{ x: 10, y: 10, w: 5, h: 5 }, { x: 0, y: 20, w: 2, h: 2 }]), { x: 0, y: 10, w: 15, h: 12 });
  assert.equal(union([]), null);
  assert.deepEqual(rectFrom(10, 20, 4, 2), { x: 4, y: 2, w: 6, h: 18 });
  assert.ok(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 10, w: 1, h: 1 }), "bord commun = touche");
  assert.ok(!intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 0, w: 1, h: 1 }));
});

test("guides : recherche du plus proche dans la tolérance", () => {
  const g = buildGuides(page, [{ x: 50, y: 50, w: 40, h: 20 }]);
  assert.equal(nearestGuide(g.x, 51, 2)!.at, 50);
  assert.equal(nearestGuide(g.x, 70.5, 1)!.kind, "center");
  assert.equal(nearestGuide(g.x, 120, 1), null);
  assert.equal(nearestGuide(g.y, 15.4, 1)!.kind, "margin");
});

test("magnétisme : un bord se colle au bord d'un autre objet, les guides coïncidents sont montrés", () => {
  const other: Box = { x: 50, y: 50, w: 40, h: 20 };
  const g = buildGuides(page, [other]);
  const moving: Box = { x: 100, y: 120, w: 40, h: 10 };
  const r = snapMove(moving, -49.3, 0, g, { tol: 1.5 });
  assert.ok(near(r.dx, -50), `dx ${r.dx}`);
  assert.ok(r.gx.some(x => x.at === 50) && r.gx.some(x => x.at === 90), "gauche ET droite alignés (même largeur)");
});

test("magnétisme : à défaut de guide, la grille (depuis l'origine de la zone utile)", () => {
  const g = buildGuides(page, []);
  const r = snapMove({ x: 40, y: 40, w: 10, h: 10 }, 7.2, 3.1, g, { tol: 0.5, grid: { step: 5, ox: 15, oy: 15 } });
  assert.ok(near(40 + r.dx, 45) && near(40 + r.dy, 45));
  assert.deepEqual([r.gx, r.gy], [[], []]);
});

test("magnétisme désactivé (Alt) : déplacement brut", () => {
  const r = snapMove({ x: 40, y: 40, w: 10, h: 10 }, 7.2, 3.1, { x: [], y: [] }, { tol: 0 });
  assert.deepEqual([r.dx, r.dy], [7.2, 3.1]);
});

test("redimensionnement : poignées, taille minimale, proportions, depuis le centre", () => {
  const b: Box = { x: 10, y: 10, w: 40, h: 20 };
  assert.deepEqual(resizeBox(b, "se", 10, 5), { x: 10, y: 10, w: 50, h: 25 });
  assert.deepEqual(resizeBox(b, "nw", 10, 5), { x: 20, y: 15, w: 30, h: 15 });
  assert.deepEqual(resizeBox(b, "w", 100, 0, { min: 5 }), { x: 45, y: 10, w: 5, h: 20 }, "pas de retournement");
  const r = resizeBox(b, "se", 40, 0, { keepRatio: true });
  assert.ok(near(r.w / r.h, 2));
  const c = resizeBox(b, "e", 5, 0, { fromCenter: true });
  assert.deepEqual(c, { x: 5, y: 10, w: 50, h: 20 });
  const s = resizeBox(b, "e", 7.3, 0, { snapX: x => Math.round(x / 5) * 5 });
  assert.equal(s.w, 45);
});

test("alignement et répartition", () => {
  const bs: Box[] = [{ x: 10, y: 0, w: 10, h: 5 }, { x: 40, y: 20, w: 20, h: 5 }, { x: 25, y: 50, w: 4, h: 5 }];
  assert.deepEqual(align(bs, "left").map(b => b.x), [10, 10, 10]);
  assert.deepEqual(align(bs, "right").map(b => b.x + b.w), [60, 60, 60]);
  assert.deepEqual(align(bs, "vcenter").map(b => b.y + b.h / 2), [27.5, 27.5, 27.5]);
  const d = distribute(bs, "h");
  const sorted = [...d].sort((a, b) => a.x - b.x);
  const gaps = sorted.slice(1).map((b, i) => b.x - (sorted[i]!.x + sorted[i]!.w));
  assert.ok(near(gaps[0]!, gaps[1]!));
  assert.equal(sorted[0]!.x, 10);
  assert.equal(sorted[2]!.x + sorted[2]!.w, 60, "extrêmes fixes");
  assert.deepEqual(distribute(bs.slice(0, 2), "h"), bs.slice(0, 2), "moins de 3 : inchangé");
});


test("écarts égaux : entre deux voisins, à la suite, et rien hors de la rangée", () => {
  const b = (x: number, y = 0) => ({ x, y, w: 10, h: 10 });
  assert.equal(equalGap(b(31), [b(0), b(60)], "x", 2)!.at, 30);
  const e = equalGap(b(41), [b(0), b(20)], "x", 2)!;
  assert.equal(e.at, 40);
  assert.deepEqual(e.gaps.map(g => [g.from, g.to]), [[10, 20], [30, 40]]);
  assert.equal(equalGap(b(41), [b(65), b(85)], "x", 5)!.at, 45);
  assert.equal(equalGap(b(31), [b(0, 50), b(60, 50)], "x", 2), null);
  assert.equal(equalGap(b(36), [b(0), b(60)], "x", 2), null);
});
