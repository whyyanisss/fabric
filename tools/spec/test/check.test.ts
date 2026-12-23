import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockProps } from "../src/core/blocks/blocks.ts";
import { connectorProps, createConnector, createTransition, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { createState } from "../src/core/fsm/fsm.ts";
import { checkDocument } from "../src/core/docs/check.ts";
import { arrange, diagramOf } from "../src/core/docs/arrange.ts";
import { FONTS } from "./fonts.ts";

function setup() {
  const d: SpecDocument = createDocument("Schéma", "2026-12-23T10:00:00.000Z"), page = d.pages[0]!.id;
  const put = (o: SpecObject) => { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
  const block = (kind: string, title: string, x: number, y: number) => { const o = put(createBlock(kind, page, x, y, FONTS)); o.props = { ...o.props, title }; return o; };
  const port = (o: SpecObject, name: string) => blockProps(o).ports.find(p => p.name === name)!.id;
  const wire = (a: SpecObject, pa: string, b: SpecObject, pb: string) => put(createConnector(d, newId("o"), page, { obj: a.id, port: port(a, pa) }, { obj: b.id, port: port(b, pb) }));
  return { d, page, put, block, wire, port };
}
/** y = r1(a + b), posé en désordre. */
function datapath() {
  const s = setup(), { block, wire } = s;
  const y = block("output", "y", 20, 40), r = block("reg", "acc", 30, 90), add = block("add", "sum", 150, 40), b = block("input", "b", 160, 120), a = block("input", "a", 100, 200);
  const wires = [wire(a, "y", add, "a"), wire(b, "y", add, "b"), wire(add, "y", r, "d"), wire(r, "q", y, "a")];
  relayoutConnectors(s.d);
  return { ...s, y, r, add, a, b, wires };
}
const msgs = (d: SpecDocument) => checkDocument(d).map(f => f.msg);

test("vérification : un schéma sain ne dit rien", () => {
  assert.deepEqual(checkDocument(datapath().d), []);
  assert.deepEqual(checkDocument(createDocument("Vide", "2026-12-23T10:00:00.000Z")), []);
});

test("vérification : double source, entrée libre, hors page, masqué, copies", () => {
  const s = datapath(), { d, add, a, b, wire, block, wires } = s;
  wire(b, "y", add, "a");
  assert.ok(msgs(d).some(m => /pilotée 2 fois/.test(m)));
  a.props = { ...a.props, ports: blockProps(a).ports.map(p => ({ ...p, width: 4 })) };
  assert.ok(!msgs(d).some(m => /largeur/i.test(m)), "des largeurs différentes ne sont pas signalées");
  const lone = block("input", "z", 20, 250);
  lone.x = -30;
  const f = checkDocument(d).find(x => x.fix === "inside")!;
  assert.deepEqual([f.level, f.page, f.ids], ["error", 1, [lone.id]]);
  lone.x = 20; lone.hidden = true;
  assert.deepEqual(checkDocument(d).find(x => x.fix === "show")!.ids, [lone.id]);
  lone.hidden = false;
  const twin = s.put({ ...structuredClone(lone), id: newId("o") });
  assert.deepEqual(checkDocument(d).find(x => x.fix === "delete")!.ids, [twin.id]);
  delete d.objects[wires[1]!.id]; d.pages[0]!.order = d.pages[0]!.order.filter(i => i !== wires[1]!.id);
  assert.ok(msgs(d).some(m => /« sum » : entrée non reliée \(b\)/.test(m)));
});

test("vérification : deux blocs du même nom ne sont pas signalés", () => {
  const { d, a, b } = datapath();
  b.props = { ...b.props, title: blockProps(a).title };
  assert.deepEqual(checkDocument(d), []);
});

test("rangement : de gauche à droite, fils droits, sans chevauchement, dans les marges", () => {
  const { d, page, a, b, add, r, y, wires } = datapath();
  const ids = diagramOf(d, page, []);
  assert.equal(ids.length, 5);
  assert.deepEqual(new Set(diagramOf(d, page, [wires[0]!.id])), new Set(ids));
  const res = arrange(d, ids)!;
  relayoutConnectors(d);
  assert.equal(res.fits, true);
  assert.ok(Math.max(a.x + a.w, b.x + b.w) < add.x && add.x + add.w < r.x && r.x + r.w < y.x);
  assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y);
  for (const o of [a, b, add, r, y]) { assert.equal(o.x % 5, 0); assert.equal(o.y % 2.5, 0); assert.ok(o.x >= d.pages[0]!.margins[3]); }
  for (const w of wires.slice(2)) assert.equal(connectorProps(w).points.length, 2, "fil droit");
  assert.deepEqual(validateDocument(d), []);
  const at = [a, b, add, r, y].map(o => [o.x, o.y]);
  arrange(d, ids);
  assert.deepEqual([a, b, add, r, y].map(o => [o.x, o.y]), at, "ranger deux fois ne change rien");
});

test("rangement : boucle d'une machine à états, objet verrouillé laissé en place", () => {
  const { d, page, put } = setup();
  const st = [0, 1, 2, 3].map(i => put(createState(d, page, 60 + 7 * i, 60 + 3 * i, FONTS)));
  st[0]!.props = { ...st[0]!.props, initial: true };
  for (const [i, j] of [[0, 1], [1, 2], [2, 0], [1, 1], [2, 3]] as const) put(createTransition(d, newId("o"), page, st[i]!.id, st[j]!.id, "go"));
  assert.ok(arrange(d, diagramOf(d, page, [st[1]!.id])));
  relayoutConnectors(d);
  assert.ok(st[0]!.x < st[1]!.x && st[1]!.x < st[2]!.x && st[2]!.x < st[3]!.x);
  assert.deepEqual(validateDocument(d), []);
  st[3]!.locked = true;
  assert.equal(diagramOf(d, page, []).length, 3);
});
