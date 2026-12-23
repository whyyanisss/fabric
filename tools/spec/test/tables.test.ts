import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocument, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { layoutRichText, plainDoc } from "../src/core/text/index.ts";
import {
  CELL_SCALE, MIN_ROW, PAD_X, PAD_Y, TABLE_TEMPLATES, blankTable, cellAt, createTable, deleteCol, deleteRow, fitTable, fragmentProps, insertCol, columnAligns, rulesOf, toBooktabs, toGrid, validateTable,
  insertRow, layoutTable, mergeCells, scaleCols, setCells, setColWidth, splitCell, tableProps, tableScene, type TableProps
} from "../src/core/tables/tables.ts";
import { fitCols, groupCols, pasteGrid, sortRows, toggleOutside } from "../src/core/tables/grid.ts";
import { objectItem } from "../src/core/scene/scene.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function doc(props: TableProps): { d: SpecDocument; o: SpecObject } {
  const d = createDocument("Tableaux", NOW);
  const o = createTable(d.pages[0]!.id, 15, 20, props, FONTS);
  d.objects[o.id] = o;
  d.pages[0]!.order.push(o.id);
  return { d, o };
}
const withText = (p: TableProps, r: number, c: number, s: string) => setCells(p, r, c, r, c, { text: plainDoc(s) });

test("modèles : chaque modèle donne un tableau valide ; largeur = somme des colonnes", () => {
  for (const tpl of TABLE_TEMPLATES) {
    const { d, o } = doc(tpl.props);
    assert.deepEqual(validateDocument(d), [], tpl.id);
    assert.equal(o.w, tpl.props.cols.reduce((a, b) => a + b, 0));
    assert.equal(tpl.props.borders, "booktabs");
    assert.ok(o.h >= MIN_ROW + 5 * (tpl.props.cells.length - 1));
  }
});

test("hauteur des lignes : suit le contenu le plus haut ; texte réduit à 9 pt, mêmes retours à la ligne", () => {
  let p = toGrid(blankTable(2, 2, 60));
  const long = "Un texte assez long pour passer sur plusieurs lignes dans une cellule étroite.";
  p = withText(p, 1, 0, long);
  const { o } = doc(p);
  const l = layoutTable(o, FONTS);
  assert.ok(l.ys[1]! >= MIN_ROW && l.ys[1]! < 8, `ligne vide : une ligne de texte (${l.ys[1]} mm)`);
  const cellW = 30 - 2 * PAD_X;
  const ref = layoutRichText(plainDoc(long), cellW / CELL_SCALE, FONTS);
  const cell = l.cells.find(c => c.r === 1 && c.c === 0)!;
  assert.equal(cell.layout.lines.length, ref.lines.length, "mêmes lignes qu'à la taille normale, à largeur / k");
  assert.ok(ref.lines.length >= 3);
  assert.ok(Math.abs(l.ys[2]! - l.ys[1]! - (ref.height * CELL_SCALE + 2 * PAD_Y)) < 1e-3); // bords arrondis au 1/10 000 mm
  assert.ok(Math.abs(cell.layout.fragments[0]!.size - ref.fragments[0]!.size * CELL_SCALE) < 1e-9);
  assert.equal(o.h, l.height);
});

test("lignes et colonnes : insérer, supprimer ; l'en-tête et les fusions suivent", () => {
  let p = blankTable(3, 3, 90);
  p = mergeCells(p, 1, 0, 2, 1); // 2 × 2
  const q = insertRow(p, 2);
  assert.equal(q.cells.length, 4);
  assert.deepEqual(q.merges, [{ r: 1, c: 0, rs: 3, cs: 2 }], "insertion au milieu d'une fusion : elle s'allonge");
  assert.deepEqual(insertRow(p, 0).merges, [{ r: 2, c: 0, rs: 2, cs: 2 }]);
  assert.equal(insertRow(p, 0).headerRows, 2, "insertion dans l'en-tête");
  const c = insertCol(p, 1, 12);
  assert.deepEqual(c.cols, [30, 12, 30, 30]);
  assert.deepEqual(c.merges, [{ r: 1, c: 0, rs: 2, cs: 3 }]);
  assert.deepEqual(deleteCol(p, 0).merges, [{ r: 1, c: 0, rs: 2, cs: 1 }]);
  assert.deepEqual(deleteRow(deleteCol(p, 0), 1).merges, [], "fusion réduite à une cellule : disparue");
  assert.equal(deleteRow(blankTable(1, 2), 0).cells.length, 1, "jamais moins d'une ligne");
  assert.ok(p !== q && p.cells.length === 3, "propriétés d'origine intactes");
});

