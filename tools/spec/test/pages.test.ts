import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDocument, validateDocument, insertPage, duplicatePage, deletePage, movePage, renamePage, applyPageSetup,
  setDefaultSetup, objectsOutside, nextPageName, resolveSetup, clampMargins, setupOf, newId, serializeDocument, parseDocument,
  type SpecDocument, type SpecObject
} from "../src/core/model/index.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function doc3(): SpecDocument {
  const d = createDocument("T", NOW);
  insertPage(d, 1);
  insertPage(d, 2);
  return d;
}

function obj(d: SpecDocument, pageIdx: number, over: Partial<SpecObject> = {}): SpecObject {
  const p = d.pages[pageIdx]!;
  const o: SpecObject = { id: newId("o"), page: p.id, type: "text", x: 20, y: 20, w: 50, h: 10, rot: 0, locked: false, hidden: false, group: null, props: { content: { type: "doc", content: [{ type: "paragraph" }] } }, style: {}, ...over };
  d.objects[o.id] = o;
  p.order.push(o.id);
  return o;
}

const valid = (d: SpecDocument) => assert.deepEqual(validateDocument(d), []);

test("insertion : position, nom libre, mise en page par défaut", () => {
  const d = doc3();
  assert.deepEqual(d.pages.map(p => p.name), ["Page 1", "Page 2", "Page 3"]);
  const p = insertPage(d, 0);
  assert.equal(d.pages[0], p);
  assert.equal(p.name, "Page 4");
  assert.deepEqual(p.size, { w: 210, h: 297 });
  valid(d);
});

test("insertion avec une mise en page donnée (A3 paysage)", () => {
  const d = doc3();
  const p = insertPage(d, 3, { format: "A3", orientation: "landscape", margins: [10, 10, 10, 10] });
  assert.deepEqual(p.size, { w: 420, h: 297 });
  assert.equal(d.pages[3], p);
  valid(d);
});

test("duplication : copie juste après, nouveaux ids, contenu indépendant, groupes renommés", () => {
  const d = doc3();
  const a = obj(d, 1), b = obj(d, 1, { x: 80 });
  d.groups.g_1 = { id: "g_1", members: [a.id, b.id], locked: false };
  a.group = b.group = "g_1";
  valid(d);
  const copy = duplicatePage(d, d.pages[1]!.id);
  assert.equal(d.pages[2], copy);
  assert.equal(copy.name, "Page 2 (copie)");
  assert.equal(copy.order.length, 2);
  assert.ok(copy.order.every(id => id !== a.id && id !== b.id));
  const ca = d.objects[copy.order[0]!]!;
  assert.equal(ca.page, copy.id);
  assert.notEqual(ca.group, "g_1");
  assert.deepEqual(d.groups[ca.group!]!.members, copy.order);
  (ca.props.content as { content: unknown[] }).content.push({ type: "paragraph" });
  assert.equal((a.props.content as { content: unknown[] }).content.length, 1, "copie profonde");
  assert.equal(duplicatePage(d, d.pages[1]!.id).name, "Page 2 (copie 2)");
  valid(d);
});

test("suppression : objets et groupes de la page retirés ; dernière page protégée", () => {
  const d = doc3();
  const a = obj(d, 1), b = obj(d, 1);
  const keep = obj(d, 0);
  d.groups.g_1 = { id: "g_1", members: [a.id, b.id], locked: false };
  a.group = b.group = "g_1";
  deletePage(d, d.pages[1]!.id);
  assert.equal(d.pages.length, 2);
  assert.deepEqual(Object.keys(d.objects), [keep.id]);
  assert.deepEqual(d.groups, {});
  valid(d);
  deletePage(d, d.pages[0]!.id);
  assert.throws(() => deletePage(d, d.pages[0]!.id), /au moins une page/);
  valid(d);
});

