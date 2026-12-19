import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, validateDocument } from "../src/core/model/index.ts";
import { BLOCK_PRESETS, createBlock } from "../src/core/blocks/catalog.ts";
import { turnAnalog } from "../src/core/blocks/analog.ts";
import { uprightAnalog } from "../src/core/blocks/upright.ts";
import { blockProps, blockNaturalSize, portPlaces } from "../src/core/blocks/blocks.ts";
import { createConnector, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { objectItem } from "../src/core/scene/scene.ts";
import { FONTS } from "./fonts.ts";

const NOW = "2026-01-01T00:00:00.000Z";

/** Deux bornes (x, y) reliées par une résistance posée en (rx, ry). */
function circuit(rx: number, ry: number, a: [number, number], b: [number, number]) {
  const d = createDocument("Circuit", NOW), page = d.pages[0]!;
  const add = (o: ReturnType<typeof createBlock>) => { o.page = page.id; d.objects[o.id] = o; page.order.push(o.id); return o; };
  const t1 = add(createBlock("terminal", page.id, a[0], a[1], FONTS, { doc: d }));
  const t2 = add(createBlock("terminal", page.id, b[0], b[1], FONTS, { doc: d }));
  const r = add(createBlock("resistor", page.id, rx, ry, FONTS, { doc: d }));
  const wire = (o: typeof r, i: number, t: typeof r) =>
    d.objects["c" + o.id + i] = Object.assign(createConnector(d, "c" + o.id + i, page.id, { obj: o.id, port: blockProps(o).ports[i]!.id }, { obj: t.id, port: blockProps(t).ports[0]!.id }), { page: page.id });
  wire(r, 0, t1); wire(r, 1, t2);
  return { d, r };
}

test("une résistance entre deux nœuds superposés se dresse seule", () => {
  const { d, r } = circuit(40, 40, [41, 0], [41, 80]);
  assert.equal(blockProps(r).turn ?? 0, 0);
  assert.ok(uprightAnalog(d) >= 1);
  assert.equal(blockProps(r).turn, 90);
  assert.equal(blockProps(r).pinned, undefined);
  assert.equal(uprightAnalog(d), 0, "stable : un second passage ne change plus rien");
});

test("tourner à la main ne fige rien : le composant reprend la meilleure orientation ; la case du panneau le fige", () => {
  const { d, r } = circuit(40, 40, [0, 45], [100, 45]);
  turnAnalog(r);
  assert.equal(blockProps(r).pinned, undefined);
  assert.ok(uprightAnalog(d) >= 1);
  assert.equal(blockProps(r).turn ?? 0, 0, "recouchée");
  turnAnalog(r);
  r.props = { ...r.props, pinned: true };
  uprightAnalog(d);
  assert.equal(blockProps(r).turn, 90, "figé : n'est pas touché");
  relayoutConnectors(d);
});

test("la masse et l'alimentation ne sont jamais tournées", () => {
  const d = createDocument("Masse", NOW), page = d.pages[0]!;
  const g = createBlock("ground", page.id, 50, 50, FONTS, { doc: d }), t = createBlock("terminal", page.id, 0, 0, FONTS, { doc: d });
  for (const o of [g, t]) { o.page = page.id; d.objects[o.id] = o; page.order.push(o.id); }
  const c = createConnector(d, "c1", page.id, { obj: g.id, port: blockProps(g).ports[0]!.id }, { obj: t.id, port: blockProps(t).ports[0]!.id });
  c.page = page.id; d.objects.c1 = c;
  assert.equal(uprightAnalog(d), 0);
});

test("convertisseurs, PLL, VCO, filtre : blocs compacts qui portent leur nom, symbole facultatif", () => {
  const names = { adc: "CAN", dac: "CNA", tf: "1/(1+tau p)", pll: "PLL", vco: "VCO" };
  for (const [id, title] of Object.entries(names)) {
    const pr = BLOCK_PRESETS.find(p => p.id === id)!;
    assert.equal(pr.props.title, title);
    assert.equal(pr.props.glyph, undefined, `${id} : pas de symbole par défaut`);
    assert.equal(pr.color, undefined, `${id} : couleur de la catégorie (gris)`);
    assert.equal(pr.prefix, undefined, `${id} : nom fixe, sans numéro`);
  }
});

test("sommateur rond : disque barré, signes + et − modifiables, dessiné et valide", () => {
  const d = createDocument("Sommateur", NOW), page = d.pages[0]!;
  const sum = createBlock("sum", page.id, 10, 10, FONTS, { doc: d });
  sum.page = page.id; d.objects[sum.id] = sum; page.order.push(sum.id);
  assert.equal(blockProps(sum).form, "sum");
  assert.deepEqual([sum.w, sum.h], [5, 5], "cercle de 5 × 5 mm de base");
  // Le trait suit la couleur du style (par défaut ou réglée) ; sans couleur : gris foncé.
  const ink = (o: typeof sum) => objectItem(o, FONTS)!.paths.find(p => p.stroke)?.stroke;
  const before = ink(sum);
  sum.style = { color: "#DC2626" };
  assert.equal(ink(sum), "#DC2626");
  assert.notEqual(before, "#DC2626");
  sum.style = {};
  assert.deepEqual(blockProps(sum).ports.map(p => p.name), ["+", "−", "y"]);
  for (const pl of portPlaces(sum)) assert.ok(pl.x >= 0 && pl.x <= sum.w && pl.y >= 0 && pl.y <= sum.h);
  assert.ok(objectItem(sum, FONTS));
  assert.ok(blockNaturalSize(sum, FONTS).w > 0);
  blockProps(sum).ports[1]!.name = "+"; // signe renommé
  assert.equal(BLOCK_PRESETS.find(p => p.id === "sum")!.group, "analog");
  assert.ok(!BLOCK_PRESETS.some(p => p.id === "mixer"), "un seul bloc pour l'additionneur et le mélangeur");
  const mx = createBlock("sum", page.id, 40, 10, FONTS, { doc: d });
  mx.props = { ...mx.props, form: "mixer" };
  mx.page = page.id; d.objects[mx.id] = mx; page.order.push(mx.id);
  const io = createBlock("input", page.id, 0, 40, FONTS, { doc: d }), out = createBlock("output", page.id, 20, 40, FONTS, { doc: d });
  for (const b of [io, out]) assert.deepEqual([b.w, b.h], [10, 5], "entrée / sortie : 10 × 5 mm de base");
  assert.deepEqual(validateDocument(d), []);
});

test("alignement : les bornes d'un symbole analogique ne sont jamais déplacées", async () => {
  const { alignPorts } = await import("../src/core/blocks/align.ts");
  const { d, r } = circuit(40, 40, [0, 42], [100, 47]);
  assert.equal(alignPorts(d, r.id), 0);
  assert.ok(blockProps(r).ports.every(p => p.at === undefined));
});

test("catalogue sans doublons : une entrée par fonction, variantes dans le panneau", async () => {
  const { setSymbol } = await import("../src/core/blocks/analog.ts");
  const ids = new Set(BLOCK_PRESETS.map(p => p.id));
  for (const gone of ["register", "mux", "or", "xor", "not", "lt", "sub", "subsystem", "pad", "vout", "vee"]) assert.ok(!ids.has(gone), `${gone} fusionné`);
  assert.equal(blockProps(createBlock("gate", "p", 0, 0, FONTS)).gate, "and");
  // Variante de symbole : le nom d'origine suit, l'orientation et les ports restent.
  const vdd = createBlock("vdd", "p", 0, 0, FONTS);
  assert.equal(blockProps(vdd).title, "VDD");
  setSymbol(vdd, "vee");
  assert.equal(blockProps(vdd).symbol, "vee");
  assert.equal(blockProps(vdd).title, "V_EE");
  assert.equal(blockProps(vdd).ports[0]!.side, "top", "la borne de VEE est en haut");
  assert.equal(portPlaces(vdd).length, 1);
});

test("tous les blocs sont compacts ; bloc Gain analogique ; styles par défaut séparés pour les composants", async () => {
  const { defaultKey } = await import("../src/core/model/defaults.ts");
  for (const pr of BLOCK_PRESETS) if (pr.group !== "analog" || !pr.props.symbol) assert.equal(pr.props.compact, true, pr.id);
  const g = createBlock("gain", "p", 0, 0, FONTS);
  assert.equal(blockProps(g).gate, "buf", "triangle plein, nom dedans");
  assert.equal(blockProps(g).title, "K1");
  assert.deepEqual(blockProps(g).ports.map(p => [p.name, p.side]), [["in", "left"], ["out", "right"]]);
  assert.ok(objectItem(g, FONTS)!.kind === "block");
  assert.equal(defaultKey(g), "block");
  const r = createBlock("resistor", "p", 0, 0, FONTS);
  assert.equal(defaultKey(r), "analog");
  assert.equal(defaultKey(createBlock("add", "p", 0, 0, FONTS)), "block");
});