test("fusionner : absorbe les fusions touchées ; scinder ; la cellule maîtresse prend toute la place", () => {
  let p = blankTable(4, 4, 80);
  p = mergeCells(p, 1, 1, 2, 2);
  p = mergeCells(p, 2, 0, 2, 1); // touche la première : le rectangle s'étend
  assert.deepEqual(p.merges, [{ r: 1, c: 0, rs: 2, cs: 3 }]);
  const { o } = doc(p);
  const l = layoutTable(o, FONTS);
  const m = l.cells.find(c => c.r === 1 && c.c === 0)!;
  assert.equal(m.w, 60);
  assert.equal(l.cells.filter(c => c.r === 2 && c.c < 3).length, 0, "cellules couvertes non dessinées");
  assert.deepEqual(cellAt(l, p, 45, l.ys[2]! + 1), { r: 1, c: 0 }, "un clic dans la fusion vise la cellule maîtresse");
  assert.deepEqual(splitCell(p, 2, 2).merges, []);
});

test("colonnes : largeur minimale, mise à l'échelle", () => {
  const p = blankTable(2, 3, 90);
  assert.deepEqual(setColWidth(p, 1, 2).cols, [30, 5, 30]);
  assert.deepEqual(scaleCols(p, 0.5).cols, [15, 15, 15]);
});

test("scène, en grille : en-tête gris clair, aucun trait noir ; en-tête foncé → texte blanc ; zébrage, bordures", () => {
  let p = withText(toGrid(blankTable(4, 2, 60)), 0, 0, "En-tête");
  p = { ...withText(p, 1, 0, "corps"), zebra: true };
  const { o } = doc(p);
  const s = tableScene(o, FONTS);
  assert.equal(s.fragments.find(f => f.text === "En-tête")!.color, "#111827");
  assert.equal(s.fragments.find(f => f.text === "corps")!.color, "#1F2937");
  assert.ok(s.paths.some(x => x.fill === "#E5E7EB"), "en-tête gris clair");
  assert.ok(s.paths.some(x => x.fill === "#F3F4F6"), "zébrage");
  assert.ok(s.paths.filter(x => x.stroke).every(x => x.stroke === "#94A3B8"), "contour et filets gris, pas noirs");
  const dark = tableScene({ ...o, style: { headerFill: "#1E293B" } }, FONTS);
  assert.equal(dark.fragments.find(f => f.text === "En-tête")!.color, "#FFFFFF", "contraste automatique");
  const strokes = (b: TableProps["borders"]) => tableScene({ ...o, props: { ...o.props, borders: b } }, FONTS).paths.filter(x => x.stroke).length;
  assert.ok(strokes("all") > strokes("outer") && strokes("outer") > strokes("none"));
  assert.equal(objectItem(o, FONTS)!.kind, "table");
});

test("fond et alignement par cellule", () => {
  let p = withText(blankTable(2, 2, 80), 1, 1, "x");
  p = setCells(p, 1, 1, 1, 1, { align: "right", fill: "#FEF3C7" });
  const { o } = doc(p);
  const s = tableScene(o, FONTS);
  assert.ok(s.paths.some(x => x.fill === "#FEF3C7"));
  const fr = s.fragments.find(f => f.text === "x")!;
  assert.ok(fr.x > 70, "aligné à droite dans la cellule (40 → 80 mm)");
  p = setCells(p, 1, 1, 1, 1, { align: null, fill: null });
  assert.equal(p.cells[1]![1]!.align, undefined);
});

test("mise en page mémorisée : même objet de propriétés → même résultat, recalcul après modification", () => {
  const { o } = doc(blankTable(2, 2));
  const a = layoutTable(o, FONTS);
  assert.equal(layoutTable(o, FONTS), a);
  o.props = withText(tableProps(o), 1, 1, "Une ligne de plus pour voir") as unknown as Record<string, unknown>;
  assert.notEqual(layoutTable(o, FONTS), a);
  fitTable(o, FONTS);
});