test("déplacement et renommage", () => {
  const d = doc3();
  const [p1, p2, p3] = d.pages;
  movePage(d, p1!.id, 2);
  assert.deepEqual(d.pages, [p2, p3, p1]);
  movePage(d, p1!.id, 0);
  assert.deepEqual(d.pages, [p1, p2, p3]);
  movePage(d, p2!.id, 99);
  assert.deepEqual(d.pages, [p1, p3, p2]);
  renamePage(d, p1!.id, "  Architecture ");
  assert.equal(p1!.name, "Architecture");
  renamePage(d, p1!.id, "   ");
  assert.match(p1!.name, /^Page \d+$/);
  assert.throws(() => movePage(d, "p_inconnue", 0), /page inconnue/);
  valid(d);
});

test("mise en page : objets jamais déplacés, débordements comptés", () => {
  const d = doc3();
  obj(d, 0, { x: 250, w: 30 }); // dépasse d'un A4 portrait (210), pas d'un A4 paysage (297)
  obj(d, 0, { x: 10, w: 20 });
  assert.equal(objectsOutside(d, d.pages[0]!), 1);
  const out = applyPageSetup(d, [d.pages[0]!.id], { format: "A4", orientation: "landscape", margins: [15, 15, 15, 15] });
  assert.equal(out, 0);
  assert.deepEqual(d.pages[0]!.size, { w: 297, h: 210 });
  assert.equal(d.objects[d.pages[0]!.order[0]!]!.x, 250, "position inchangée");
  assert.equal(applyPageSetup(d, d.pages.map(p => p.id), { format: "A5", orientation: "portrait", margins: [10, 10, 10, 10] }), 1);
  assert.ok(d.pages.every(p => p.format === "A5"));
  valid(d);
});

test("format personnalisé : bornes, orientation déduite", () => {
  assert.deepEqual(resolveSetup({ format: "custom", orientation: "portrait", size: { w: 500, h: 120 }, margins: [5, 5, 5, 5] }).orientation, "landscape");
  assert.deepEqual(resolveSetup({ format: "custom", orientation: "portrait", size: { w: 1, h: 99999 }, margins: [0, 0, 0, 0] }).size, { w: 20, h: 2000 });
  assert.throws(() => resolveSetup({ format: "custom", orientation: "portrait", margins: [0, 0, 0, 0] }));
});

test("marges ramenées pour laisser une zone utile de 10 mm", () => {
  assert.deepEqual(clampMargins([-5, 10, Number.NaN, 10], { w: 210, h: 297 }), [0, 10, 0, 10]);
  const m = clampMargins([200, 150, 200, 150], { w: 210, h: 297 });
  assert.ok(Math.abs(m[0] + m[2] - 287) < 1e-9 && Math.abs(m[1] + m[3] - 200) < 1e-9);
  const d = doc3();
  applyPageSetup(d, [d.pages[0]!.id], { format: "A5", orientation: "portrait", margins: [200, 200, 200, 200] });
  valid(d);
});

test("le validateur refuse des marges sans zone utile", () => {
  const d = doc3();
  d.pages[0]!.margins = [150, 15, 150, 15];
  assert.ok(validateDocument(d).some(e => /aucune zone utile/.test(e)));
});

test("format par défaut personnalisé : enregistré, relu, appliqué aux nouvelles pages", () => {
  const d = doc3();
  setDefaultSetup(d, { format: "custom", orientation: "portrait", size: { w: 300, h: 100 }, margins: [5, 5, 5, 5] });
  const p = insertPage(d, 3);
  assert.deepEqual(p.size, { w: 300, h: 100 });
  assert.equal(p.orientation, "landscape");
  const back = parseDocument(serializeDocument(d));
  assert.equal(back.status, "ok");
  assert.deepEqual(setupOf(p).size, { w: 300, h: 100 });
});

test("nom de page libre même après renommages", () => {
  const d = doc3();
  renamePage(d, d.pages[2]!.id, "Page 4");
  assert.equal(nextPageName(d), "Page 5");
});

test("50 pages : insertion, duplication et déplacements restent valides", () => {
  const d = createDocument("Gros", NOW);
  for (let i = 0; i < 49; i++) { insertPage(d, d.pages.length); obj(d, d.pages.length - 1); }
  for (let i = 0; i < 20; i++) movePage(d, d.pages[i]!.id, 49 - i);
  duplicatePage(d, d.pages[10]!.id);
  valid(d);
  assert.equal(d.pages.length, 51);
});
