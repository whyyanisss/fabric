// Démonstration du jalon J13 : import de test/verilog/uart_tx.v (bloc lié, tableaux des E/S et des paramètres,
// machine à états). `node tools/samples/verilog-sample.ts` → out/verilog.spec.json, out/verilog.pdf, out/verilog-p1.png
import { readFileSync, writeFileSync } from "node:fs";
import { createDocument, serializeDocument } from "../../src/core/model/document.ts";
import { validateDocument } from "../../src/core/model/validate.ts";
import { parseVerilog } from "../../src/core/verilog/parse.ts";
import { importModule } from "../../src/core/verilog/import.ts";
import { relayoutConnectors } from "../../src/core/connectors/connectors.ts";
import { contentPages, relayoutDocument } from "../../src/core/docs/docfields.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { pageSvg } from "../../src/export/svg.ts";
import { initPng, svgToPng } from "../../src/export/png.ts";
import { metricsFromBytes, outlinesFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";

const bytes = readFontBytes("media/fonts"), fonts = metricsFromBytes(bytes), outline = outlinesFromBytes(bytes);
const doc = createDocument("uart_tx — documentation générée");
const [m] = parseVerilog(readFileSync("test/verilog/uart_tx.v", "utf8"));
importModule(doc, doc.pages[0]!.id, "test/verilog/uart_tx.v", { module: m!, block: true, io: true, params: true, fsm: true }, fonts);
relayoutDocument(doc, fonts);
relayoutConnectors(doc);
const errors = validateDocument(doc);
if (errors.length) throw new Error(errors.join("\n"));
writeFileSync("out/verilog.spec.json", serializeDocument(doc));
writeFileSync("out/verilog.pdf", await exportPdf(doc, bytes));
await initPng(readFileSync("../../node_modules/@resvg/resvg-wasm/index_bg.wasm"));
for (const [i, p] of contentPages(doc).entries())
  writeFileSync(`out/verilog-p${i + 1}.png`, (await svgToPng(pageSvg(doc, p, fonts, { textMode: "paths", outline, background: "#FFFFFF" }), 80)).png);
console.log(`out/verilog.pdf + ${contentPages(doc).length} PNG`);
