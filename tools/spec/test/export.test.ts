import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { validateDocument } from "../src/core/model/index.ts";
import { normalizePath, parseTransform } from "../src/core/geometry/paths.ts";
import { tokens, layoutCode, validateCode } from "../src/core/code/code.ts";
import { typeset, retypeset } from "../src/core/math/typeset.ts";
import { selectionSvg, pageSvg } from "../src/export/svg.ts";
import { svgToPng } from "../src/export/png.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";
import { referenceOutputs, type Outputs } from "./reference.ts";
import type { SpecDocument, SpecObject } from "../src/core/model/types.ts";

const REF = "test/references";
let doc: SpecDocument, out: Outputs;
before(async () => { ({ doc, out } = await referenceOutputs()); });

/* ---------- Sorties de référence (critère du jalon J10) ---------- */

test("référence : le document couvre toutes les sortes d'objets et il est valide", () => {
  assert.deepEqual(validateDocument(doc), []);
  const types = new Set(Object.values(doc.objects).map(o => o.type));
  for (const t of ["text", "shape", "block", "connector", "state", "table", "code", "math", "instance", "caption", "toc"]) assert.ok(types.has(t), t);
  assert.ok(doc.pages.some(p => p.kind === "master"), "page modèle");
});

test("référence : SVG texte identique à la sortie de référence", () => {
  assert.equal(out.svgText, readFileSync(`${REF}/reference-text.svg`, "utf8"), "écart : `npm run refs` si le changement de rendu est voulu");
});

test("référence : SVG tracés identique à la sortie de référence", () => {
  assert.equal(out.svgPaths, readFileSync(`${REF}/reference-paths.svg`, "utf8"));
});

test("référence : PNG au pixel près (empreinte des pixels), PDF à l'octet près", () => {
  const ref = JSON.parse(readFileSync(`${REF}/references.json`, "utf8")) as { pngSha256: string; pngSize: [number, number]; pdfSha256: string };
  assert.deepEqual(out.pngSize, ref.pngSize);
  assert.equal(out.pngSha, ref.pngSha256, "pixels différents de reference.png");
  assert.equal(out.pdfSha, ref.pdfSha256, "PDF différent de reference.pdf");
});

/* ---------- SVG ---------- */

