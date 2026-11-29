import { test } from "node:test";
import assert from "node:assert/strict";
import { Tracker, patchSize } from "../src/core/model/history.ts";
import { createDocument, deletePage, duplicatePage, insertPage, newId, serializeDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function bigDoc(n: number): SpecDocument {
  const d = createDocument("H", NOW);
  const p = d.pages[0]!;
  for (let i = 0; i < n; i++) {
    const o: SpecObject = { id: newId("o"), page: p.id, type: "text", x: (i % 40) * 7, y: Math.floor(i / 40) * 6, w: 6, h: 5, rot: 0, locked: false, hidden: false, group: null, props: { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Bloc ${i}` }] }] } }, style: {} };
    d.objects[o.id] = o;
    p.order.push(o.id);
  }
  return d;
}

test("une étape ne contient que les objets modifiés", () => {
  const d = bigDoc(50);
  const t = new Tracker(d);
  const ids = d.pages[0]!.order;
  d.objects[ids[3]!]!.x = 999;
  d.objects[ids[7]!]!.w = 42;
  const p = t.diff(d)!;
  assert.deepEqual(Object.keys(p.objects).sort(), [ids[3], ids[7]].sort());
  assert.equal(p.pages, undefined);
  assert.equal(p.objects[ids[3]!]![0]!.x, 21);
  assert.equal(p.objects[ids[3]!]![1]!.x, 999);
  assert.equal(t.diff(d), null, "aucun changement depuis la dernière étape");
});

test("seule la date de modification change : pas d'étape", () => {
  const d = bigDoc(1);
  const t = new Tracker(d);
  d.meta.modified = "2030-01-01T00:00:00.000Z";
  assert.equal(t.diff(d), null);
});

test("annuler puis rétablir restaure exactement le document, étape après étape", () => {
  const d = bigDoc(20);
  const t = new Tracker(d);
  const states = [serializeDocument(d)];
  const steps = [];
  insertPage(d, 1); steps.push(t.diff(d)!); states.push(serializeDocument(d));
  duplicatePage(d, d.pages[0]!.id); steps.push(t.diff(d)!); states.push(serializeDocument(d));
  const o = d.objects[d.pages[0]!.order[0]!]!; o.props = { content: { type: "doc", content: [{ type: "paragraph" }] } }; steps.push(t.diff(d)!); states.push(serializeDocument(d));
  deletePage(d, d.pages[0]!.id); steps.push(t.diff(d)!); states.push(serializeDocument(d));
  d.settings.grid.size = 10; steps.push(t.diff(d)!); states.push(serializeDocument(d));
  for (let i = steps.length - 1; i >= 0; i--) {
    t.apply(d, steps[i]!, "undo");
    assert.equal(serializeDocument(d), states[i], `annuler l'étape ${i}`);
  }
  for (let i = 0; i < steps.length; i++) {
    t.apply(d, steps[i]!, "redo");
    assert.equal(serializeDocument(d), states[i + 1], `rétablir l'étape ${i}`);
  }
  assert.equal(t.diff(d), null, "la base suit les annulations");
});

test("une étape est immuable : modifier le document après l'avoir rejouée ne l'altère pas", () => {
  const d = bigDoc(2);
  const t = new Tracker(d);
  const id = d.pages[0]!.order[0]!;
  d.objects[id]!.x = 5;
  const p = t.diff(d)!;
  t.apply(d, p, "undo");
  d.objects[id]!.x = 77;
  t.diff(d);
  assert.equal(p.objects[id]![1]!.x, 5);
  assert.equal(p.objects[id]![0]!.x, 0);
});

test("2 000 objets : déplacer 10 objets coûte une petite étape", () => {
  const d = bigDoc(2000);
  const t = new Tracker(d);
  const ids = d.pages[0]!.order.slice(0, 10);
  for (const id of ids) d.objects[id]!.x += 3;
  const p = t.diff(d)!;
  assert.equal(Object.keys(p.objects).length, 10);
  assert.ok(patchSize(p) < 10_000, `taille ${patchSize(p)} o`);
  assert.ok(patchSize(p) * 50 < serializeDocument(d).length, "beaucoup plus petit qu'un instantané");
});
