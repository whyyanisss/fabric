import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFDict, degrees } from "pdf-lib";
import { createDocument, newId, validateDocument, type SpecObject } from "../src/core/model/index.ts";
import { blockAt, fontFromName, fromSymbol, installedFamily, pdfBlocks, type PdfFont, type PdfPiece } from "../src/core/images/pdfPage.ts";
import { layoutTextObject, objectItem } from "../src/core/scene/scene.ts";
import { plainText, type RtInline } from "../src/core/text/index.ts";
import { pageSvg } from "../src/export/svg.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const serif: PdfFont = { family: "Times New Roman", bold: false, italic: false, mono: false };
const code: PdfFont = { family: "Courier New", bold: false, italic: false, mono: true };
const at = (text: string, x: number, base: number, w: number, size = 4, font = serif): PdfPiece => ({ text, x, base, w, size, font });
const text = (b: { content: unknown }) => plainText({ type: "doc", content: [{ type: "paragraph", content: b.content }] } as never);
const marksOf = (b: { content: RtInline[] }) => b.content.map(n => (n.type === "text" ? n.marks : undefined));

test("PDF repris : les lignes pleines font un paragraphe, une question en commence un autre", () => {
  const b = pdfBlocks([
    at("Exercice 1 :", 25, 40, 20, 5, { ...serif, bold: true }),
    at("La fonction calcule le nombre d'éléments d'une liste dont", 25, 50, 150),
    at("un élément est une structure appelée chain, composée de deux", 25, 54.7, 150),
    at("pointeurs.", 25, 59.4, 18),
    at("a) Écrire la fonction.", 25, 64.1, 60),
    at("b) La dérouler.", 25, 68.8, 40)
  ], 210);
  assert.deepEqual(b.map(text), ["Exercice 1 :", "La fonction calcule le nombre d'éléments d'une liste dont un élément est une structure appelée chain, composée de deux pointeurs.", "a) Écrire la fonction.", "b) La dérouler."]);
  assert.deepEqual(marksOf(b[0]!)[0], [{ type: "strong" }]);
  assert.equal(b[1]!.erase.length, 3);
  assert.ok(Math.abs(b[1]!.lead - 4.7 / 4) < 1e-9);
  assert.equal(blockAt(b, 60, 54), b[1]);
  assert.equal(blockAt(b, 60, 200), undefined);
});

test("PDF repris : indices, exposants, espaces, colonnes et titre centré", () => {
  const b = pdfBlocks([
    at("fréquence C", 25, 50, 20), at("1", 45, 50.5, 1.2, 2.5), at("de 10", 47.4, 50, 9), at("-3", 56.4, 48.6, 2, 2.5), at("s", 59.2, 50, 1.5),
    at("Autre colonne", 120, 50, 30), at("Travaux dirigés", 90, 30, 30)
  ], 210);
  assert.deepEqual(b.map(text), ["Travaux dirigés", "fréquence C1 de 10-3 s", "Autre colonne"]);
  assert.deepEqual(marksOf(b[1]!).map(m => m?.[0]?.type ?? ""), ["", "sub", "", "sup", ""]);
  assert.equal(b[0]!.align, "center");
});

test("PDF repris : un listing garde ses lignes et son retrait", () => {
  const w = 0.6 * 3, line = (t: string, col: number, base: number) => at(t, 30 + col * w, base, t.length * w, 3, code);
  const b = pdfBlocks([line("while (pt) {", 0, 50), line("i ++;", 3, 53.5), line("}", 0, 57)], 210);
  assert.equal(b.length, 1);
  assert.deepEqual(b[0]!.content.map(n => (n.type === "text" ? n.text : "|")).join(""), "while (pt) {|   i ++;|}");
});

