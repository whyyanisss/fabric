import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createDocument, validateDocument } from "../src/core/model/index.ts";
import { createTiming, parseWaveDrom, regions, signalsToText, textToSignals, timingScene, timingSize, timingProps } from "../src/core/timing/timing.ts";
import { pageSvg } from "../src/export/svg.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { initPng, svgToPng } from "../src/export/png.ts";
import { outlinesFromBytes } from "../src/export/fontsNode.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

test("forme d'onde → régions : « . » prolonge, horloge par cycle, valeurs de bus dans l'ordre", () => {
  const r = regions({ name: "d", wave: "x.=.3|0", data: ["A5", "3C"] });
  assert.deepEqual(r.map(x => `${x.kind}:${x.from}-${x.to}${x.label ? ":" + x.label : ""}`), ["x:0-2", "data:2-4:A5", "data:4-6:3C", "lo:6-7"]);
  assert.deepEqual(r[2]!.gaps, [5]);
  assert.equal(regions({ name: "clk", wave: "p..." }).length, 4);
});

test("texte du panneau ↔ signaux ; JSON WaveDrom (JSON5, groupes, rangée vide)", () => {
  const sig = [{ name: "clk", wave: "p..." }, { name: "", wave: "" }, { name: "data", wave: "x=.x", data: ["A5"] }];
  assert.deepEqual(textToSignals(signalsToText(sig)), sig);
  const w = parseWaveDrom(`{ signal: [
    { name: 'clk', wave: 'p.....' },
    {},
    ['Bus', { name: "data", wave: 'x.345x', data: 'head body tail' }],
    { name: 'req', wave: '0.1..0', }, // commentaire
  ]}`);
  assert.deepEqual(w.map(s => s.name), ["clk", "", "data", "req"]);
  assert.deepEqual(w[2]!.data, ["head", "body", "tail"]);
  assert.throws(() => parseWaveDrom("{ foo: 1 }"));
});

test("scène : taille, tracés M/L/C/Z, valeurs et noms en texte, validation ; PDF et PNG", async () => {
  const d = createDocument("Chrono");
  const o = createTiming(d.pages[0]!.id, 15, 20, FONTS);
  o.props = { ...o.props, numbers: true };
  d.objects[o.id] = o; d.pages[0]!.order.push(o.id);
  const s = timingSize(timingProps(o), FONTS);
  const sc = timingScene(o, FONTS);
  assert.equal(sc.height, s.h);
  for (const p of sc.paths) assert.match(p.d, /^[MLCZ0-9 .\-]+$/);
  const texts = sc.fragments.map(f => f.text);
  for (const t of ["clk", "data", "A5", "3C", "7F"]) assert.ok(texts.includes(t), t);
  assert.ok(sc.paths.some(p => p.fill === "#FEF9C3"), "bus « 3 » en jaune");
  assert.deepEqual(validateDocument({ ...d, objects: { ...d.objects, [o.id]: { ...o, w: s.w, h: s.h } } }), []);
  const bad = { ...o, props: { signals: [{ name: "a", wave: "p?k" }] } };
  d.objects[o.id] = bad;
  assert.ok(validateDocument(d).some(e => e.includes("wave")));
  d.objects[o.id] = o;
  const pdf = await exportPdf(d, FONT_BYTES);
  assert.ok(pdf.length > 1000);
  await initPng(readFileSync("../../node_modules/@resvg/resvg-wasm/index_bg.wasm"));
  const pg = { ...d.pages[0]!, size: { w: 110, h: 75 } };
  mkdirSync("dist", { recursive: true }); // dossier absent d’un clone neuf
  writeFileSync("dist/timing.png", (await svgToPng(pageSvg(d, pg, FONTS, { textMode: "paths", outline: outlinesFromBytes(FONT_BYTES), background: "#FFFFFF" }), 300)).png);
});

test("édition visuelle : remplir une plage, prolonger, signaux et cycles ; aller-retour exact", async () => {
  const { SAMPLE_TIMING, compressWave, expandWave, setCycles, addSignal, removeSignals, resizeCycles, cycleAt, rangeBox, timingSize } = await import("../src/core/timing/timing.ts");
  for (const s of SAMPLE_TIMING) {
    const c = compressWave(expandWave(s, s.wave.length));
    assert.equal(c.wave, s.wave);
    assert.deepEqual(c.data ?? [], s.data ?? []);
  }
  let p = { signals: SAMPLE_TIMING };
  p = setCycles(p, { r1: 2, r2: 2, c1: 2, c2: 5 }, { ch: "1" });
  assert.equal(p.signals[2]!.wave, "0.1...01.", "le cycle suivant garde son état");
  p = setCycles(p, { r1: 3, r2: 3, c1: 2, c2: 3 }, { ch: "5", label: "FF" });
  assert.deepEqual([p.signals[3]!.wave, p.signals[3]!.data], ["x.5.4.x5.", ["FF", "3C", "7F"]]);
  p = setCycles(p, { r1: 3, r2: 3, c1: 4, c2: 4 }, "continue");
  assert.deepEqual([p.signals[3]!.wave, p.signals[3]!.data], ["x.5..4x5.", ["FF", "3C", "7F"]]);
  p = setCycles(p, { r1: 0, r2: 1, c1: 0, c2: 0 }, { ch: "x" });
  assert.equal(p.signals[1]!.wave[0], "x");
  p = addSignal(p, 0, "en");
  assert.deepEqual([p.signals[1]!.name, p.signals[1]!.wave], ["en", "0........"]);
  p = resizeCycles(p, 2);
  assert.ok(p.signals.every(s => s.wave.length === 11));
  p = resizeCycles(p, -3);
  assert.ok(p.signals.every(s => s.wave.length === 8));
  assert.equal(removeSignals(p, 0, 1).signals.length, p.signals.length - 2);
  const q = { signals: SAMPLE_TIMING, cycleW: 8 }, { nameW } = timingSize(q, FONTS);
  assert.deepEqual(cycleAt(q, FONTS, nameW + 8 * 3 + 2, 7 * 2 + 3), { r: 2, c: 3 });
  assert.deepEqual(cycleAt(q, FONTS, 2, 3), { r: 0, c: -1 }, "colonne des noms");
  assert.equal(cycleAt(q, FONTS, nameW + 2, 99), null);
  assert.deepEqual(rangeBox(q, FONTS, { r1: 1, r2: 2, c1: 4, c2: 2 }), { x: nameW + 16, y: 7, w: 24, h: 14 });
});
