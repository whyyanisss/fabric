// Exporte le texte d'essai en PDF : `node tools/samples/pdf-sample.ts [sortie.pdf]`.
import { writeFileSync } from "node:fs";
import { createDocument } from "../../src/core/model/document.ts";
import { newId } from "../../src/core/model/ids.ts";
import { SAMPLE_TEXT } from "../../src/core/text/sample.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { readFontBytes } from "../../src/export/fontsNode.ts";

const out = process.argv[2] ?? "out/sample.pdf";
const doc = createDocument("Texte d'essai");
const page = doc.pages[0]!;
const id = newId("o");
doc.objects[id] = { id, page: page.id, type: "text", x: 15, y: 15, w: 120, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { content: SAMPLE_TEXT }, style: {} };
page.order.push(id);
writeFileSync(out, await exportPdf(doc, readFontBytes("media/fonts")));
console.log(out);
