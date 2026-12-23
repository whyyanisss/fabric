import { test } from "node:test";
import assert from "node:assert/strict";
import { fromTex, pdfBlocks, tightCode, type PdfFont, type PdfPiece } from "../src/core/images/pdfPage.ts";
import { footMargin, inkColors, inkMap, markUnderlines, splitPage, type Ink } from "../src/core/images/pdfSplit.ts";

const font: PdfFont = { family: "Arial", bold: false, italic: false, mono: false };
const at = (text: string, x: number, base: number, w: number): PdfPiece => ({ text, x, base, w, size: 4, font });
/** Page de 200 × 200 mm, carreaux de 0,25 mm. */
const blank = (): Ink => ({ w: 800, h: 800, cell: 0.25, on: new Uint8Array(800 * 800) });
const fill = (k: Ink, x: number, y: number, w: number, h: number) => { for (let j = y * 4; j < (y + h) * 4; j++) for (let i = x * 4; i < (x + w) * 4; i++) k.on[j * k.w + i] = 1; };
const box = (k: Ink, x: number, y: number, w: number, h: number) => { fill(k, x, y, w, 0.25); fill(k, x, y + h, w, 0.25); fill(k, x, y, 0.25, h); fill(k, x + w, y, 0.25, h); };

test("PDF en objets : un texte, un schéma et sa légende", () => {
  const k = blank();
  box(k, 60, 80, 40, 30);
  const pieces = [at("Le schéma ci-dessous représente un amplificateur.", 20, 50, 90), at("VDD", 75, 96, 8), at("Vout", 101, 96, 8), at("a) Calculer le gain.", 20, 130, 40)];
  for (const p of pieces) fill(k, p.x, p.base - 3, p.w, 3);
  const { texts, figures } = splitPage(pdfBlocks(pieces, 200), k);
  assert.deepEqual(texts.map(t => t.lines.join(" ")), ["Le schéma ci-dessous représente un amplificateur.", "a) Calculer le gain."]);
  assert.equal(figures.length, 1);
  assert.ok(figures[0]!.x < 60 && figures[0]!.x + figures[0]!.w > 109, "la légende à côté en fait partie");
  assert.deepEqual([figures[0]!.frame, figures[0]!.texts], [false, []]);
});

test("PDF en objets : sur un aplat ou sous un filet, le texte reste du texte", () => {
  const k = blank();
  fill(k, 20, 40, 100, 30);
  fill(k, 20, 20, 160, 0.25);
  const { texts, figures } = splitPage(pdfBlocks([at("Solution", 25, 50, 16), at("Master SESI", 20, 18, 20)], 200), k);
  assert.equal(texts.length, 2);
  assert.equal(figures.length, 2);
  assert.deepEqual(figures.map(f => f.texts.length).sort(), [0, 1], "le texte est effacé de l'aplat");
});

test("PDF en objets : le cadre de la page passe dessous, verrouillé, sans les autres figures", () => {
  const k = blank();
  box(k, 5, 5, 190, 190);
  box(k, 60, 80, 40, 30);
  const { figures } = splitPage([], k);
  assert.deepEqual(figures.map(f => [f.frame, f.over]), [[true, [1]], [false, []]]);
});

test("PDF en objets : souligné, couleurs, ligatures LaTeX", () => {
  const k = blank();
  fill(k, 20, 50.5, 30, 0.25);
  fill(k, 5, 80.5, 190, 0.25);
  assert.deepEqual(markUnderlines([at("Exercice", 20, 50, 30), at("cellule", 20, 80, 30)], k).map(p => !!p.underline), [true, false]);
  const px = new Uint8ClampedArray(20 * 20 * 4).fill(255);
  for (let i = 0; i < 40; i++) px.set([200, 0, 0, 255], i * 4);
  assert.deepEqual(inkColors(px, 20, 0, 0, 20, 20), { paper: "#FFFFFF", ink: "#C80000" });
  assert.equal(inkMap(px, 20, 20, 20, 1).on.reduce((a, v) => a + v, 0), 40);
  assert.equal(fromTex("syst\u00e8me de \x1cchiers"), "syst\u00e8me de fichiers");
});

test("PDF en objets : le pied de page tient dans la marge", () => {
  const b = (y: number, h: number, line = true) => ({ x: 20, y, w: 50, h, line });
  assert.equal(footMargin([b(50, 40, false), b(285, 5)], 297), 13);
  assert.equal(footMargin([b(50, 40, false)], 297), 15);
  assert.equal(footMargin([b(50, 40, false), b(274, 6), b(288, 4), b(288.2, 4)], 297), 10, "un titre en bas de page n'est pas un pied");
  assert.equal(footMargin([b(200, 90, false)], 297), 7);
});

test("PDF en objets : listing sans espaces en trop, équation à étages laissée dessinée", () => {
  assert.equal(tightCode('open ( " / f1 " ,', 67.84, 9.96), 'open("/f1",');
  assert.equal(tightCode("int len = 0;", 12 * 6, 10), "int len = 0;");
  const frac = pdfBlocks([at("Vs(t) = 5 V + k t", 20, 50, 40), at("K01", 30, 47.4, 8), at("2p", 31, 52.6, 5)], 200);
  assert.ok(frac.every(b => b.odd));
  assert.ok(!pdfBlocks([at("La tension V", 20, 50, 40), at("DD", 60, 50.8, 3)], 200)[0]!.odd);
  const open = pdfBlocks([at("seule l'inode de la racine (inode numéro", 20, 50, 100), at("1) est présente.", 20, 54.7, 30)], 200);
  assert.equal(open.length, 1);
});
