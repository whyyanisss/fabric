import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import { createDocument, newId, type SpecDocument } from "../src/core/model/index.ts";
import { pageScene, toPage } from "../src/core/scene/scene.ts";
import { layoutRichText } from "../src/core/text/layout.ts";
import { SAMPLE_TEXT } from "../src/core/text/sample.ts";
import { exportPdf, MM_PT } from "../src/export/pdf.ts";
import { FONT_BYTES, FONTS } from "./fonts.ts";

const DATE = new Date("2026-11-27T10:00:00Z");

function sampleDoc(): SpecDocument {
  const doc = createDocument("Essai", DATE.toISOString());
  const p = doc.pages[0]!;
  const add = (x: number, y: number, w: number, hidden = false) => {
    const id = newId("o");
    doc.objects[id] = { id, page: p.id, type: "text", x, y, w, h: 0, rot: 0, locked: false, hidden, group: null, props: { content: SAMPLE_TEXT }, style: {} };
    p.order.push(id);
    return id;
  };
  add(15, 15, 120);
  add(15, 200, 50, true);
  doc.pages.push({ ...p, id: "p_paysage", name: "Paysage", format: "A3", orientation: "landscape", size: { w: 420, h: 297 }, order: [] });
  return doc;
}

test("scène : éléments dans leur repère, position portée par l'élément, objets masqués exclus", () => {
  const doc = sampleDoc();
  const items = pageScene(doc, doc.pages[0]!, FONTS);
  assert.equal(items.length, 1);
  const local = layoutRichText(SAMPLE_TEXT, 120, FONTS);
  assert.deepEqual(items[0]!.fragments, local.fragments);
  assert.deepEqual([items[0]!.x, items[0]!.y, items[0]!.h], [15, 15, local.height]);
  assert.deepEqual(toPage(items[0]!, 0, 0), { x: 15, y: 15 });
});

test("PDF : pages aux dimensions exactes, polices en sous-ensemble, métadonnées", async () => {
  const bytes = await exportPdf(sampleDoc(), FONT_BYTES, { date: DATE });
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 2);
  const [a4, a3] = pdf.getPages();
  assert.ok(Math.abs(a4!.getWidth() - 210 * MM_PT) < 1e-6 && Math.abs(a4!.getHeight() - 297 * MM_PT) < 1e-6);
  assert.ok(Math.abs(a3!.getWidth() - 420 * MM_PT) < 1e-6 && Math.abs(a3!.getHeight() - 297 * MM_PT) < 1e-6);
  assert.equal(pdf.getTitle(), "Essai");
  assert.match(pdf.getCreator() ?? "", /SPEC/);

  // Polices embarquées (sous-ensembles : taille totale réduite) avec table ToUnicode (texte sélectionnable).
  const fonts = pdf.context.enumerateIndirectObjects()
    .map(([, o]) => o)
    .filter((o): o is PDFDict => o instanceof PDFDict && o.get(PDFName.of("Type"))?.toString() === "/Font" && o.get(PDFName.of("Subtype"))?.toString() === "/Type0");
  assert.ok(fonts.length >= 4, `polices utilisées : ${fonts.length}`);
  for (const f of fonts) {
    // pdf-lib nomme ses sous-ensembles « IBMPlexSans-SmBld-2804 » (pas de préfixe « ABCDEF+ ») : sans effet sur les lecteurs.
    assert.match(f.get(PDFName.of("BaseFont"))!.toString(), /^\/(GoogleSans|IBMPlexMono)/);
    assert.ok(f.get(PDFName.of("ToUnicode")), "ToUnicode présent");
  }
  assert.ok(bytes.length < 120_000, `taille ${bytes.length} octets`);
});

test("PDF reproductible : même document et même date → mêmes octets", async () => {
  const doc = sampleDoc();
  const a = await exportPdf(doc, FONT_BYTES, { date: DATE });
  const b = await exportPdf(doc, FONT_BYTES, { date: DATE });
  assert.deepEqual(a, b);
});

/** Extraction du texte du PDF par un outil indépendant (Poppler), si installé. */
function pdftotext(): string | null {
  // `pdftotext -v` sort avec un code non nul selon les versions : seule l'absence du programme compte.
  const r = spawnSync("pdftotext", ["-v"], { stdio: "ignore" });
  return r.error ? null : "pdftotext";
}

test("PDF : le texte extrait suit exactement les lignes du moteur", { skip: pdftotext() ? false : "pdftotext (Poppler) absent" }, async () => {
  const doc = createDocument("Lignes", DATE.toISOString());
  const p = doc.pages[0]!;
  const id = newId("o");
  doc.objects[id] = { id, page: p.id, type: "text", x: 15, y: 15, w: 120, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { content: SAMPLE_TEXT }, style: {} };
  p.order.push(id);
  const dir = mkdtempSync(join(tmpdir(), "spec-pdf-"));
  try {
    const file = join(dir, "t.pdf");
    writeFileSync(file, await exportPdf(doc, FONT_BYTES, { date: DATE }));
    const raw = execFileSync("pdftotext", ["-enc", "UTF-8", "-raw", file, "-"], { encoding: "utf8" });
    const pdfLines = raw.split(/\r?\n/).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
    const engine = layoutRichText(SAMPLE_TEXT, 120, FONTS).lines.map(l => l.text.replace(/\s+/g, " ").trim()).filter(Boolean);
    // Les marqueurs de liste sont dessinés après le contenu de leur élément : l'extraction « brute » les rend
    // sur des lignes à part, qu'on retire avant de comparer.
    const isMarker = (s: string) => /^(•|–|·|\d+\.)$/.test(s);
    assert.deepEqual(pdfLines.filter(s => !isMarker(s)), engine);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("plage de pages : seules les pages voulues, avec leurs signets", async () => {
  const doc = sampleDoc();
  const pdf = await PDFDocument.load(await exportPdf(doc, FONT_BYTES, { date: DATE, pages: [2] }));
  assert.equal(pdf.getPageCount(), 1);
  assert.equal(Math.round(pdf.getPage(0).getWidth() / MM_PT), 420);
  assert.equal(String(pdf.catalog.lookup(PDFName.of("Outlines"), PDFDict).get(PDFName.of("Count"))), "1");
});
