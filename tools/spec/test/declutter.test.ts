import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, validateDocument, type SpecObject } from "../src/core/model/index.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockProps } from "../src/core/blocks/blocks.ts";
import { connectorProps, connectorScene, createConnector, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { declutterConnectors } from "../src/core/connectors/declutter.ts";
import { FONTS } from "./fonts.ts";

test("textes des fils : une étiquette posée sur un objet est décalée ; rien à faire sinon ; décalage retiré s'il ne sert plus", () => {
  const d = createDocument("D", "2026-12-03T10:00:00.000Z"), page = d.pages[0]!.id;
  const put = (o: SpecObject) => { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
  const r = put(createBlock("reg", page, 20, 20, FONTS, { doc: d })), a = put(createBlock("add", page, 75, 20, FONTS, { doc: d }));
  const c = put(createConnector(d, newId("o"), page, { obj: r.id, port: blockProps(r).ports.find(p => p.dir === "out")!.id }, { obj: a.id, port: blockProps(a).ports.find(p => p.dir === "in")!.id }));
  c.props = { ...c.props, label: "somme" };
  relayoutConnectors(d);
  assert.equal(declutterConnectors(d, FONTS), 0, "rien ne gêne : pas de décalage");
  const k = put(createBlock("const", page, 44, 26, FONTS, { doc: d }));
  relayoutConnectors(d);
  assert.equal(declutterConnectors(d, FONTS), 1);
  const n = connectorProps(d.objects[c.id]!).nudge!;
  assert.ok(n.label && (n.label[0] || n.label[1]));
  // L'étiquette décalée ne touche plus la constante.
  const f = connectorScene(d.objects[c.id]!, FONTS).fragments.find(x => x.role === "label")!, ko = d.objects[k.id]!;
  const ly = c.y + f.y;
  assert.ok(ly < ko.y || ly - 3 > ko.y + ko.h, "étiquette hors de la constante");
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);
  // La constante enlevée : le décalage disparaît.
  delete d.objects[k.id]; d.pages[0]!.order = d.pages[0]!.order.filter(id => id !== k.id);
  assert.equal(declutterConnectors(d, FONTS), 1);
  assert.equal(connectorProps(d.objects[c.id]!).nudge, undefined);
});
