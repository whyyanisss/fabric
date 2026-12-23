import { test } from "node:test";
import assert from "node:assert/strict";
import { cellNumber, plotFromTable, refreshPlots } from "../src/core/plot/fromTable.ts";
import { createPlot, plotProps, plotScene, type PlotProps } from "../src/core/plot/plot.ts";
import { createDocument, newId, parseDocument, serializeDocument } from "../src/core/model/index.ts";
import { duplicateObjects } from "../src/core/model/objectOps.ts";
import { duplicatePage } from "../src/core/model/pageOps.ts";
import { deleteCol, insertCol, insertRow, setCells, tableProps, type TableProps } from "../src/core/tables/tables.ts";
import { gridTable, sortRows } from "../src/core/tables/grid.ts";
import { createTable } from "../src/core/tables/tables.ts";
import { plainDoc } from "../src/core/text/richtext.ts";
import { FONTS } from "./fonts.ts";

const table = (rows: string[][]): TableProps => ({ ...gridTable(rows, 160), headerRows: 1 });
const FREQ = [["Taille", "Fréquence (MHz)", "Surface", "Note"], ["8", "250", "1 200 µm²", "ok"], ["16", "210,5", "2 300 µm²", ""], ["32", "-", "4 100 µm²", "lent"]];
const NAMES = [["Outil", "Avant", "Après"], ["ALU", "12", "9"], ["Banc de registres", "20", "14"]];
const pts = (p: PlotProps) => p.curves.map(c => c.points);

test("nombres des cases : virgule, milliers, unités, hexadécimal", () => {
  const v = (s: string) => cellNumber(s)?.value;
  assert.equal(v("1 234,5"), 1234.5);
  assert.equal(v("1,234.5"), 1234.5);
  assert.equal(v("3.14"), 3.14);
  assert.equal(v("−2"), -2);
  assert.equal(v("1e-3"), 0.001);
  assert.equal(v("0x1F"), 31);
  assert.equal(v("$1,200"), 1200);
  assert.deepEqual(cellNumber("45 %"), { value: 45, unit: "%" });
  for (const bad of ["", "abc", "r8", "12 cycles perdus", "1-2"]) assert.equal(cellNumber(bad), null, bad);
});

test("première colonne de nombres : abscisse ; une série par colonne de nombres, cases vides sautées", () => {
  const p = plotFromTable("t", table(FREQ))!;
  assert.deepEqual(p.curves.map(c => c.label), ["Fréquence (MHz)", "Surface (µm²)"]);
  assert.deepEqual(pts(p), [[[8, 250], [16, 210.5]], [[8, 1200], [16, 2300], [32, 4100]]]);
  assert.equal(p.xlabel, "Taille");
  assert.equal(p.categories, undefined);
  assert.equal(p.curves[0]!.style, "marks");
  assert.equal(plotFromTable("t", table([["a", "b"], ["x", "y"]])), null);
});

test("première colonne de noms : barres, un nom par ligne", () => {
  const p = plotFromTable("t", table(NAMES))!;
  assert.deepEqual(p.categories, ["ALU", "Banc de registres"]);
  assert.equal(p.curves[0]!.style, "bar");
  assert.deepEqual(pts(p), [[[1, 12], [2, 20]], [[1, 9], [2, 14]]]);
});

test("unités à préfixe ramenées à la même", () => {
  const p = plotFromTable("t", table([["R", "f"], ["a", "500 Hz"], ["b", "2 kHz"]]))!;
  assert.deepEqual(pts(p), [[[1, 500], [2, 2000]]]);
});

test("cases choisies : elles seules, l'abscisse restant la première colonne", () => {
  const p = plotFromTable("t", table(NAMES), { r1: 0, c1: 2, r2: 2, c2: 2 })!;
  assert.deepEqual(p.curves.map(c => c.label), ["Après"]);
  assert.deepEqual(p.categories, ["ALU", "Banc de registres"]);
  const q = plotFromTable("t", table(FREQ), { r1: 1, c1: 0, r2: 2, c2: 1 })!;
  assert.deepEqual(pts(q), [[[8, 250], [16, 210.5]]]);
  assert.equal(plotFromTable("t", table(NAMES), { r1: 1, c1: 1, r2: 1, c2: 1 })!.curves.length, 2, "une seule case : tout le tableau");
});

