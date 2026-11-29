import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFArray, PDFDict } from "pdf-lib";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { contentPages, flowObjects, headings, relayoutDocument, tocProps, tocTargets } from "../src/core/docs/docfields.ts";
import { blankTable, computeBreaks, createTable, deleteRow, layoutTable, tableProps, type TableProps } from "../src/core/tables/tables.ts";
import { pageScene } from "../src/core/scene/scene.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";
const put = (d: SpecDocument, pageIdx: number, o: Partial<SpecObject> & { type: string; props: Record<string, unknown> }): SpecObject => {
  const page = d.pages[pageIdx]!;
  const full = { id: newId("o"), page: page.id, x: 15, y: 20, w: 100, h: 10, rot: 0, locked: false, hidden: false, group: null, style: {}, ...o } as SpecObject;
  d.objects[full.id] = full; page.order.push(full.id);
  return full;
};
const text = (s: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s }] }] });

/** Tableau de 80 lignes (1 ligne d'en-tête) posé à 200 mm du haut d'une A4. */
function longTable(split = true): { d: SpecDocument; t: SpecObject } {
  const d = createDocument("Registres", NOW);
  const p = blankTable(80, 3, 150);
  p.cells = p.cells.map((row, r) => row.map((c, k) => ({ ...c, text: text(r === 0 ? `Col ${k}` : `R${r}C${k}`) as never })));
  const t = createTable(d.pages[0]!.id, 15, 200, { ...p, headerRows: 1, ...(split ? { split: true } : {}) }, FONTS);
  d.objects[t.id] = t; d.pages[0]!.order.push(t.id);
  relayoutDocument(d, FONTS);
  return { d, t: d.objects[t.id]! };
}

test("tableau sur plusieurs pages : coupé à la marge du bas, pages ajoutées, en-tête répété", () => {
  const { d, t } = longTable();
  const p = tableProps(t), b = p.breaks!;
  assert.ok(b.length >= 2, "au moins trois parties");
  const pages = contentPages(d);
  assert.equal(pages.length, 1 + b.length, "une page par suite");
  assert.equal(pages[1]!.name, "Page 1 (suite)");
  // Première partie : tient au-dessus de la marge du bas ; l'objet a sa hauteur.
  const page = d.pages[0]!;
  assert.ok(t.y + t.h <= page.size.h - page.margins[2] + 1e-6);
  assert.equal(t.h, Math.round(layoutTable(t, FONTS).ys[b[0]!]! * 1e4) / 1e4);
  // Suites : en haut de la zone utile, en-tête répété, toutes les lignes une seule fois.
  let seen = b[0]! - 1;
  pages.slice(1).forEach((pg, i) => {
    const [f] = flowObjects(d, pg);
    assert.ok(f, `suite sur la page ${i + 2}`);
    assert.equal(f!.y, pg.margins[0]);
    const fp = tableProps(f!);
    assert.equal(fp.headerRows, 1);
    assert.equal(JSON.stringify(fp.cells[0]), JSON.stringify(p.cells[0]), "en-tête répété");
    seen += fp.cells.length - 1;
    const h = layoutTable(f!, FONTS).height;
    assert.ok(pg.margins[0] + h <= pg.size.h - pg.margins[2] + 1e-6, "la suite tient dans la page");
    assert.ok(pageScene(d, pg, FONTS).length >= 1);
  });
  assert.equal(seen, 79, "chaque ligne de données apparaît exactement une fois");
  assert.deepEqual(validateDocument(d), []);
});

test("suite désactivée ou tableau raccourci : coupures retirées, hauteur entière", () => {
  const { d, t } = longTable();
  t.props = { ...t.props, split: undefined } as never;
  delete (t.props as Record<string, unknown>).split;
  relayoutDocument(d, FONTS);
  assert.equal(tableProps(d.objects[t.id]!).breaks, undefined);
  assert.equal(d.objects[t.id]!.h, Math.round(layoutTable(t, FONTS).height * 1e4) / 1e4);
  // Raccourci : il tient de nouveau sur sa page.
  const { d: d2, t: t2 } = longTable();
  let p = tableProps(t2);
  while (p.cells.length > 5) p = deleteRow(p, p.cells.length - 1);
  t2.props = p as never;
  relayoutDocument(d2, FONTS);
  assert.equal(tableProps(d2.objects[t2.id]!).breaks, undefined);
  for (const pg of contentPages(d2)) assert.equal(flowObjects(d2, pg).length, 0);
});

