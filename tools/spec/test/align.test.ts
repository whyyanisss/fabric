import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockProps, portPlaces } from "../src/core/blocks/blocks.ts";
import { createConnector, connectorProps, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { alignPorts, blockShift, resetPorts, straightenWire } from "../src/core/blocks/align.ts";
import { FONTS } from "./fonts.ts";

function setup(dy: number) {
  const d: SpecDocument = createDocument("A", "2026-12-03T10:00:00.000Z"), page = d.pages[0]!.id;
  const put = (o: SpecObject) => { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
  const a = put(createBlock("reg", page, 20, 40, FONTS, { doc: d })), b = put(createBlock("add", page, 80, 40 + dy, FONTS, { doc: d }));
  const q = blockProps(a).ports.find(p => p.dir === "out")!, i0 = blockProps(b).ports.find(p => p.dir === "in")!;
  const w = put(createConnector(d, newId("o"), page, { obj: a.id, port: q.id }, { obj: b.id, port: i0.id }));
  relayoutConnectors(d);
  return { d, a, b, w, i0 };
}
const bends = (w: SpecObject) => connectorProps(w).points.length - 2;

test("redresser par le port : le port d'arrivée vient en face, le fil devient droit", () => {
  const { d, b, w, i0 } = setup(0);
  assert.ok(bends(d.objects[w.id]!) > 0, "décalé : coudé");
  assert.equal(alignPorts(d, b.id), 1);
  relayoutConnectors(d);
  assert.equal(bends(d.objects[w.id]!), 0, "aligné : droit");
  assert.equal(blockProps(d.objects[b.id]!).ports.find(p => p.id === i0.id)!.at !== undefined, true);
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);
  // Retour à l'automatique.
  assert.equal(resetPorts(d.objects[b.id]!), 1);
  assert.equal(blockProps(d.objects[b.id]!).ports.some(p => p.at !== undefined), false);
});

test("redresser par le bloc : décalage qui rend le fil droit ; redresser un fil", () => {
  const { d, b, w } = setup(0);
  const s = blockShift(d, b.id)!;
  assert.equal(s.dx, 0);
  assert.equal(s.count, 1);
  d.objects[b.id]!.y += s.dy;
  relayoutConnectors(d);
  assert.equal(bends(d.objects[w.id]!), 0);
  const t = setup(0);
  assert.equal(straightenWire(t.d, t.w.id), true);
  relayoutConnectors(t.d);
  assert.equal(bends(t.d.objects[t.w.id]!), 0);
});

test("port hors du côté ou trop près d'un voisin : pas déplacé", () => {
  const { d, b } = setup(60); // bien plus bas : l'autre extrémité est au-dessus du bloc
  assert.equal(alignPorts(d, b.id), 0);
  const pl = portPlaces(d.objects[b.id]!);
  assert.equal(pl.length, 3);
});