test("validation des tableaux", () => {
  const { d, o } = doc(blankTable(3, 3));
  const bad = (patch: Record<string, unknown>, re: RegExp) => {
    const save = o.props;
    o.props = { ...o.props, ...patch };
    const errs = validateDocument(d);
    o.props = save;
    assert.ok(errs.some(e => re.test(e)), JSON.stringify(errs));
  };
  const p = tableProps(o);
  bad({ cols: [10, -1, 10] }, /cols/);
  bad({ cells: [p.cells[0]!.slice(0, 2), ...p.cells.slice(1)] }, /une cellule par colonne/);
  bad({ headerRows: 9 }, /headerRows/);
  bad({ borders: "double" }, /borders/);
  bad({ merges: [{ r: 0, c: 0, rs: 1, cs: 9 }] }, /hors du tableau/);
  bad({ merges: [{ r: 0, c: 0, rs: 2, cs: 2 }, { r: 1, c: 1, rs: 2, cs: 1 }] }, /chevauche/);
  bad({ cells: setCells(p, 0, 0, 0, 0, { align: "justify" as "left" }).cells }, /align/);
});

test("PDF : le contenu des cellules est du texte réel", async () => {
  const { d } = doc(TABLE_TEMPLATES.find(t => t.id === "io")!.props);
  const bytes = await exportPdf(d, FONT_BYTES, { date: new Date(NOW) });
  if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) return;
  const dir = mkdtempSync(join(tmpdir(), "spec-tab-"));
  try {
    const file = join(dir, "t.pdf");
    writeFileSync(file, bytes);
    const txt = execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
    for (const w of ["Signal", "Description", "rst_n", "Reset asynchrone, actif bas"]) assert.ok(txt.includes(w), `« ${w} » extrait du PDF`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bordures réglables : contour, horizontales et verticales séparément ; couleur et épaisseur", async () => {
  const { rulesOf } = await import("../src/core/tables/tables.ts");
  assert.deepEqual(rulesOf({ borders: "horizontal" }), { outer: true, h: true, v: false, sides: false }, "ancien réglage relu");
  const p = withText(blankTable(3, 3, 60), 0, 0, "A");
  const { o } = doc({ ...p, rules: { outer: false, h: false, v: true } });
  const only = (r: { outer: boolean; h: boolean; v: boolean }, style = {}) => tableScene({ ...o, props: { ...o.props, rules: r }, style }, FONTS).paths.filter(x => x.stroke);
  const v = only({ outer: false, h: false, v: true });
  assert.ok(v.length > 0 && v.every(x => !/L[\d.]+ [\d.]+L/.test(x.d)), "verticales seules");
  assert.ok(v.every(x => x.d.split("M").filter(Boolean).every(seg => { const [a, b] = seg.split("L"); return a!.split(" ")[0] === b!.split(" ")[0]; })), "uniquement des traits verticaux");
  assert.equal(only({ outer: false, h: false, v: false }).length, 0);
  const styled = only({ outer: true, h: true, v: true }, { borderColor: "#B91C1C", borderWidth: 0.4 });
  assert.ok(styled.every(x => x.stroke === "#B91C1C"));
  assert.ok(styled.some(x => x.width === 0.4) && styled.some(x => x.width === 0.5), "intérieur 0,4 mm, contour × 1,25");
  const bad = doc({ ...p, rules: { outer: "oui" } as never }).d;
  assert.ok(validateDocument(bad).some(e => e.includes("rules")));
});

test("mise en forme de plusieurs cases : gras / italique basculés, couleur, effacer (le code garde sa police)", async () => {
  const { formatCells } = await import("../src/core/tables/tables.ts");
  let p = withText(withText(blankTable(3, 3, 60), 1, 0, "a"), 1, 1, "b");
  p = formatCells(p, 1, 0, 1, 1, { op: "toggle", mark: "strong" });
  const marks = (r: number, c: number) => JSON.stringify(((p.cells[r]![c]!.text as { content: { content?: { marks?: unknown }[] }[] }).content[0]!.content ?? [])[0]?.marks ?? null);
  assert.equal(marks(1, 0), '[{"type":"strong"}]');
  assert.equal(marks(1, 1), '[{"type":"strong"}]');
  p = formatCells(p, 1, 0, 1, 1, { op: "toggle", mark: "strong" });
  assert.equal(marks(1, 0), "null", "deuxième fois : retiré");
  p = formatCells(p, 1, 0, 1, 1, { op: "color", color: "#B91C1C" });
  assert.match(marks(1, 1), /#B91C1C/);
  p = formatCells(p, 1, 0, 1, 1, { op: "clear" });
  assert.equal(marks(1, 1), "null");
  const { o, d } = doc(p);
  void o; assert.deepEqual(validateDocument(d), []);
});

test("présentation à filets : trois filets, groupes d'en-tête, nombres à droite, texte aligné sur les bords", () => {
  const c = (s: string) => ({ text: plainDoc(s) });
  const p: TableProps = {
    cols: [40, 30, 30, 40], headerRows: 2, borders: "booktabs", merges: [{ r: 0, c: 1, rs: 1, cs: 2 }],
    cells: [["", "Performance", "", ""].map(c), ["Marque", "hp", "trq", "prix"].map(c), ["Ford", "647", "550", "$447,000.00"].map(c), ["Ferrari", "597", "398", "$291,744.00"].map(c)]
  };
  const { o } = doc(p), l = layoutTable(o, FONTS), s = tableScene(o, FONTS), strokes = s.paths.filter(x => x.stroke);
  assert.deepEqual(strokes.map(x => x.width), [0.12, 0.2, 0.35]);
  assert.ok(s.paths.every(x => !x.fill || x.fill === "#FFFFFF"), "aucun fond");
  assert.equal(l.cells[0]!.padL, 0);
  assert.deepEqual(l.cells.filter(b => b.r === 2).map(b => b.align), ["left", "right", "right", "right"]);
  assert.equal(l.cells.find(b => b.cs === 2)!.align, "center");
  assert.equal(columnAligns({ ...p, headerRows: 1 })[1], "left", "le nombre de lignes d'en-tête compte");
  assert.deepEqual(validateTable(o, "t"), []);
  assert.equal(rulesOf({ borders: "booktabs", rules: { outer: true, h: true, v: true } }).v, true, "traits choisis : retour à la grille");
});

test("passage à filets : gras d'en-tête et zébrage retirés, contenu gardé", () => {
  const h = (s: string) => ({ text: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s, marks: [{ type: "strong" }] }] }] } as unknown as TableProps["cells"][0][0]["text"] });
  const q = toBooktabs({ cols: [20, 20], headerRows: 1, borders: "all", zebra: true, cells: [[h("a"), h("b")], [h("c"), h("d")]] });
  assert.equal(q.zebra, undefined);
  assert.deepEqual(q.cells[0]![0]!.text, plainDoc("a"));
  assert.match(JSON.stringify(q.cells[1]), /strong/);
});