test("SVG : unités physiques, aucun élément d'interface, polices embarquées seulement pour les styles utilisés", () => {
  const page = doc.pages[0]!;
  const svg = pageSvg(doc, page, FONTS, { textMode: "text", fontData: { "sans-regular": "AAAA", "sans-bold": "BBBB", "mono-bolditalic": "CCCC" }, background: "#FFFFFF" });
  assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
  assert.ok(!/class="/.test(svg), "aucune classe d'interface (zone de clic, poignées, grille) dans l'export");
  assert.ok(svg.includes("base64,AAAA") && svg.includes("base64,BBBB"), "styles utilisés embarqués");
  assert.ok(!svg.includes("CCCC"), "style inutilisé absent");
  assert.ok(svg.includes(">Référence d&apos;export<") || svg.includes(">Référence d'export<"), "texte conservé");
  assert.ok(!out.svgPaths.includes("<text"), "mode tracés : plus aucun texte");
});

test("SVG d'une sélection : cadré sur l'encombrement des objets, marge comprise", () => {
  const table = Object.values(doc.objects).find(o => o.type === "table")!;
  const svg = selectionSvg(doc, [table.id], FONTS, { textMode: "text", fontData: {} })!;
  const [, x, y, w, h] = /viewBox="([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)"/.exec(svg)!.map(Number);
  assert.equal(x, table.x - 3);
  assert.equal(y, table.y - 3);
  assert.ok(Math.abs(w! - (table.w + 6)) < 1e-3 && Math.abs(h! - (table.h + 6)) < 1e-3);
  assert.ok(svg.includes("Adresse") && !svg.includes("Référence d"), "seulement la sélection");
});

/* ---------- PNG ---------- */

test("PNG : résolution exacte (A4 à 300 dpi = 2480 × 3508 px), fond transparent possible", async () => {
  const hi = await svgToPng(out.svgPaths, 300);
  assert.deepEqual([hi.width, hi.height], [2480, 3508]);
  const svgNoBg = out.svgPaths.replace(/<rect x="0" y="0" width="210" height="297" fill="#FFFFFF"\/>/, "");
  const t = await svgToPng(svgNoBg, 96, null);
  assert.equal(t.pixels[3], 0, "coin haut-gauche transparent");
  const w = await svgToPng(svgNoBg, 96, "#FFFFFF");
  assert.deepEqual([...w.pixels.slice(0, 4)], [255, 255, 255, 255], "fond blanc");
});

/* ---------- PDF ---------- */

test("PDF : signets — une entrée par page, ses titres en dessous ; ouverture sur le panneau des signets", async () => {
  const pdf = await PDFDocument.load(out.pdf);
  const cat = pdf.catalog;
  assert.equal(String(cat.get(PDFName.of("PageMode"))), "/UseOutlines");
  const outlines = cat.lookup(PDFName.of("Outlines"), PDFDict);
  const first = outlines.lookup(PDFName.of("First"), PDFDict);
  assert.equal((first.lookup(PDFName.of("Title")) as PDFHexString).decodeText(), "Référence");
  const kid = first.lookup(PDFName.of("First"), PDFDict);
  assert.equal((kid.lookup(PDFName.of("Title")) as PDFHexString).decodeText(), "Référence d'export");
});

/* ---------- Chemins ---------- */

test("chemins : toutes les commandes SVG réécrites en M/L/C/Z absolues, transformation appliquée", () => {
  const d = normalizePath("M10 10h5v5H10zm2 2q4 0 4 4t4 4c1 1 2 2 3 3s1 1 2 2l1 1", parseTransform("translate(1 2) scale(2)"));
  assert.match(d, /^[MLCZ0-9 .-]+$/);
  assert.ok(d.startsWith("M21 22L31 22L31 32L21 32Z"), d.slice(0, 40));
  assert.equal(normalizePath("M0 0Q10 0 10 10"), "M0 0C6.6667 0 10 3.3333 10 10");
});

/* ---------- Formules ---------- */

test("formules : TeX → tracés M/L/C/Z en mm ; erreur lisible, ancienne formule gardée", () => {
  const r = typeset(String.raw`\sum_{i=0}^{N-1} x_i`, true);
  assert.match(r.d, /^[MLCZ0-9 .\-e]+$/);
  assert.ok(r.w > 5 && r.h > 5 && r.baseline > 0 && r.baseline < r.h);
  assert.throws(() => typeset(String.raw`\frac{1}{`, false), /close brace/i);
  const o = { props: { tex: "x^2", display: false }, w: 0, h: 0 } as unknown as SpecObject;
  retypeset(o);
  const good = (o.props as { render: { d: string } }).render.d;
  o.props = { ...o.props, tex: String.raw`\frac{` };
  retypeset(o);
  assert.ok((o.props as { error?: string }).error);
  assert.equal((o.props as { render: { d: string } }).render.d, good, "rendu précédent conservé");
});

/* ---------- Code ---------- */

test("code : coloration Prism (Verilog, VHDL, C, Python), coupure au caractère, numéros de ligne, validation", () => {
  const v = tokens("always @(posedge clk) q <= 8'hFF; // x", "verilog");
  assert.ok(v.some(t => t.type === "keyword" && t.text === "posedge"));
  assert.ok(v.some(t => t.type === "comment"));
  assert.ok(tokens("signal s : std_logic;", "vhdl").some(t => t.type === "keyword"));
  assert.ok(tokens("int main(void) { return 0; }", "c").some(t => t.type === "keyword"));
  assert.ok(tokens("def f(x): return x", "python").some(t => t.type === "keyword"));
  const long = { props: { language: "plain", source: "x".repeat(200), lineNumbers: true }, w: 60 };
  const l = layoutCode(long, FONTS);
  assert.ok(l.lines > 2, "ligne longue coupée");
  assert.ok(l.fragments.every(f => f.x < 60), "rien ne dépasse du bloc");
  assert.equal(l.fragments.filter(f => f.color === "#9CA3AF").length, 1, "un seul numéro pour une ligne source");
  assert.ok(validateCode({ props: { language: "cobol", source: "" } }, "$").length > 0);
});

void FONT_BYTES;
