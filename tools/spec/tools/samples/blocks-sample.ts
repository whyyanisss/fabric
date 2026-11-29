// Planche de tous les blocs du catalogue, en variante pleine et document, exportée en PDF :
// `node tools/samples/blocks-sample.ts [sortie.pdf]` ; écrit aussi le document (.spec.json) à côté.
import { writeFileSync } from "node:fs";
import { createDocument, serializeDocument } from "../../src/core/model/document.ts";
import { validateDocument } from "../../src/core/model/validate.ts";
import { insertPage } from "../../src/core/model/pageOps.ts";
import { BLOCK_PRESETS, createBlock } from "../../src/core/blocks/catalog.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { metricsFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";

const out = process.argv[2] ?? "out/blocks.pdf";
const bytes = readFontBytes("media/fonts");
const fonts = metricsFromBytes(bytes);
const doc = createDocument("Planche des blocs");
let page = doc.pages[0]!;

// Blocs de base (Venturi) en grille, puis blocs fonctionnels en deux colonnes (plein / document).
let x = 15, y = 15, rowH = 0;
for (const pr of BLOCK_PRESETS.filter(p => p.group === "base")) {
  const o = createBlock(pr.id, page.id, x, y, fonts, { doc });
  if (x + o.w > 195) { x = 15; y += rowH + 10; rowH = 0; o.x = x; o.y = y; }
  doc.objects[o.id] = o; page.order.push(o.id);
  x += o.w + 10; rowH = Math.max(rowH, o.h);
}
y += rowH + 15;
for (const pr of BLOCK_PRESETS.filter(p => p.group === "function")) {
  const a = createBlock(pr.id, page.id, 15, y, fonts);
  const b = createBlock(pr.id, page.id, 110, y, fonts, { variant: "document" });
  if (y + a.h > 280) { page = insertPage(doc, doc.pages.length); y = 15; a.page = b.page = page.id; a.y = b.y = y; }
  for (const o of [a, b]) { doc.objects[o.id] = o; page.order.push(o.id); }
  y += Math.max(a.h, b.h) + 10;
}

const errors = validateDocument(doc);
if (errors.length) throw new Error(errors.join("\n"));
writeFileSync(out.replace(/\.pdf$/, ".spec.json"), serializeDocument(doc));
writeFileSync(out, await exportPdf(doc, bytes));
console.log(out, Object.keys(doc.objects).length, "blocs");