/* ---------- Titre, note, groupes, largeur au contenu ---------- */

const lines = (o: SpecObject) => tableScene(o, FONTS).paths.filter(p => p.stroke);
const sample = (): TableProps => {
  let p: TableProps = { ...blankTable(4, 3, 90) };
  [["Nom", "Prix", "Délai"], ["Lot A", "120", "3"], ["Lot B", "80", "12"], ["Lot C", "95", "7"]].forEach((row, r) => row.forEach((s, c) => { p = withText(p, r, c, s); }));
  return p;
};

test("titre et note : hors des filets, sur toute la largeur, ôtés sans rien changer d'autre", () => {
  const p = sample(), q = toggleOutside(toggleOutside(p, "title"), "note"), { d, o } = doc(q);
  assert.deepEqual(validateDocument(d), []);
  assert.deepEqual([q.titleRows, q.noteRows, q.headerRows, q.cells.length], [1, 1, 2, 6]);
  const l = layoutTable(o, FONTS), title = l.cells[0]!, note = l.cells.at(-1)!;
  assert.deepEqual([title.w, title.align, title.header, note.w, note.align], [l.width, "center", false, l.width, "left"]);
  const rules = lines(o).at(-1)!.d; // filets épais : sous le titre et au-dessus de la note, pas autour
  assert.equal(rules, `M0 ${+l.ys[1]!.toFixed(3)}L90 ${+l.ys[1]!.toFixed(3)}M0 ${+l.ys[5]!.toFixed(3)}L90 ${+l.ys[5]!.toFixed(3)}`);
  assert.deepEqual(columnAligns(q), ["left", "right", "right"]);
  const back = toggleOutside(toggleOutside(q, "title"), "note");
  assert.deepEqual(back.cells, p.cells);
  assert.deepEqual([back.titleRows, back.noteRows, back.headerRows, back.merges], [0, 0, 1, []]);
});

