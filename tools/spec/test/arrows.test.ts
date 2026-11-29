import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { HEAD_KINDS, headPaths, headTrim } from "../src/core/shapes/shapes.ts";
import { connectorProps, connectorScene, createConnector, labelPoint, nearestT, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { reversedConnector } from "../src/webview/panels/connPanel.ts";
import { pageSvg } from "../src/export/svg.ts";
import { initPng, svgToPng } from "../src/export/png.ts";
import { outlinesFromBytes } from "../src/export/fontsNode.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const box = (d: SpecDocument, x: number, y: number, w = 20, h = 10): SpecObject => {
  const o = { id: newId("o"), page: d.pages[0]!.id, type: "shape", x, y, w, h, rot: 0, locked: false, hidden: false, group: null, props: { shape: "rect" }, style: {} } as SpecObject;
  d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o;
};
const wire = (d: SpecDocument, a: SpecObject, sa: "left" | "right" | "top" | "bottom", b: SpecObject, sb: "left" | "right" | "top" | "bottom", opts = {}) => {
  const c = createConnector(d, newId("o"), d.pages[0]!.id, { obj: a.id, anchor: { side: sa, t: 0.5 } }, { obj: b.id, anchor: { side: sb, t: 0.5 } }, opts);
  d.objects[c.id] = c; d.pages[0]!.order.push(c.id); return c;
};

test("pointes : 8 formes, tracés M/L/C/Z, recul du trait adapté (rond, losange)", () => {
  assert.equal(HEAD_KINDS.length, 8);
  for (const k of HEAD_KINDS) {
    const p = headPaths({ x: 10, y: 10 }, 1, 0, k, 2.5, 0.35, "#111827", (d, e) => ({ d, fill: null, fillOpacity: 1, stroke: "#111827", width: 0.35, dash: null, cap: "butt", opacity: 1, ...e }));
    assert.equal(p.length, k === "none" ? 0 : 1, k);
    for (const x of p) assert.match(x.d, /^[MLCZ0-9 .\-]+$/);
  }
  assert.ok(headTrim("diamond", 2.5, 0.35) > headTrim("arrow", 2.5, 0.35));
  assert.equal(headTrim("tee", 2.5, 0.35), 0);
});

test("connexion : pointes et taille, inversion, étiquette le long du fil ; document valide", () => {
  const d = createDocument("F");
  const a = box(d, 10, 10), b = box(d, 80, 40);
  const c = wire(d, a, "right", b, "left", { heads: { start: "diamondOpen", end: "circle" } });
  c.props = { ...c.props, label: "req" };
  relayoutConnectors(d);
  const small = connectorScene(c, FONTS).paths.length;
  assert.ok(small >= 3);
  const big = connectorScene({ ...c, style: { headScale: 2 } }, FONTS);
  assert.notEqual(JSON.stringify(big.paths[1]), JSON.stringify(connectorScene(c, FONTS).paths[1]), "pointe agrandie");
  const r = reversedConnector(c);
  assert.deepEqual(r.heads, { start: "circle", end: "diamondOpen" });
  assert.deepEqual((r.from as { obj: string }).obj, b.id);
  const lp = labelPoint(c)!;
  assert.ok(Math.abs(nearestT(c, lp.x, lp.y) - 0.5) < 0.02, "l'étiquette est au milieu");
  const start = connectorProps(c).points[0]!;
  assert.ok(nearestT(c, start[0] + c.x - 3, start[1] + c.y) < 0.05);
  assert.deepEqual(validateDocument(d), []);
});

test("sauts : un fil horizontal posé après un fil vertical passe au-dessus ; jamais aux extrémités ; désactivables", async () => {
  const d = createDocument("S");
  const top = box(d, 60, 10), bottom = box(d, 60, 90), left = box(d, 10, 50), right = box(d, 120, 50);
  const v = wire(d, top, "bottom", bottom, "top");
  const h = wire(d, left, "right", right, "left");
  relayoutConnectors(d);
  assert.equal(connectorProps(d.objects[h.id]!).jumps?.length, 1, "un saut");
  assert.equal(connectorProps(d.objects[v.id]!).jumps, undefined, "le fil du dessous ne saute pas");
  assert.match(connectorScene(d.objects[h.id]!, FONTS).paths[0]!.d, /C/, "demi-cercle");
  d.objects[h.id]!.props = { ...d.objects[h.id]!.props, noJumps: true };
  relayoutConnectors(d);
  assert.equal(connectorProps(d.objects[h.id]!).jumps, undefined);
  d.objects[h.id]!.props = { ...d.objects[h.id]!.props, noJumps: undefined };
  relayoutConnectors(d);
  // Rendu d'aperçu : pointes et saut
  const k = box(d, 10, 120), l = box(d, 120, 120);
  ["arrow", "open", "dot", "circle", "diamond", "diamondOpen", "tee"].forEach((hd, i) => {
    const s = box(d, 10, 140 + i * 9, 10, 5), t = box(d, 70, 140 + i * 9, 10, 5);
    wire(d, s, "right", t, "left", { heads: { start: "none", end: hd as "arrow" } });
  });
  void k; void l;
  relayoutConnectors(d);
  await initPng(readFileSync("../../node_modules/@resvg/resvg-wasm/index_bg.wasm"));
  const pg = { ...d.pages[0]!, size: { w: 150, h: 210 } };
  mkdirSync("dist", { recursive: true }); // dossier absent d’un clone neuf
  writeFileSync("dist/arrows.png", (await svgToPng(pageSvg(d, pg, FONTS, { textMode: "paths", outline: outlinesFromBytes(FONT_BYTES), background: "#FFFFFF" }), 200)).png);
});

