// Schéma de démonstration (style Venturi) : entrées, registres, additionneur, multiplieur, constante, sortie,
// reliés par des connexions. `node tools/samples/wires-sample.ts [sortie.pdf]` ; écrit aussi le .spec.json à côté.
import { writeFileSync } from "node:fs";
import { createDocument, serializeDocument } from "../../src/core/model/document.ts";
import { validateDocument } from "../../src/core/model/validate.ts";
import { newId } from "../../src/core/model/ids.ts";
import { blockProps } from "../../src/core/blocks/blocks.ts";
import { createBlock } from "../../src/core/blocks/catalog.ts";
import { createConnector, relayoutConnectors } from "../../src/core/connectors/connectors.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { metricsFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";
import type { SpecObject } from "../../src/core/model/types.ts";

const out = process.argv[2] ?? "out/wires.pdf";
const bytes = readFontBytes("media/fonts");
const fonts = metricsFromBytes(bytes);
const doc = createDocument("Chaîne de traitement");
const page = doc.pages[0]!;
// Paysage : le schéma se lit de gauche à droite.
page.orientation = "landscape";
page.size = { w: 297, h: 210 };

const add = (preset: string, x: number, y: number, title?: string, patch: Record<string, unknown> = {}): SpecObject => {
  const o = createBlock(preset, page.id, x, y, fonts, { doc });
  if (title) o.props = { ...o.props, title };
  o.props = { ...o.props, ...patch };
  doc.objects[o.id] = o;
  page.order.push(o.id);
  return o;
};
const port = (o: SpecObject, name: string) => blockProps(o).ports.find(p => p.name === name)!.id;
const wire = (a: SpecObject, pa: string, b: SpecObject, pb: string, label?: string) => {
  const c = createConnector(doc, newId("o"), page.id, { obj: a.id, port: port(a, pa) }, { obj: b.id, port: port(b, pb) });
  if (label) c.props = { ...c.props, label };
  doc.objects[c.id] = c;
  page.order.push(c.id);
};

const din = add("input", 20, 40);
const in1 = add("input", 20, 80, "in1");
const r1 = add("reg", 55, 35);
const r3 = add("reg", 55, 75, "r3");
const a1 = add("add", 95, 50);
const r2 = add("reg", 135, 50, "r2");
const k = add("const", 140, 20, "10");
const ml = add("mul", 175, 45);
const dout = add("output", 225, 50);
add("and", 55, 120);
add("eq", 95, 120);
add("shl", 135, 120);
add("slice", 175, 120);

wire(din, "y", r1, "d");
wire(in1, "y", r3, "d");
wire(r1, "q", a1, "a");
wire(r3, "q", a1, "b");
wire(a1, "y", r2, "d", "somme");
wire(r2, "q", ml, "b");
wire(k, "y", ml, "a");
wire(ml, "y", dout, "a", "produit[15:0]");
relayoutConnectors(doc);

const errors = validateDocument(doc);
if (errors.length) throw new Error(errors.join("\n"));
writeFileSync(out.replace(/\.pdf$/, ".spec.json"), serializeDocument(doc));
writeFileSync(out, await exportPdf(doc, bytes));
console.log(out, Object.values(doc.objects).filter(o => o.type === "connector").length, "connexions");
