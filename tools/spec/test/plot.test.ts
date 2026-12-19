import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../src/core/plot/expr.ts";
import { SAMPLE_PLOT, createPlot, plotIssues, plotScene, ticks } from "../src/core/plot/plot.ts";
import { createDocument, parseDocument, serializeDocument } from "../src/core/model/index.ts";
import { casesTex, matrixTex, parseCases, parseMatrix } from "../src/core/math/templates.ts";
import { typeset } from "../src/core/math/typeset.ts";
import { parseFormula, parts, runs } from "../src/core/blocks/formula.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { blockScene, portPlaces } from "../src/core/blocks/blocks.ts";
import { FONTS } from "./fonts.ts";

test("expressions de courbes : priorités, produit implicite, conditions, erreurs", () => {
  assert.equal(compile("2x+1")(3), 7);
  assert.equal(compile("-x^2")(3), -9);
  assert.ok(Math.abs(compile("3 sin(2 pi x)")(0.25) - 3) < 1e-9);
  assert.equal(compile("x<0 ? 0 : x")(-2), 0);
  assert.equal(compile("(1-exp(-t)) u(t)")(-1), -0);
  for (const bad of ["2+", "foo(x)", "sin x", "x)"]) assert.throws(() => compile(bad), bad);
});

test("graphique : tracés valides, fonction par morceaux, erreurs signalées, enregistrable", () => {
  const d = createDocument("g", "2026-12-19T10:00:00.000Z"), page = d.pages[0]!;
  const o = createPlot(page.id, "o_plot", 10, 10, { ...SAMPLE_PLOT, curves: [{ expr: "1/x", label: "1/x" }, { expr: "x", from: 0, to: 2, style: "stem" }] });
  const s = plotScene(o, FONTS);
  for (const p of s.paths) assert.match(p.d, /^[MLCZ0-9 .\-]+$/);
  assert.ok(s.fragments.some(f => f.text === "1/x"), "légende");
  d.objects[o.id] = o; page.order.push(o.id);
  assert.equal(parseDocument(serializeDocument(d)).status, "ok");
  assert.ok(plotIssues({ curves: [{ expr: "sin(" }], xmin: 0, xmax: 1 }).length);
  assert.ok(plotIssues({ curves: [], xmin: 0, xmax: 1, logx: true }).length);
  assert.deepEqual(ticks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
});

test("formules par tableau : fonction par morceaux et matrice, relues à l'identique, comprises par MathJax", () => {
  const c = { lhs: "f(x)", rows: [["0", "si x < 0"], ["x", "si x >= 0"]] as [string, string][] };
  const tex = casesTex(c);
  assert.deepEqual(parseCases(tex), c);
  assert.ok(typeset(tex, true).d.length > 0);
  const m = { lhs: "A", kind: "b" as const, cells: [["1", "0"], ["0", "1"]] };
  assert.deepEqual(parseMatrix(matrixTex(m)), m);
  assert.ok(typeset(matrixTex(m), true).h > 5);
});

test("fonction de transfert : fraction, exposants, grec ; ports inchangés", () => {
  assert.deepEqual(parseFormula("H(p) = K/(1+tau p)"), { lhs: "H(p) = ", num: "K", den: "1 + τ p" });
  assert.deepEqual(parseFormula("A0/(1+ jf/f0)"), { lhs: "", num: "A_0", den: "1 + jf/f_0" });
  assert.equal(parseFormula("e^-2p").num, "e^−2p");
  assert.deepEqual(runs("p^2+w_0").map(r => [r.text, r.level]), [["p", 0], ["2", 1], ["+w", 0], ["0", -1]]);
  const o = createBlock("tf", "p", 0, 0, FONTS);
  const s = blockScene(o, FONTS);
  assert.ok(s.fragments.some(f => f.text.includes("τ")));
  assert.equal(portPlaces(o).length, 2);
});

test("bornes étirées : le rond garde sa taille, le trait s'allonge ; gain 10 × 10 aux coins arrondis", () => {
  const span = (d: string) => { const n = [...d.split("M")[1]!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]); return [Math.max(...n.map(q => q[0]!)) - Math.min(...n.map(q => q[0]!)), Math.max(...n.map(q => q[1]!)) - Math.min(...n.map(q => q[1]!))]; };
  const t = createBlock("terminal", "p", 0, 0, FONTS);
  const ring = (w: number, h: number) => span(blockScene({ ...t, w, h }, FONTS).paths[1]!.d);
  assert.deepEqual(ring(10, 10).map(v => +v.toFixed(2)), [1.4, 1.4]);
  assert.deepEqual(ring(40, 20).map(v => +v.toFixed(2)), [1.4, 1.4]);
  const g = createBlock("gain", "p", 0, 0, FONTS);
  assert.deepEqual([g.w, g.h], [10, 10]);
  assert.match(blockScene(g, FONTS).paths[0]!.d, /C/);
});