test("flèches libres : courbe à poignées relatives, coudes exacts, accroche sur une image ou un tableau", async () => {
  const { attachAt } = await import("../src/webview/canvas/wires.ts");
  const d = createDocument("L");
  const a = box(d, 10, 10), b = box(d, 90, 60);
  const c = wire(d, a, "right", b, "left", { route: "curved" });
  c.props = { ...c.props, ctrl: [[10, -20], [-5, 15]] };
  relayoutConnectors(d);
  let p = connectorProps(d.objects[c.id]!).points;
  assert.deepEqual([p[1]![0] - p[0]![0], p[1]![1] - p[0]![1]], [10, -20], "poignée de départ");
  d.objects[a.id]!.x += 15; relayoutConnectors(d);
  p = connectorProps(d.objects[c.id]!).points;
  assert.deepEqual([p[1]![0] - p[0]![0], p[1]![1] - p[0]![1]], [10, -20], "la forme suit l'objet");
  const s = wire(d, a, "bottom", b, "top", { route: "straight" });
  s.props = { ...s.props, waypoints: [[20, 50], [70, 45]] };
  relayoutConnectors(d);
  const sp = connectorProps(d.objects[s.id]!).points.map(([x, y]) => [x + d.objects[s.id]!.x, y + d.objects[s.id]!.y]);
  assert.deepEqual(sp.slice(1, 3), [[20, 50], [70, 45]], "les coudes restent où on les a mis");
  const img = { id: newId("o"), page: d.pages[0]!.id, type: "image", x: 40, y: 120, w: 30, h: 20, rot: 0, locked: false, hidden: false, group: null, props: { asset: "a" }, style: {} } as SpecObject;
  d.objects[img.id] = img; d.pages[0]!.order.push(img.id);
  const at = attachAt(d, d.pages[0]!.id, 54, 120.2, 2)!;
  assert.equal(at.obj, img.id, "une image accepte une flèche");
  assert.equal((at.end as { anchor: { t: number } }).anchor.t, 0.5, "le milieu attire");
  const fine = attachAt(d, d.pages[0]!.id, 47.3, 120.2, 2, { fine: true })!;
  assert.ok(Math.abs((fine.end as { anchor: { t: number } }).anchor.t - 7.3 / 30) < 1e-3, "Alt : position libre");
});

test("angles vifs, arrondis ou lissés (comme draw.io)", () => {
  const d = createDocument("A");
  const a = box(d, 10, 10), b = box(d, 90, 60);
  const c = wire(d, a, "right", b, "top");
  relayoutConnectors(d);
  const path = (corners?: string) => connectorScene({ ...d.objects[c.id]!, props: { ...d.objects[c.id]!.props, ...(corners ? { corners } : {}) } }, FONTS).paths[0]!.d;
  assert.doesNotMatch(path(), /C/, "vifs : segments seuls");
  assert.match(path("round"), /C/, "arrondis : courbes aux coudes");
  assert.match(path("smooth"), /^M[^L]*C/, "lissés : que des courbes");
  for (const k of ["round", "smooth"]) assert.match(path(k), /^[MLCZ0-9 .\-]+$/);
  d.objects[c.id]!.props = { ...d.objects[c.id]!.props, corners: "zigzag" };
  assert.ok(validateDocument(d).some(e => e.includes("corners")));
});

test("points de contact (draw.io) : 3 par côté, milieux des ellipses, lignes et colonnes d'un tableau ; ils attirent l'extrémité", async () => {
  const { contactPoints, attachAt } = await import("../src/webview/canvas/wires.ts");
  const { blankTable, createTable } = await import("../src/core/tables/tables.ts");
  const d = createDocument("C");
  const r = box(d, 10, 10, 40, 20);
  assert.equal(contactPoints(r, FONTS).length, 12);
  const el = { ...r, id: "e", props: { shape: "ellipse" } };
  assert.equal(contactPoints(el, FONTS).length, 4);
  const t = createTable(d.pages[0]!.id, 80, 10, blankTable(4, 3, 60), FONTS);
  d.objects[t.id] = t; d.pages[0]!.order.push(t.id);
  const cp = contactPoints(t, FONTS);
  assert.equal(cp.filter(p => p.side === "left").length, 4, "une par ligne");
  assert.equal(cp.filter(p => p.side === "top").length, 3, "une par colonne");
  // Près du point de la 3e ligne, côté gauche : l'extrémité s'y accroche exactement.
  const row3 = cp.filter(p => p.side === "left")[2]!;
  const y = t.y + row3.t * t.h;
  const at = attachAt(d, d.pages[0]!.id, t.x + 0.2, y + 1.2, 1, { fonts: FONTS, contactTol: 3 })!;
  assert.deepEqual((at.end as { anchor: unknown }).anchor, { side: "left", t: row3.t });
  const free = attachAt(d, d.pages[0]!.id, t.x + 0.2, y + 1.2, 1, { fonts: FONTS, fine: true })!;
  assert.notEqual((free.end as { anchor: { t: number } }).anchor.t, row3.t, "Alt : pas d'attraction");
});