test("coupures : jamais dans l'en-tête ni à travers une fusion verticale", () => {
  const p = { ...blankTable(12, 2, 80), headerRows: 2, merges: [{ r: 4, c: 0, rs: 4, cs: 1 }] } as TableProps;
  const l = layoutTable({ props: p as never, style: {} }, FONTS);
  for (let h = 15; h < 80; h += 3) {
    const b = computeBreaks(p, l, () => h);
    for (const r of b) {
      assert.ok(r > 2, "pas dans l'en-tête");
      assert.ok(!(r > 4 && r < 8), `pas à travers la fusion (coupure ${r}, hauteur ${h})`);
    }
  }
});

test("sommaire : le titre posé au-dessus n'y figure pas ; liens cliquables vers les titres dans le PDF", async () => {
  const d = createDocument("Doc", NOW);
  const { insertPage } = await import("../src/core/model/index.ts");
  insertPage(d, 1);
  const heading = (s: string, l = 1) => ({ type: "doc", content: [{ type: "heading", attrs: { level: l }, content: [{ type: "text", text: s }] }] });
  put(d, 0, { type: "text", x: 15, y: 20, w: 180, h: 8, props: { content: heading("Sommaire", 2) } });
  const toc = put(d, 0, { type: "toc", x: 15, y: 30, w: 180, h: 12, props: { kind: "headings", entries: [] } });
  put(d, 1, { type: "text", x: 15, y: 40, w: 180, h: 8, props: { content: heading("Architecture") } });
  put(d, 1, { type: "text", x: 15, y: 120, w: 180, h: 8, props: { content: heading("Registres", 2) } });
  relayoutDocument(d, FONTS);
  assert.deepEqual(tocProps(toc).entries.map(e => e.text), ["Architecture", "Registres"]);
  assert.deepEqual(headings(d).map(h => h.text), ["Architecture", "Registres"]);
  assert.deepEqual(tocTargets(d, toc), [{ page: 2, y: 40 }, { page: 2, y: 120 }]);
  const pdf = await PDFDocument.load(await exportPdf(d, FONT_BYTES));
  const annots = pdf.getPages()[0]!.node.lookup(PDFName.of("Annots"), PDFArray);
  assert.equal(annots.size(), 2);
  const first = annots.lookup(0, PDFDict);
  assert.equal(first.lookup(PDFName.of("Subtype"))!.toString(), "/Link");
  const dest = first.lookup(PDFName.of("Dest"), PDFArray);
  assert.equal(dest.get(0).toString(), pdf.getPages()[1]!.ref.toString(), "mène à la page 2");
});

test("pages de suite : insérées juste après la page du tableau, jamais sur une page existante ; retirées si inutiles", async () => {
  const { insertPage } = await import("../src/core/model/index.ts");
  const d = createDocument("Doc", NOW);
  insertPage(d, 1, undefined, "Annexe");
  put(d, 1, { type: "text", x: 15, y: 20, w: 100, h: 8, props: { content: text("contenu de l'annexe") } });
  const p = blankTable(70, 2, 100);
  const t = createTable(d.pages[0]!.id, 15, 150, { ...p, split: true }, FONTS);
  d.objects[t.id] = t; d.pages[0]!.order.push(t.id);
  relayoutDocument(d, FONTS);
  const names = contentPages(d).map(pg => pg.name);
  assert.equal(names.at(-1), "Annexe", "l'annexe reste après les suites");
  assert.ok(names.slice(1, -1).every(n => n === "Page 1 (suite)"));
  assert.equal(flowObjects(d, contentPages(d).at(-1)!).length, 0, "rien dessiné sur l'annexe");
  // Suite désactivée : pages de suite vides retirées.
  const { split: _s, ...rest } = d.objects[t.id]!.props;
  d.objects[t.id]!.props = rest;
  relayoutDocument(d, FONTS);
  assert.deepEqual(contentPages(d).map(pg => pg.name), ["Page 1", "Annexe"]);
  assert.deepEqual(validateDocument(d), []);
});