function linked(rows: string[][]) {
  const d = createDocument("g", "2026-12-23T10:00:00.000Z"), page = d.pages[0]!;
  const t = createTable(page.id, 20, 20, table(rows), FONTS);
  const o = createPlot(page.id, newId("o"), 20, 80, plotFromTable(t.id, tableProps(t))!);
  for (const x of [t, o]) { d.objects[x.id] = x; page.order.push(x.id); }
  const change = (fn: (p: TableProps) => TableProps) => { t.props = fn(tableProps(t)) as unknown as Record<string, unknown>; refreshPlots(d); return plotProps(o); };
  return { d, page, t, o, change };
}

test("le graphique suit son tableau : valeur, ligne, tri, colonne insérée, déplacée ou supprimée", () => {
  const { o, change } = linked(NAMES);
  assert.deepEqual(pts(change(p => setCells(p, 1, 1, 1, 1, { text: plainDoc("30") })))[0], [[1, 30], [2, 20]]);
  assert.deepEqual(change(p => sortRows(p, 1, 1)!).categories, ["Banc de registres", "ALU"]);
  const grown = change(p => insertRow(p, 3));
  assert.equal(grown.categories!.length, 2, "ligne vide ignorée");
  const wide = change(p => insertCol(p, 1));
  assert.deepEqual(wide.curves.map(c => c.col), [2, 3]);
  const less = change(p => deleteCol(p, 2));
  assert.deepEqual(less.curves.map(c => c.label), ["Après"]);
  const props = o.props;
  assert.equal(change(p => p), props, "rien n'a changé : même objet");
});

test("en-tête renommé suivi ; légende et intervalle choisis à la main gardés", () => {
  const { o, change } = linked(FREQ);
  o.props = { ...o.props, xmin: 0, xmax: 64, curves: plotProps(o).curves.map((c, i) => (i ? { ...c, label: "Aire" } : c)) };
  const p = change(t => setCells(setCells(t, 0, 1, 0, 1, { text: plainDoc("Débit") }), 0, 2, 0, 2, { text: plainDoc("S") }));
  assert.deepEqual(p.curves.map(c => c.label), ["Débit", "Aire"]);
  assert.deepEqual([p.xmin, p.xmax], [0, 64]);
});

test("tableau supprimé : les valeurs restent ; copie avec son tableau : liée à la copie", () => {
  const { d, page, t, o } = linked(NAMES);
  const [t2, o2] = duplicateObjects(d, [t.id, o.id], 5, 5);
  assert.equal(plotProps(d.objects[o2!]!).table!.id, t2);
  const copy = duplicatePage(d, page.id), plot = copy.order.map(id => d.objects[id]!).find(x => x.type === "plot")!;
  assert.ok(copy.order.includes(plotProps(plot).table!.id));
  assert.equal(parseDocument(serializeDocument(d)).status, "ok");
  const before = pts(plotProps(o));
  delete d.objects[t.id];
  refreshPlots(d);
  assert.equal(plotProps(o).table, undefined);
  assert.deepEqual(pts(plotProps(o)), before);
});

test("dessin de chaque aspect : tracés valides, dans l'objet, noms et légende présents", () => {
  for (const rows of [FREQ, NAMES, [["n", "v"], ["a", "-3"], ["b", "5"]], [["n", "v"], ["1", "0"]]]) for (const style of ["bar", "marks", "points", "line", "dash", "step", "stem"] as const) {
    const p = plotFromTable("t", table(rows))!, o = createPlot("p", "o", 0, 0, { ...p, curves: p.curves.map(c => ({ ...c, style })) });
    const s = plotScene(o, FONTS);
    for (const q of s.paths) {
      assert.match(q.d, /^[MLCZ0-9 .\-]+$/, style);
      for (const m of q.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) assert.ok(+m[1]! >= -0.01 && +m[1]! <= o.w + 0.01 && +m[2]! >= -0.01 && +m[2]! <= o.h + 0.01, `${style} ${m[0]}`);
    }
  }
  const s = plotScene(createPlot("p", "o", 0, 0, plotFromTable("t", table(NAMES))!), FONTS);
  for (const t of ["ALU", "Avant", "Après"]) assert.ok(s.fragments.some(f => f.text === t), t);
});
