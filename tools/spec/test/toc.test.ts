import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, type SpecObject } from "../src/core/model/index.ts";
import { relayoutDocument, tocHeadings, tocProps } from "../src/core/docs/docfields.ts";
import { FONTS } from "./fonts.ts";

test("sommaire : niveaux 1 à 3, profondeur choisie, numérotation 1 / 1.1 / 1.1.1", () => {
  const d = createDocument("T", "2026-12-03T10:00:00.000Z"), page = d.pages[0]!.id;
  const h = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
  const txt: SpecObject = { id: newId("o"), page, type: "text", x: 20, y: 60, w: 100, h: 40, rot: 0, locked: false, hidden: false, group: null, style: {},
    props: { content: { type: "doc", content: [h(1, "Interface"), h(2, "Signaux"), h(3, "Horloge"), h(2, "Registres"), h(1, "Machine")] } } };
  const toc: SpecObject = { id: newId("o"), page, type: "toc", x: 20, y: 20, w: 120, h: 6, rot: 0, locked: false, hidden: false, group: null, style: {}, props: { kind: "headings", entries: [] } };
  for (const o of [txt, toc]) { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); }
  assert.deepEqual(tocHeadings(d, { depth: 3 }).map(x => `${x.num} ${x.text}`), ["1 Interface", "1.1 Signaux", "1.1.1 Horloge", "1.2 Registres", "2 Machine"]);
  relayoutDocument(d, FONTS);
  assert.deepEqual(tocProps(d.objects[toc.id]!).entries.map(e => e.text), ["Interface", "Signaux", "Registres", "Machine"], "profondeur 2 par défaut");
  d.objects[toc.id]!.props = { ...d.objects[toc.id]!.props, depth: 3, numbered: true };
  relayoutDocument(d, FONTS);
  assert.deepEqual(tocProps(d.objects[toc.id]!).entries.map(e => `${e.num} ${e.text}`), ["1 Interface", "1.1 Signaux", "1.1.1 Horloge", "1.2 Registres", "2 Machine"]);
  d.objects[toc.id]!.props = { ...d.objects[toc.id]!.props, depth: 1 };
  relayoutDocument(d, FONTS);
  assert.deepEqual(tocProps(d.objects[toc.id]!).entries.map(e => `${e.num} ${e.text}`), ["1 Interface", "2 Machine"]);
});
