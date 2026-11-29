// Planche des modèles de tableaux : `node tools/samples/tables-sample.ts [sortie.pdf]` ; écrit aussi le .spec.json à côté.
import { writeFileSync } from "node:fs";
import { createDocument, serializeDocument } from "../../src/core/model/document.ts";
import { validateDocument } from "../../src/core/model/validate.ts";
import { TABLE_TEMPLATES, createTable, mergeCells, setCells } from "../../src/core/tables/tables.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { metricsFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";

const out = process.argv[2] ?? "out/tables.pdf";
const bytes = readFontBytes("media/fonts");
const fonts = metricsFromBytes(bytes);
const doc = createDocument("Modèles de tableaux");
const page = doc.pages[0]!;

let y = 15;
for (const tpl of TABLE_TEMPLATES) {
  let props = tpl.props;
  // Démonstration : une fusion et un fond de cellule sur la carte de registres.
  if (tpl.id === "regmap") props = setCells(mergeCells(props, 2, 3, 3, 3), 1, 4, 1, 4, { fill: "#FEF3C7" });
  const o = createTable(page.id, 15, y, props, fonts);
  doc.objects[o.id] = o;
  page.order.push(o.id);
  y += o.h + 10;
}

const errors = validateDocument(doc);
if (errors.length) throw new Error(errors.join("\n"));
writeFileSync(out.replace(/\.pdf$/, ".spec.json"), serializeDocument(doc));
writeFileSync(out, await exportPdf(doc, bytes));
console.log(out);
