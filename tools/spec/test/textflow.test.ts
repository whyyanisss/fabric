import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { contentPages, flowObjects, flowPartAt, headings, relayoutDocument } from "../src/core/docs/docfields.ts";
import { embedAt, layoutTextFull, layoutTextObject } from "../src/core/text/textobject.ts";
import { pageScene } from "../src/core/scene/scene.ts";
import { validateRichText, type RtBlock } from "../src/core/text/richtext.ts";
import { PDFDocument } from "pdf-lib";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const NOW = "2026-12-18T10:00:00.000Z";
const para = (s: string): RtBlock => ({ type: "paragraph", content: [{ type: "text", text: s }] });
const head = (s: string, level: 1 | 2 | 3 = 1): RtBlock => ({ type: "heading", attrs: { level }, content: [{ type: "text", text: s }] });
const LOREM = "Un pipeline découpe l'exécution d'une instruction en étages successifs pour augmenter le débit du processeur. ";

/** Document d'une page A4 avec un texte de flux de `n` paragraphes (un titre toutes les 6 lignes de texte). */
function course(n: number, flow = true): { d: SpecDocument; t: SpecObject } {
  const d = createDocument("Cours", NOW), page = d.pages[0]!;
  const blocks: RtBlock[] = [];
  for (let i = 0; i < n; i++) { if (i % 6 === 0) blocks.push(head(`Chapitre ${i / 6 + 1}`)); blocks.push(para(LOREM.repeat(3))); }
  const t: SpecObject = {
    id: newId("o"), page: page.id, type: "text", x: page.margins[3], y: page.margins[0], w: page.size.w - page.margins[1] - page.margins[3], h: 0, rot: 0,
    locked: false, hidden: false, group: null, props: { content: { type: "doc", content: blocks }, ...(flow ? { flow: true } : {}) }, style: {}
  };
  d.objects[t.id] = t; page.order.push(t.id);
  relayoutDocument(d, FONTS);
  return { d, t: d.objects[t.id]! };
}

test("un texte court ne crée aucune page", () => {
  const { d, t } = course(3);
  assert.equal(contentPages(d).length, 1);
  assert.equal(t.props.breaks, undefined);
});

test("un texte long continue sur des pages ajoutées, sans rien perdre ni répéter", () => {
  const { d, t } = course(40);
  const breaks = t.props.breaks as [number, number][];
  assert.ok(breaks.length >= 2);
  const pages = contentPages(d);
  assert.equal(pages.length, 1 + breaks.length);
  const full = layoutTextFull(t, FONTS).lines.map(l => l.text);
  const parts = [t, ...pages.slice(1).flatMap(p => flowObjects(d, p))].map(o => layoutTextObject(o, FONTS).lines.map(l => l.text));
  assert.deepEqual(parts.flat(), full);
  // Chaque partie tient dans la zone utile de sa page.
  const page = d.pages[0]!, usable = page.size.h - page.margins[0] - page.margins[2];
  assert.ok(t.y + t.h <= page.size.h - page.margins[2] + 1e-6);
  for (const o of parts.slice(1).map((_, i) => flowObjects(d, pages[i + 1]!)[0]!)) assert.ok(layoutTextObject(o, FONTS).height <= usable + 1e-6);
});

test("la scène de chaque page dessine sa partie, en haut de la zone utile", () => {
  const { d } = course(40);
  const pages = contentPages(d);
  const second = pageScene(d, pages[1]!, FONTS);
  assert.equal(second.length, 1);
  assert.equal(second[0]!.y, pages[1]!.margins[0]);
});

test("un titre n'est jamais seul en bas de page", () => {
  for (const n of [30, 33, 36, 40, 44, 47]) {
    const { d, t } = course(n);
    const lines = layoutTextFull(t, FONTS).lines, breaks = t.props.breaks as [number, number][];
    for (const [y] of breaks) {
      const prev = lines.filter(l => l.top < y).at(-1)!;
      assert.ok(!prev.head, `n=${n} : titre « ${prev.text} » en bas de page`);
    }
    assert.ok(contentPages(d).length > 1);
  }
});