test("PDF repris : polices reconnues par leur nom", () => {
  assert.deepEqual(fontFromName("BCDEEE+Calibri-BoldItalic"), { family: "Calibri", bold: true, italic: true, mono: false });
  assert.equal(fontFromName("HMGUQA+LiberationSans-Bold").family, "Arial");
  assert.equal(fontFromName("TimesNewRomanPS-BoldMT").family, "Times New Roman");
  assert.deepEqual(fontFromName("ABCDEF+CMBX12"), { family: "Times New Roman", bold: true, italic: false, mono: false });
  assert.deepEqual(fontFromName("ABCDEF+CMTT10"), { family: "Courier New", bold: false, italic: false, mono: true });
  const f = fontFromName("ABCDEF+SegoeUI-Semibold");
  assert.equal(installedFamily(f, false, ["Segoe UI", "Arial"]), "Segoe UI");
  assert.equal(installedFamily(fontFromName("Garamond"), true, ["Arial", "Times New Roman"]), "Times New Roman");
  assert.equal(installedFamily(f, false, []), null);
  assert.equal(fromSymbol("f\uf044"), "ϕΔ");
});

test("zone de texte : interligne propre", () => {
  const o = { id: "o", page: "p", type: "text", x: 0, y: 0, w: 30, h: 0, rot: 0, locked: false, hidden: false, group: null,
    props: { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Un texte assez long pour passer à la ligne" }] }] } }, style: { lineHeight: 1.1 } } as SpecObject;
  const l = layoutTextObject(o, FONTS).lines, step = l[1]!.baseline - l[0]!.baseline;
  assert.ok(Math.abs(step - 10.5 * 25.4 / 72 * 1.1) < 0.01);
});

async function docFromPdf(rotate: number) {
  const src = await PDFDocument.create(), sp = src.addPage([400, 300]);
  sp.drawText("Sujet du TD");
  sp.setRotation(degrees(rotate));
  const bytes = await src.save(), d = createDocument("TD"), page = d.pages[0]!;
  d.assets.a_pdf = { id: "a_pdf", mime: "application/pdf", path: "td.assets/a.pdf" };
  d.assets.a_png = { id: "a_png", mime: "image/png", path: "td.assets/a.png" };
  const o: SpecObject = { id: newId("o"), page: page.id, type: "image", x: 0, y: 0, w: 210, h: 297, rot: 0, locked: true, hidden: false, group: null,
    props: { asset: "a_png", pdf: { asset: "a_pdf", page: 1 }, erased: [{ x: 0.1, y: 0.1, w: 0.5, h: 0.02, fill: "#FFFFFF" }] }, style: {} };
  d.objects[o.id] = o;
  page.order.push(o.id);
  return { d, o, bytes };
}

test("PDF repris : l'export reprend la page d'origine, tournée ou non ; annotée, son image", async () => {
  for (const rotate of [0, 90, 180, 270]) {
    const { d, bytes } = await docFromPdf(rotate);
    assert.deepEqual(validateDocument(d), []);
    const asked: string[] = [];
    const out = await PDFDocument.load(await exportPdf(d, FONT_BYTES, { asset: id => { asked.push(id); return id === "a_pdf" ? { bytes, mime: "application/pdf" } : null; } }));
    const xo = out.getPages()[0]!.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    assert.equal(xo.keys().length, 1);
    assert.deepEqual(asked, ["a_pdf"], "l'image de la page n'est pas lue");
  }
  const { d, bytes } = await docFromPdf(0), src = await PDFDocument.load(bytes), p = src.getPages()[0]!;
  p.node.addAnnot(src.context.register(src.context.obj({ Type: "Annot", Subtype: "Highlight", Rect: [0, 0, 10, 10] })));
  const noted = await src.save(), asked: string[] = [];
  await exportPdf(d, FONT_BYTES, { asset: id => { asked.push(id); return id === "a_pdf" ? { bytes: noted, mime: "application/pdf" } : null; } });
  assert.ok(asked.includes("a_png"));
});

test("PDF repris : une zone effacée est peinte sur la page, coupée au recadrage", async () => {
  const { d, o } = await docFromPdf(0);
  assert.match(pageSvg(d, d.pages[0]!, FONTS, { textMode: "text", assetHref: () => "data:," }), /<image[\s\S]*M21 29\.7L126 29\.7/);
  o.props = { ...o.props, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } };
  o.w = 105;
  assert.match(objectItem(o, FONTS)!.paths[0]!.d, /^M0 29\.7L21 29\.7/);
  o.props = { ...o.props, erased: [{ x: 0 }], pdf: { asset: "absent", page: 0 } };
  assert.equal(validateDocument(d).length, 2);
});
