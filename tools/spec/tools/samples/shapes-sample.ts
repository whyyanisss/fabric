// Planche de toutes les formes (styles, rotations, étiquettes) exportée en PDF :
// `node tools/samples/shapes-sample.ts [sortie.pdf]` ; écrit aussi le document (.spec.json) à côté.
import { writeFileSync } from "node:fs";
import { createDocument } from "../../src/core/model/document.ts";
import { serializeDocument } from "../../src/core/model/document.ts";
import { newId } from "../../src/core/model/ids.ts";
import { plainDoc } from "../../src/core/text/index.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { readFontBytes } from "../../src/export/fontsNode.ts";
import type { SpecObject } from "../../src/core/model/types.ts";

const out = process.argv[2] ?? "out/shapes.pdf";
const doc = createDocument("Planche des formes");
const page = doc.pages[0]!;

function add(x: number, y: number, w: number, h: number, props: Record<string, unknown>, style: Record<string, unknown> = {}, rot = 0): void {
  const id = newId("o");
  const o: SpecObject = { id, page: page.id, type: "shape", x, y, w, h, rot, locked: false, hidden: false, group: null, props, style };
  doc.objects[id] = o;
  page.order.push(id);
}
const label = (t: string) => plainDoc(t);

add(15, 15, 40, 24, { shape: "rect", label: label("Rectangle") });
add(65, 15, 40, 24, { shape: "rect", label: label("Arrondi") }, { radius: 3, fill: "#DBEAFE", stroke: "#1D4ED8" });
add(115, 15, 40, 24, { shape: "ellipse", label: label("Ellipse") }, { fill: "#DCFCE7", stroke: "#15803D", dash: "dashed" });
add(165, 12, 30, 30, { shape: "ellipse" }, { fill: null, strokeWidth: 0.7 });
add(15, 55, 40, 26, { shape: "diamond", label: label("Choix ?") }, { fill: "#FEF3C7", stroke: "#D97706" });
add(65, 55, 40, 26, { shape: "rect", label: label("Tourné 30°") }, { fill: "#FFEDD5", stroke: "#E8590C", strokeWidth: 0.5 }, 30);
add(115, 55, 40, 26, { shape: "rect", label: label("Pointillés") }, { dash: "dotted", strokeWidth: 0.5, opacity: 0.6 });
add(165, 55, 30, 0, { shape: "line", from: "tl", heads: { start: "none", end: "arrow" } });
add(165, 65, 30, 10, { shape: "line", from: "bl", heads: { start: "arrow", end: "arrow" } }, { stroke: "#1D4ED8" });
add(165, 80, 30, 0, { shape: "line", from: "tl", heads: { start: "dot", end: "open" } }, { dash: "dashed" });
add(15, 95, 180, 0, { shape: "separator" });
add(15, 105, 85, 55, { shape: "zone", label: label("Zone colorée") });
add(110, 105, 85, 55, { shape: "container", label: label("Conteneur titré") });
add(120, 120, 30, 18, { shape: "rect", label: label("Bloc") });
add(15, 170, 70, 35, { shape: "note", label: label("Note : les formes et leurs étiquettes sont du vrai vectoriel, texte sélectionnable.") });
add(110, 175, 50, 20, { shape: "ellipse", label: label("−15°") }, { fill: "#EDE9FE", stroke: "#7C3AED" }, -15);

writeFileSync(out.replace(/\.pdf$/, ".spec.json"), serializeDocument(doc));
writeFileSync(out, await exportPdf(doc, readFontBytes("media/fonts")));
console.log(out);
