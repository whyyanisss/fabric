import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument } from "../src/core/model/document.ts";
import { createAsmPipe } from "../src/core/asmpipe/asmpipe.ts";
import { createConnector } from "../src/core/connectors/connectors.ts";
import { selectionSvg } from "../src/export/svg.ts";
import { metricsFromBytes, readFontBytes } from "../src/export/fontsNode.ts";

test("sélection : un fil entre deux objets choisis les accompagne, pas un fil vers un objet laissé de côté", () => {
  const fonts = metricsFromBytes(readFontBytes("media/fonts"));
  const doc = createDocument("t"), page = doc.pages[0]!;
  const add = (o: ReturnType<typeof createAsmPipe>) => { doc.objects[o.id] = o; page.order.push(o.id); return o.id; };
  const [a, b, c] = [20, 100, 180].map(y => add(createAsmPipe(page.id, 20, y, fonts, "nop")));
  const ab = add(createConnector(doc, "o_ab", page.id, { obj: a!, anchor: { side: "bottom", t: 0.5 } } as never, { obj: b!, anchor: { side: "top", t: 0.5 } } as never));
  add(createConnector(doc, "o_bc", page.id, { obj: b!, anchor: { side: "bottom", t: 0.5 } } as never, { obj: c!, anchor: { side: "top", t: 0.5 } } as never));
  const opts = { textMode: "text" as const, background: null, assetHref: () => null };
  assert.equal(selectionSvg(doc, [a!, b!], fonts, opts), selectionSvg(doc, [a!, b!, ab], fonts, opts));
  assert.notEqual(selectionSvg(doc, [a!, b!], fonts, opts), selectionSvg(doc, [a!], fonts, opts));
});
