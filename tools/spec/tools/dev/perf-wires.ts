// Mesure : coût du recalcul des connexions après une modification (2 000 objets, 200 fils).
import { createDocument } from "../../src/core/model/document.ts";
import { newId } from "../../src/core/model/ids.ts";
import { moveObjects } from "../../src/core/model/objectOps.ts";
import { createBlock } from "../../src/core/blocks/catalog.ts";
import { blockProps } from "../../src/core/blocks/blocks.ts";
import { createConnector, relayoutConnectors } from "../../src/core/connectors/connectors.ts";
import { metricsFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";

const fonts = metricsFromBytes(readFontBytes("media/fonts"));
const doc = createDocument("Perf");
const page = doc.pages[0]!;
page.size = { w: 2000, h: 2000 };
const blocks = [];
for (let i = 0; i < 1800; i++) {
  const o = createBlock(i % 2 ? "reg" : "add", page.id, (i % 60) * 30, Math.floor(i / 60) * 40, fonts);
  doc.objects[o.id] = o; page.order.push(o.id); blocks.push(o);
}
for (let i = 0; i < 200; i++) {
  const a = blocks[i * 2]!, b = blocks[i * 2 + 1]!;
  const c = createConnector(doc, newId("o"), page.id, { obj: a.id, port: blockProps(a).ports.at(-1)!.id }, { obj: b.id, port: blockProps(b).ports[0]!.id });
  doc.objects[c.id] = c; page.order.push(c.id);
}
const t = [];
for (let k = 0; k < 20; k++) {
  moveObjects(doc, [blocks[k]!.id], 5, 5);
  const t0 = performance.now();
  relayoutConnectors(doc);
  t.push(performance.now() - t0);
}
t.sort((a, b) => a - b);
console.log(`${Object.keys(doc.objects).length} objets, 200 fils : recalcul médian ${t[10]!.toFixed(1)} ms, max ${t.at(-1)!.toFixed(1)} ms`);