test("les titres du texte de flux sont sur la bonne page", () => {
  const { d, t } = course(40);
  const lines = layoutTextFull(t, FONTS).lines, breaks = t.props.breaks as [number, number][];
  const pageOf = (top: number) => 1 + breaks.filter(b => b[0] <= top + 1e-6).length;
  const expected = lines.filter(l => l.head).map(l => pageOf(l.top));
  assert.deepEqual(headings(d).map(h => h.page), expected);
});

test("désactiver le flux retire les pages de suite vides", () => {
  const { d, t } = course(40);
  assert.ok(contentPages(d).length > 1);
  t.props = { content: t.props.content };
  relayoutDocument(d, FONTS);
  assert.equal(contentPages(d).length, 1);
  assert.equal(t.props.breaks, undefined);
});

test("le document reste valide, avec ses pages de suite", () => {
  const { d } = course(40);
  assert.deepEqual(validateDocument(d), []);
});

test("le PDF a une page par partie", async () => {
  const { d } = course(40);
  const pdf = await PDFDocument.load(await exportPdf(d, FONT_BYTES));
  assert.equal(pdf.getPageCount(), contentPages(d).length);
});

test("flowPartAt : un point dans une page de suite désigne le texte d'origine et sa partie", () => {
  const { d, t } = course(40);
  const pages = contentPages(d), br = t.props.breaks as [number, number][];
  const p2 = pages[1]!;
  const hit = flowPartAt(d, p2.id, t.x + 10, p2.margins[0] + 5, FONTS)!;
  assert.equal(hit.src.id, t.id);
  assert.equal(hit.part, 1);
  assert.equal(hit.from, br[0]![0]);
  assert.equal(flowPartAt(d, p2.id, t.x + 10, p2.size.h - 1, FONTS), null, "sous la partie : rien");
  assert.equal(flowPartAt(d, d.pages[0]!.id, t.x + 10, t.y + 5, FONTS), null, "la première page n'est pas une suite");
});

/* ---------- Tableaux ancrés dans le texte ---------- */

import { blankTable, createTable } from "../src/core/tables/tables.ts";

/** Texte de cours dont un tableau est ancré après le bloc `at` ; renvoie le tableau. */
function withTable(n: number, at: number, rows = 4): { d: SpecDocument; t: SpecObject; tbl: SpecObject } {
  const { d, t } = course(n);
  const tbl = createTable(d.pages[0]!.id, 0, 0, blankTable(rows, 3, 120), FONTS);
  d.objects[tbl.id] = tbl; d.pages[0]!.order.push(tbl.id);
  const blocks = [...(t.props.content as { content: RtBlock[] }).content];
  blocks.splice(at, 0, { type: "embed", attrs: { ref: tbl.id, h: 0 } });
  t.props = { ...t.props, content: { type: "doc", content: blocks } };
  relayoutDocument(d, FONTS);
  return { d, t: d.objects[t.id]!, tbl: d.objects[tbl.id]! };
}

test("un tableau ancré réserve sa place : le texte qui suit commence dessous", () => {
  const { t, tbl } = withTable(3, 2);
  const full = layoutTextFull(t, FONTS), emb = full.lines.find(l => l.ref === tbl.id)!;
  assert.ok(Math.abs(emb.height - tbl.h) < 1e-3, "hauteur réservée = hauteur du tableau");
  assert.ok(Math.abs(tbl.y - (t.y + emb.top)) < 1e-3 && tbl.x === t.x);
  const next = full.lines.find(l => l.top > emb.top)!;
  assert.ok(next.top >= emb.top + emb.height - 1e-6, "pas de recouvrement");
});

test("le tableau suit le texte : plus de texte avant, il descend", () => {
  const { d, t, tbl } = withTable(3, 2);
  const y0 = tbl.y;
  const blocks = (t.props.content as { content: RtBlock[] }).content;
  t.props = { ...t.props, content: { type: "doc", content: [para(LOREM.repeat(6)), ...blocks] } };
  relayoutDocument(d, FONTS);
  assert.ok(tbl.y > y0 + 5);
});

