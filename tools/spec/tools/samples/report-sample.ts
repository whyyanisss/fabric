// Rapport de démonstration du jalon J11 : page modèle (en-tête, pied numéroté), sommaire, liste des figures,
// légendes numérotées et renvois. `node tools/samples/report-sample.ts` → out/rapport.pdf, .spec.json et un PNG par page.
import { readFileSync, writeFileSync } from "node:fs";
import { createDocument, serializeDocument } from "../../src/core/model/document.ts";
import { insertPage, renamePage } from "../../src/core/model/pageOps.ts";
import { newId } from "../../src/core/model/ids.ts";
import { validateDocument } from "../../src/core/model/validate.ts";
import type { SpecObject } from "../../src/core/model/types.ts";
import { layoutTextObject } from "../../src/core/scene/scene.ts";
import { createBlock } from "../../src/core/blocks/catalog.ts";
import { blockProps } from "../../src/core/blocks/blocks.ts";
import { createConnector, createTransition, relayoutConnectors } from "../../src/core/connectors/connectors.ts";
import { createState } from "../../src/core/fsm/fsm.ts";
import { TABLE_TEMPLATES, createTable } from "../../src/core/tables/tables.ts";
import { addMaster, contentPages, relayoutDocument, setMaster } from "../../src/core/docs/docfields.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { pageSvg } from "../../src/export/svg.ts";
import { initPng, svgToPng } from "../../src/export/png.ts";
import { metricsFromBytes, outlinesFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";

const bytes = readFontBytes("media/fonts"), fonts = metricsFromBytes(bytes), outline = outlinesFromBytes(bytes);
const doc = createDocument("Émetteur UART — dossier de conception");
doc.meta.author = "SPEC";
const [p1] = doc.pages;
renamePage(doc, p1!.id, "Sommaire");
const p2 = insertPage(doc, 1, undefined, "Architecture"), p3 = insertPage(doc, 2, undefined, "Commande");

const put = (page: string, o: Omit<SpecObject, "id" | "page" | "rot" | "locked" | "hidden" | "group" | "style"> & Partial<SpecObject>) => {
  const full = { id: newId("o"), page, rot: 0, locked: false, hidden: false, group: null, style: {}, ...o } as SpecObject;
  if (full.type === "text") full.h = layoutTextObject(full, fonts).height;
  doc.objects[full.id] = full; doc.pages.find(p => p.id === page)!.order.push(full.id);
  return full;
};
type B = Record<string, unknown>;
const t = (s: string, marks?: B[]): B => ({ type: "text", text: s, ...(marks ? { marks } : {}) });
const para = (...c: B[]): B => ({ type: "paragraph", content: c });
const h = (l: number, s: string): B => ({ type: "heading", attrs: { level: l }, content: [t(s)] });
const text = (page: string, y: number, ...blocks: B[]) => put(page, { type: "text", x: 15, y, w: 180, h: 0, props: { content: { type: "doc", content: blocks } } });
const caption = (page: string, y: number, kind: string, label: string, s: string) => put(page, { type: "caption", x: 15, y, w: 180, h: 6, props: { kind, text: s, label } });

// Page 1 : titre, sommaire, liste des figures et des tableaux.
text(p1!.id, 20, h(1, "Émetteur UART"), para(t("Dossier de conception du bloc d'émission série 8N1.")));
text(p1!.id, 45, { type: "heading", attrs: { level: 2 }, content: [t("Sommaire")] });
put(p1!.id, { type: "toc", x: 15, y: 55, w: 180, h: 24, props: { kind: "headings", entries: [] } });
text(p1!.id, 110, { type: "heading", attrs: { level: 2 }, content: [t("Figures et tableaux")] });
put(p1!.id, { type: "toc", x: 15, y: 120, w: 180, h: 12, props: { kind: "figures", entries: [] } });
put(p1!.id, { type: "toc", x: 15, y: 140, w: 180, h: 12, props: { kind: "tables", entries: [] } });

// Page 2 : architecture (schéma + légende + tableau + renvois).
text(p2.id, 20, h(1, "Architecture"), para(t("Le chemin de données est décrit en "), t("{{ref:fig-chemin}}"), t(" ; ses registres sont détaillés dans le "), t("{{ref:tab-regs}}"), t(".")));
const din = put(p2.id, createBlock("input", p2.id, 25, 55, fonts, { doc }));
const r1 = put(p2.id, createBlock("reg", p2.id, 60, 50, fonts, { doc }));
const out = put(p2.id, createBlock("output", p2.id, 100, 55, fonts, { doc }));
const port = (o: SpecObject, n: string) => blockProps(o).ports.find(p => p.name === n)!.id;
put(p2.id, createConnector(doc, newId("o"), p2.id, { obj: din.id, port: port(din, "y") }, { obj: r1.id, port: port(r1, "d") }));
put(p2.id, createConnector(doc, newId("o"), p2.id, { obj: r1.id, port: port(r1, "q") }, { obj: out.id, port: port(out, "a") }));
caption(p2.id, 78, "figure", "fig-chemin", "Chemin de données de l'émetteur");
text(p2.id, 92, h(2, "Registres"));
put(p2.id, createTable(p2.id, 15, 102, TABLE_TEMPLATES.find(x => x.id === "regmap")!.props, fonts));
caption(p2.id, 133, "table", "tab-regs", "Carte des registres");

// Page 3 : machine à états.
text(p3.id, 20, h(1, "Commande"), para(t("La machine d'états ("), t("{{ref:fig-fsm}}"), t(") pilote la ligne "), t("tx", [{ type: "code" }]), t(".")));
const s0 = put(p3.id, createState(doc, p3.id, 50, 70, fonts)), s1 = put(p3.id, createState(doc, p3.id, 110, 70, fonts));
s0.props = { ...s0.props, name: "IDLE" }; s1.props = { ...s1.props, name: "SEND" };
put(p3.id, createTransition(doc, newId("o"), p3.id, s0.id, s1.id, "start"));
put(p3.id, createTransition(doc, newId("o"), p3.id, s1.id, s0.id, "fin"));
caption(p3.id, 95, "figure", "fig-fsm", "Machine à états de l'émetteur");

const m = addMaster(doc, p1!);
setMaster(doc, contentPages(doc).map(p => p.id), m.id);
relayoutDocument(doc, fonts);
relayoutConnectors(doc);

const errors = validateDocument(doc);
if (errors.length) throw new Error(errors.join("\n"));
writeFileSync("out/rapport.spec.json", serializeDocument(doc));
writeFileSync("out/rapport.pdf", await exportPdf(doc, bytes));
await initPng(readFileSync("../../node_modules/@resvg/resvg-wasm/index_bg.wasm"));
for (const [i, p] of contentPages(doc).entries()) {
  const png = await svgToPng(pageSvg(doc, p, fonts, { textMode: "paths", outline, background: "#FFFFFF" }), 80);
  writeFileSync(`out/rapport-p${i + 1}.png`, png.png);
}
console.log("out/rapport.pdf + out/rapport-p1..3.png");
