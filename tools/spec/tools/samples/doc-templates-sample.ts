// Génère chaque modèle de document dans out/ (`node tools/samples/doc-templates-sample.ts`) : .spec.json et .pdf.
import { writeFileSync } from "node:fs";
import { serializeDocument } from "../../src/core/model/document.ts";
import { DOCUMENT_TEMPLATES } from "../../src/core/library/docTemplates.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { metricsFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";

const bytes = readFontBytes("media/fonts"), fonts = metricsFromBytes(bytes);
for (const t of DOCUMENT_TEMPLATES) {
  const doc = t.build("UART TX", fonts);
  writeFileSync(`out/modele-${t.id}.spec.json`, serializeDocument(doc));
  writeFileSync(`out/modele-${t.id}.pdf`, await exportPdf(doc, bytes));
  console.log(`out/modele-${t.id}.pdf`, doc.pages.length, "page(s)", Object.keys(doc.objects).length, "objets");
}