test("un tableau qui ne tient pas en bas de page passe sur la page suivante, avec la suite du texte", () => {
  const { d, t, tbl } = withTable(30, 14, 12);
  const pages = contentPages(d), br = t.props.breaks as [number, number][];
  assert.ok(br.length >= 1);
  const i = pages.findIndex(p => p.id === tbl.page), part = i;
  assert.ok(i >= 0);
  const page = pages[i]!;
  assert.ok(tbl.y + tbl.h <= page.size.h - page.margins[2] + 1e-6, "dans la zone utile");
  if (part > 0) assert.ok(tbl.y >= page.margins[0] - 1e-6);
  assert.ok(page.order.includes(tbl.id) && pages.filter(p => p.order.includes(tbl.id)).length === 1, "sur une seule page");
});

test("le tableau supprimé, son repère disparaît ; le tableau agrandi, la place suit", () => {
  const { d, t, tbl } = withTable(3, 2);
  const h0 = t.h;
  tbl.props = { ...tbl.props, cells: [...(tbl.props.cells as unknown[]), ...(tbl.props.cells as unknown[])] };
  relayoutDocument(d, FONTS);
  assert.ok(t.h > h0 + 5, "le texte s'allonge avec le tableau");
  delete d.objects[tbl.id];
  d.pages[0]!.order = d.pages[0]!.order.filter(i => i !== tbl.id);
  relayoutDocument(d, FONTS);
  assert.equal((t.props.content as { content: { type: string }[] }).content.some(b => b.type === "embed"), false);
});

test("un tableau ancré ne se coupe pas de lui-même", () => {
  const { d, tbl } = withTable(3, 2, 80);
  tbl.props = { ...tbl.props, split: true };
  relayoutDocument(d, FONTS);
  assert.equal(tbl.props.breaks, undefined);
});

test("n'importe quel objet s'ancre : image décalée, hauteur réservée, suit le texte", () => {
  const { d, t } = course(3);
  const page = d.pages[0]!;
  const img: SpecObject = { id: newId("o"), page: page.id, type: "image", x: t.x + 20, y: 0, w: 50, h: 30, rot: 0, locked: false, hidden: false, group: null, props: { asset: "a1" }, style: {} };
  d.objects[img.id] = img; page.order.push(img.id);
  d.assets.a1 = { id: "a1", mime: "image/png", path: "x.assets/a1.png" };
  const blocks = [...(t.props.content as { content: RtBlock[] }).content];
  blocks.splice(1, 0, { type: "embed", attrs: { ref: img.id, h: img.h, dx: 20, kind: "Image" } });
  t.props = { ...t.props, content: { type: "doc", content: blocks } };
  relayoutDocument(d, FONTS);
  const emb = layoutTextFull(t, FONTS).lines.find(l => l.ref === img.id)!;
  assert.ok(Math.abs(img.x - (t.x + 20)) < 1e-6, "décalage horizontal gardé");
  assert.ok(Math.abs(img.y - (t.y + emb.top)) < 1e-3);
  assert.ok(Math.abs(emb.height - 30) < 1e-3);
  assert.deepEqual(validateDocument(d), []);
});

test("le repère garde sa hauteur quand l'objet change, et valide ses attributs", () => {
  assert.deepEqual(validateRichText({ type: "doc", content: [{ type: "embed", attrs: { ref: "o_1", h: 5, dx: 3, kind: "Image" } }] }), []);
  assert.ok(validateRichText({ type: "doc", content: [{ type: "embed", attrs: { ref: "o_1", h: 5, dx: "x" } }] }).length > 0);
});

test("un objet ancré se vise à travers la zone de clic de son texte, posé avant ou après lui", () => {
  const d = createDocument("Visée"), page = d.pages[0]!.id;
  const base = { page, rot: 0, locked: false, hidden: false, group: null, style: {} };
  d.objects.o_tab = { ...base, id: "o_tab", type: "table", x: 20, y: 30, w: 60, h: 18, props: {} };
  d.objects.o_txt = { ...base, id: "o_txt", type: "text", x: 20, y: 20, w: 170, h: 50, props: { content: { type: "doc", content: [{ type: "embed", attrs: { ref: "o_tab", h: 18 } }] } } };
  assert.equal(embedAt(d, "o_txt", 40, 35), "o_tab");
  assert.equal(embedAt(d, "o_txt", 40, 25), null);
  assert.equal(embedAt(d, "o_tab", 40, 35), null);
  assert.equal(embedAt(d, null, 40, 35), null);
});