test("fonction de transfert sur deux lignes : numérateur / dénominateur, sans parenthèses à équilibrer", async () => {
  const { joinFormula, splitFormula } = await import("../src/core/blocks/formula.ts");
  const t = joinFormula("H(p)", "K (1 + tau_1 p)", "1 + p/omega_0 + (p/omega_0)^2");
  assert.deepEqual(splitFormula(t), { lhs: "H(p)", num: "K (1 + tau_1 p)", den: "1 + p/omega_0 + (p/omega_0)^2" });
  assert.deepEqual(splitFormula("1/(1+tau p)"), { lhs: "", num: "1", den: "1+tau p" });
  assert.equal(splitFormula(joinFormula("", "K/p", "")).num, "K");
});

test("une division écrite dans le numérateur ou le dénominateur devient une petite fraction", () => {
  assert.deepEqual(parts("1 + jf/f_0"), [{ text: "1 + " }, { num: "jf", den: "f_0" }]);
  assert.deepEqual(parts("(p/ω_0)^2"), [{ text: "(" }, { num: "p", den: "ω_0" }, { text: ")^2" }]);
  assert.deepEqual(parts("1 + τ p"), [{ text: "1 + τ p" }]);
});

test("gain : une formule est composée comme dans la fonction de transfert, un mot reste un mot", async () => {
  const { blockNaturalSize, blockScene } = await import("../src/core/blocks/blocks.ts");
  const o = createBlock("gain", "p", 0, 0, FONTS);
  const draw = (title: string) => { o.props = { ...o.props, title }; Object.assign(o, blockNaturalSize(o, FONTS)); return blockScene(o, FONTS).fragments.map(f => f.text); };
  assert.ok(draw("K").includes("K"));
  assert.equal(o.w, 10);
  const texts = draw("A0/(1+jf/f0)");
  assert.ok(texts.includes("A") && !texts.some(t => t.includes("/")), texts.join("|"));
  assert.ok(o.w > 10 && o.w === o.h);
});

test("un texte grossi agrandit la taille confortable du bloc", async () => {
  const { blockNaturalSize } = await import("../src/core/blocks/blocks.ts");
  const o = createBlock("tf", "p", 0, 0, FONTS);
  const n = blockNaturalSize(o, FONTS), big = blockNaturalSize({ ...o, style: { textScale: 3 } }, FONTS);
  assert.ok(big.h > n.h && big.w >= n.w);
});

test("un gain se retourne et pivote : le triangle pointe vers sa sortie", async () => {
  const { blockNaturalSize, blockScene, portPlaces } = await import("../src/core/blocks/blocks.ts");
  const { mirrorBlock, quarterTurn } = await import("../src/core/blocks/orient.ts");
  const o = createBlock("gain", "p", 20, 20, FONTS);
  const side = () => Object.fromEntries(portPlaces(o).map(p => [p.port.name, p.port.side]));
  const shape = () => blockScene(o, FONTS).paths[0]!.d;
  const right = shape();
  mirrorBlock(o);
  assert.deepEqual(side(), { in: "right", out: "left" });
  assert.notEqual(shape(), right);
  mirrorBlock(o);
  assert.equal(shape(), right);
  quarterTurn(o);
  assert.deepEqual(side(), { in: "top", out: "bottom" });
  assert.deepEqual(blockNaturalSize(o, FONTS), { w: o.w, h: o.h });
});

test("aimant de port à port : le bloc déplacé se cale au niveau du port voisin", async () => {
  const { portSnap } = await import("../src/core/blocks/align.ts");
  const { createDocument } = await import("../src/core/model/index.ts");
  const doc = createDocument("t"), page = doc.pages[0]!.id;
  const a = createBlock("gain", page, 20, 20, FONTS), b = createBlock("tf", page, 60, 40, FONTS);
  for (const o of [a, b]) { doc.objects[o.id] = o; doc.pages[0]!.order.push(o.id); }
  const want = a.y + a.h / 2 - (b.y + b.h / 2);
  assert.equal(portSnap(doc, b.id, 0, want + 0.7, 1.5).gy.length, 0, "sans fil : pas d'aimant");
  const { createConnector } = await import("../src/core/connectors/connectors.ts");
  const port = (o: typeof a, dir: string) => (o.props.ports as { id: string; dir: string }[]).find(p => p.dir === dir)!.id;
  doc.objects.w = createConnector(doc, "w", page, { obj: a.id, port: port(a, "out") }, { obj: b.id, port: port(b, "in") });
  doc.pages[0]!.order.push("w");
  const s = portSnap(doc, b.id, 0, want + 0.7, 1.5);
  assert.equal(s.dy, want);
  assert.equal(s.gy.length, 1);
  assert.equal(portSnap(doc, b.id, 0, want + 4, 1.5).gy.length, 0);
});
