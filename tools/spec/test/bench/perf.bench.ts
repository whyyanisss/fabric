/**
 * Budgets de performance. Lancés à part (`npm run bench`, un fichier à la fois) : une mesure de temps n'a de sens
 * que sur une machine au repos, pas au milieu de la suite de tests qui tourne en parallèle.
 * Chaque mesure garde le meilleur de plusieurs essais (le premier sert de chauffe).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGuides, snapMove, type Box } from "../../src/core/geometry/geometry.ts";
import { Tracker } from "../../src/core/model/history.ts";
import { createDocument, insertPage, movePage, duplicatePage, newId, serializeDocument, type SpecDocument, type SpecObject } from "../../src/core/model/index.ts";
import { relayoutConnectors } from "../../src/core/connectors/connectors.ts";
import { relayoutDocument } from "../../src/core/docs/docfields.ts";
import { FONTS } from "../fonts.ts";

const best = (runs: number, f: () => void) => { let b = Infinity; for (let i = 0; i < runs; i++) { const t = performance.now(); f(); b = Math.min(b, performance.now() - t); } return b; };

/** 10 pages × 30 formes reliées en chaîne : 300 formes et 290 fils orthogonaux. */
function wiredDoc(): SpecDocument {
  const d = createDocument("Bench");
  for (let p = 0; p < 10; p++) {
    const page = insertPage(d, d.pages.length);
    for (let i = 0; i < 30; i++) {
      const id = `b${p}_${i}`;
      d.objects[id] = { id, page: page.id, type: "shape", x: 15 + (i % 5) * 38, y: 20 + Math.floor(i / 5) * 40, w: 25, h: 15, rot: 0, locked: false, hidden: false, group: null, props: { shape: "rect" }, style: {} };
      page.order.push(id);
      if (!i) continue;
      const cid = `c${p}_${i}`;
      d.objects[cid] = { id: cid, page: page.id, type: "connector", x: 0, y: 0, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { from: { obj: `b${p}_${i - 1}`, anchor: { side: "right", t: 0.5 } }, to: { obj: id, anchor: { side: "left", t: 0.5 } }, route: "orthogonal", heads: { start: "none", end: "arrow" }, points: [] }, style: {} };
      page.order.push(cid);
    }
  }
  return d;
}

test("guides : 2 000 objets, construction < 50 ms, recherche < 0,05 ms", () => {
  const others: Box[] = Array.from({ length: 2000 }, (_, i) => ({ x: (i % 50) * 8, y: Math.floor(i / 50) * 7, w: 6, h: 5 }));
  let g = buildGuides({ w: 420, h: 297, margins: [10, 10, 10, 10] }, others);
  const build = best(3, () => { g = buildGuides({ w: 420, h: 297, margins: [10, 10, 10, 10] }, others); });
  const search = best(3, () => { for (let i = 0; i < 1000; i++) snapMove({ x: 100, y: 100, w: 20, h: 10 }, i * 0.13, i * 0.07, g, { tol: 1 }); }) / 1000;
  assert.ok(build < 50, `construction ${build.toFixed(1)} ms`);
  assert.ok(search < 0.05, `par recherche ${search.toFixed(4)} ms`);
});

test("historique : étape d'annulation de 10 objets sur 2 000 en < 150 ms", () => {
  const d = createDocument("H"), p = d.pages[0]!;
  for (let i = 0; i < 2000; i++) {
    const o: SpecObject = { id: newId("o"), page: p.id, type: "text", x: i % 40, y: i, w: 6, h: 5, rot: 0, locked: false, hidden: false, group: null, props: { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Bloc ${i}` }] }] } }, style: {} };
    d.objects[o.id] = o; p.order.push(o.id);
  }
  const t = new Tracker(d), ids = p.order.slice(0, 10);
  const ms = best(3, () => { for (const id of ids) d.objects[id]!.x += 3; t.diff(d); });
  assert.ok(ms < 150, `diff en ${ms.toFixed(1)} ms`);
});

test("50 pages : insertion, duplication et déplacements < 500 ms", () => {
  const ms = best(2, () => {
    const d = createDocument("Gros");
    for (let i = 0; i < 49; i++) insertPage(d, d.pages.length);
    for (let i = 0; i < 20; i++) movePage(d, d.pages[i]!.id, 49 - i);
    duplicatePage(d, d.pages[10]!.id);
  });
  assert.ok(ms < 500, `${ms.toFixed(1)} ms`);
});

test("fils : 290 fils, recalcul sans changement < 5 ms, un objet déplacé < 15 ms (incrémental)", () => {
  const d = wiredDoc();
  relayoutConnectors(d);
  const idle = best(5, () => relayoutConnectors(d));
  let k = 0;
  const moved = best(5, () => { (d.objects["b0_3"] as SpecObject).x += ++k % 2 ? 1 : -1; relayoutConnectors(d); });
  assert.ok(idle < 5, `sans changement ${idle.toFixed(2)} ms`);
  assert.ok(moved < 15, `un objet déplacé ${moved.toFixed(2)} ms`);
});

test("document de 590 objets : mise à jour des fonctions de document < 5 ms, enregistrement < 20 ms", () => {
  const d = wiredDoc();
  relayoutConnectors(d);
  const docs = best(5, () => relayoutDocument(d, FONTS));
  const save = best(5, () => serializeDocument(d));
  assert.ok(docs < 5, `relayoutDocument ${docs.toFixed(2)} ms`);
  assert.ok(save < 20, `sérialisation ${save.toFixed(2)} ms`);
});