test("titre et note : lignes, colonnes, tri et collage restent entre les filets", () => {
  const q = toggleOutside(toggleOutside(sample(), "title"), "note"), text = (p: TableProps, r: number, c = 0) => JSON.stringify(p.cells[r]![c]!.text);
  const grown = insertRow(q, 5);
  assert.deepEqual([grown.noteRows, grown.cells.length], [1, 7]);
  assert.ok(text(grown, 6).includes("Source"));
  for (const p of [insertCol(q, 3), insertCol(q, 0), deleteCol(q, 1)]) assert.deepEqual(p.merges!.map(m => [m.r, m.c, m.cs]), [[0, 0, p.cols.length], [5, 0, p.cols.length]]);
  const s = sortRows(q, 1, 1)!;
  assert.deepEqual([2, 3, 4].map(r => /Lot ./.exec(text(s, r))![0]), ["Lot B", "Lot C", "Lot A"]);
  assert.ok(text(s, 5).includes("Source"));
  const pasted = pasteGrid(q, 4, 0, [["x", "1", "2"], ["y", "3", "4"], ["z", "5", "6"]]);
  assert.equal(pasted.cells.length, 8);
  assert.ok(text(pasted, 6).includes("z") && text(pasted, 7).includes("Source"));
  assert.equal(mergeCells(q, 0, 0, 2, 0), q, "un titre ne fusionne pas avec le tableau");
  let one = q;
  for (let i = 0; i < 9; i++) one = deleteRow(one, 1);
  assert.equal(one.cells.length, 3, "il reste au moins une ligne entre le titre et la note");
  for (const p of [grown, s, pasted, one]) assert.deepEqual(validateTable({ props: p as never, style: {} }, "t"), []);
});

test("tableau coupé sur deux pages : la note ne paraît qu'à la fin", () => {
  const q = toggleOutside(sample(), "note");
  assert.equal((fragmentProps(q as never, 0, 3) as { noteRows?: number }).noteRows, 0);
  assert.equal((fragmentProps(q as never, 3, 5) as { noteRows?: number }).noteRows, 1);
});

test("colonnes groupées sous un titre : une ligne de groupes, complétée par le groupe suivant", () => {
  const a = groupCols(sample(), 1, 2);
  assert.deepEqual([a.row, a.col, a.props.headerRows, a.props.cells.length], [0, 1, 2, 5]);
  assert.deepEqual(a.props.merges, [{ r: 0, c: 1, rs: 1, cs: 2 }]);
  assert.equal(lines(doc(a.props).o).length, 3, "filet du groupe, de l'en-tête, du haut et du bas");
  const wide = insertCol(insertCol(a.props, 3), 4), b = groupCols(wide, 3, 4);
  assert.equal(b.props.cells.length, 5, "même ligne");
  assert.equal(b.props.merges!.length, 2);
  assert.deepEqual(validateTable({ props: b.props as never, style: {} }, "t"), []);
});

test("largeur au contenu : juste assez, et jamais plus large que la page", () => {
  const p = withText(sample(), 1, 0, "Un intitulé nettement plus long"), q = fitCols(p, {}, FONTS, 180);
  const lay = (x: TableProps) => layoutTable({ props: x as never, style: {} }, FONTS);
  assert.ok(lay(q).cells.every(c => c.layout.lines.length === 1), "une seule ligne partout");
  assert.ok(lay(setColWidth(q, 0, q.cols[0]! - 0.6)).cells[3]!.layout.lines.length > 1, "0,6 mm de moins : retour à la ligne");
  assert.ok(q.cols[1]! < 20);
  const tight = fitCols(p, {}, FONTS, 45);
  assert.ok(Math.abs(tight.cols.reduce((a, b) => a + b, 0) - 45) < 0.1);
  assert.deepEqual(tight.cols.slice(1), q.cols.slice(1), "seule la plus large est resserrée");
});
