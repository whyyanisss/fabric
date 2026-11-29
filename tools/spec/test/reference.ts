// Document de référence (toutes les sortes d'objets) et production des sorties de référence (jalon J10).
// Partagé par `tools/dev/refs.ts` (mise à jour des références) et `test/export.test.ts` (comparaison).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { SpecDocument, SpecObject } from "../src/core/model/types.ts";
import { createDocument } from "../src/core/model/document.ts";
import { layoutTextObject } from "../src/core/scene/scene.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockProps } from "../src/core/blocks/blocks.ts";
import { createConnector, createTransition, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { createState } from "../src/core/fsm/fsm.ts";
import { TABLE_TEMPLATES, createTable } from "../src/core/tables/tables.ts";
import { fitCode } from "../src/core/code/code.ts";
import { retypeset } from "../src/core/math/typeset.ts";
import { instantiate, type Library } from "../src/core/library/library.ts";
import { addMaster, relayoutDocument, setMaster } from "../src/core/docs/docfields.ts";
import type { FontSet } from "../src/core/text/fonts.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { metricsFromBytes, outlinesFromBytes, readFontBytes } from "../src/export/fontsNode.ts";
import { pageSvg } from "../src/export/svg.ts";
import { initPng, svgToPng } from "../src/export/png.ts";

export const REF_DATE = "2026-11-27T10:00:00.000Z";

/** Identifiants déterministes : la référence ne dépend pas du hasard. */
function ids() { let n = 0; return (p: string) => `${p}_ref${String(++n).padStart(3, "0")}`; }

export function referenceDocument(fonts: FontSet): SpecDocument {
  const id = ids();
  const doc = createDocument("Document de référence SPEC", REF_DATE);
  const page = doc.pages[0]!;
  page.id = "p_ref"; page.name = "Référence";
  const put = (o: SpecObject) => { o.id = id("o"); o.page = page.id; doc.objects[o.id] = o; page.order.push(o.id); return o; };
  const base = { page: page.id, rot: 0, locked: false, hidden: false, group: null, style: {} } as const;
  const t = put({ ...base, id: "", type: "text", x: 15, y: 12, w: 180, h: 0, props: { content: { type: "doc", content: [
    { type: "heading", attrs: { level: 1, align: null }, content: [{ type: "text", text: "Référence d'export" }] },
    { type: "paragraph", attrs: { align: null }, content: [{ type: "text", text: "Texte riche : " }, { type: "text", text: "gras", marks: [{ type: "strong" }] }, { type: "text", text: ", " }, { type: "text", text: "italique", marks: [{ type: "em" }] }, { type: "text", text: ", " }, { type: "text", text: "code", marks: [{ type: "code" }] }, { type: "text", text: " et accents : éèàçœ « guillemets »." }] }
  ] } } });
  t.h = layoutTextObject(t, fonts).height;
  // Formes
  put({ ...base, id: "", type: "shape", x: 15, y: 32, w: 35, h: 16, rot: 0, props: { shape: "rect", label: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Rectangle" }] }] } }, style: { radius: 2, fill: "#DBEAFE", stroke: "#1D4ED8" } });
  put({ ...base, id: "", type: "shape", x: 58, y: 32, w: 30, h: 16, rot: 15, props: { shape: "ellipse" }, style: { dash: "dashed" } });
  // Blocs et fils
  const din = put(createBlock("input", page.id, 100, 35, fonts, { doc }));
  const reg = put(createBlock("reg", page.id, 125, 30, fonts, { doc }));
  const add = put(createBlock("add", page.id, 155, 35, fonts, { doc }));
  const port = (o: SpecObject, n: string) => blockProps(o).ports.find(p => p.name === n)!.id;
  for (const [a, pa, b, pb] of [[din, "y", reg, "d"], [reg, "q", add, "a"]] as const) {
    const c = createConnector(doc, "", page.id, { obj: a.id, port: port(a, pa) }, { obj: b.id, port: port(b, pb) });
    put(c);
  }
  // Machine à états
  const s0 = put(createState(doc, page.id, 30, 75, fonts)), s1 = put(createState(doc, page.id, 75, 75, fonts));
  s1.props = { ...s1.props, outputs: "busy\nload" };
  put(createTransition(doc, "", page.id, s0.id, s1.id, "start"));
  put(createTransition(doc, "", page.id, s1.id, s0.id, "fin / ack"));
  // Tableau, code, formule
  put(createTable(page.id, 15, 100, TABLE_TEMPLATES.find(x => x.id === "regmap")!.props, fonts));
  // J11 : légende numérotée, renvoi, sommaire.
  put({ ...base, id: "", type: "caption", x: 15, y: 128, w: 160, h: 6, props: { kind: "table", text: "Carte des registres", label: "tab-regs" } });
  put({ ...base, id: "", type: "toc", x: 115, y: 170, w: 80, h: 12, props: { kind: "headings", entries: [] } });
  const ref = put({ ...base, id: "", type: "text", x: 15, y: 170, w: 90, h: 0, props: { content: { type: "doc", content: [{ type: "paragraph", attrs: { align: null }, content: [{ type: "text", text: "Voir le {{ref:tab-regs}}, page {{page}} sur {{pages}}." }] }] } } });
  ref.h = layoutTextObject(ref, fonts).height;
  const code = put({ ...base, id: "", type: "code", x: 15, y: 140, w: 85, h: 0, props: { language: "verilog", source: "always @(posedge clk)\n  q <= d; // registre", lineNumbers: true } });
  fitCode(code, fonts);
  const m = put({ ...base, id: "", type: "math", x: 115, y: 142, w: 0, h: 0, props: { tex: String.raw`f_{\mathrm{baud}} = \frac{f_{clk}}{16\,(N+1)}`, display: true } });
  retypeset(m);
  // Composant composite (cartouche)
  const lib = JSON.parse(readFileSync("library/builtin.speclib.json", "utf8")) as Library;
  put(instantiate(doc, lib.components.find(c => c.id === "builtin:titleblock")!, page.id, 105, 260, fonts, { titre: "Référence", auteur: "SPEC", rev: "J10" }));
  // Page modèle : en-tête et pied numéroté (ids déterministes eux aussi).
  const master = addMaster(doc, page, "Modèle");
  master.id = "p_refmaster";
  master.order = master.order.map(oid => { const o = doc.objects[oid]!; delete doc.objects[oid]; o.id = id("o"); o.page = master.id; doc.objects[o.id] = o; return o.id; });
  setMaster(doc, [page.id], master.id);
  relayoutDocument(doc, fonts);
  relayoutConnectors(doc);
  return doc;
}

export interface Outputs { svgText: string; svgPaths: string; pngSha: string; png: Uint8Array; pngSize: [number, number]; pdf: Uint8Array; pdfSha: string }

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

/** Toutes les sorties du document de référence (déterministes). */
export async function referenceOutputs(): Promise<{ doc: SpecDocument; out: Outputs }> {
  const bytes = readFontBytes("media/fonts"), fonts = metricsFromBytes(bytes), outline = outlinesFromBytes(bytes);
  const doc = referenceDocument(fonts), page = doc.pages[0]!;
  // Mode texte : polices remplacées par un repère (le SVG de référence reste lisible et léger ; leur intégration
  // est vérifiée à part).
  const svgText = pageSvg(doc, page, fonts, { textMode: "text", fontData: {}, background: "#FFFFFF" });
  const svgPaths = pageSvg(doc, page, fonts, { textMode: "paths", outline, background: "#FFFFFF" });
  await initPng(readFileSync("../../node_modules/@resvg/resvg-wasm/index_bg.wasm"));
  const png = await svgToPng(svgPaths, 96);
  const pdf = await exportPdf(doc, bytes, { date: new Date(REF_DATE) });
  return { doc, out: { svgText, svgPaths, png: png.png, pngSha: sha(png.pixels), pngSize: [png.width, png.height], pdf, pdfSha: sha(pdf) } };
}
