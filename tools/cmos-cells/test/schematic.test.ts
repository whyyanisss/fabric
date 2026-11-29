import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyze, blankCell, generate, newCell, parseCell, serializeCell, type CellFile } from "../src/core/cell.ts";
import { drc } from "../src/core/drc.ts";
import { extract, subtract } from "../src/core/extract.ts";
import { defaultParams } from "../src/core/params.ts";
import { place } from "../src/core/place.ts";
import { circuit, emptySchematic, moveItems, templateSchematic, terminals, type DeviceKind, type Schematic } from "../src/core/schematic.ts";
import type { CellParams, CellType, Layer, Rules, Shape } from "../src/core/types.ts";

const RULES = JSON.parse(readFileSync(new URL("../rules/demo.rules.json", import.meta.url), "utf8")) as Rules;
const P = (type: CellType, extra: Partial<CellParams> = {}): CellParams => ({ ...defaultParams(RULES, type), ...extra });

/** Toutes les combinaisons de modèles. */
const ALL: CellParams[] = (["INV", "NAND", "NOR", "TGATE"] as CellType[]).flatMap(type =>
  (type === "NAND" || type === "NOR" ? [2, 3, 4] : [1]).flatMap(inputs =>
    [false, true].flatMap(seriesCompensation =>
      ([[4, 4, 2], [4, 8, 2], [7, 13, 3]] as const).map(([wn, wp, l]) => P(type, { inputs, seriesCompensation, wn, wp, l })))));

const label = (p: CellParams) => `${p.type}${p.inputs} W=${p.wn}/${p.wp} L=${p.l}${p.seriesCompensation ? " comp" : ""}`;
const mos = (m: { name: string; kind: string; gate: string; drain: string; source: string; w: number; l: number }) =>
  `${m.name} ${m.kind} ${m.gate} ${[m.drain, m.source].sort().join("/")} ${m.w} ${m.l}`;

/** Schéma décrit en texte : [type, grille, borne haute, borne basse] — relié par les noms de nœuds. */
function netSchematic(list: [DeviceKind, string, string, string][], inputs: string[], outputs: string[]): Schematic {
  const s = emptySchematic();
  let n = 0;
  const pin = (name: string, x: number, y: number) => {
    const kind = name === "VDD" ? "vdd" : name === "GND" ? "gnd" : "label";
    s.pins.push({ id: `p${++n}`, kind, name, x, y });
  };
  inputs.forEach((name, i) => s.pins.push({ id: `p${++n}`, kind: "input", name, x: -20, y: i * 4 }));
  outputs.forEach((name, i) => s.pins.push({ id: `p${++n}`, kind: "output", name, x: -30, y: i * 4 }));
  list.forEach(([kind, g, top, bottom], i) => {
    const d = { id: `d${i + 1}`, kind, name: `M${kind[0]!.toUpperCase()}${i + 1}`, x: i * 10, y: 20, rot: 0 as const, flip: false, w: kind === "pmos" ? 8 : 4, l: 2 };
    s.devices.push(d);
    const t = terminals(d);
    pin(g, t.g.x, t.g.y);
    pin(top, d.x + 1, d.y - 2);
    pin(bottom, d.x + 1, d.y + 2);
  });
  return s;
}

/** Y = /(A·B + C) */
const AOI21 = netSchematic([
  ["pmos", "A", "VDD", "x"], ["pmos", "B", "VDD", "x"], ["pmos", "C", "x", "Y"],
  ["nmos", "A", "Y", "y"], ["nmos", "B", "y", "GND"], ["nmos", "C", "Y", "GND"]
], ["A", "B", "C"], ["Y"]);

/** XOR à 8 transistors (deux inverseurs d'entrée, deux branches complexes). */
const XOR = netSchematic([
  ["pmos", "A", "VDD", "An"], ["nmos", "A", "An", "GND"], ["pmos", "B", "VDD", "Bn"], ["nmos", "B", "Bn", "GND"],
  ["pmos", "A", "VDD", "p1"], ["pmos", "Bn", "p1", "Y"], ["pmos", "An", "VDD", "p2"], ["pmos", "B", "p2", "Y"],
  ["nmos", "A", "Y", "n1"], ["nmos", "B", "n1", "GND"], ["nmos", "An", "Y", "n2"], ["nmos", "Bn", "n2", "GND"]
], ["A", "B"], ["Y"]);

test("modèles : le schéma dessiné décrit la même cellule que la topologie, sans erreur ERC", () => {
  for (const p of ALL) {
    const g = generate(p, RULES);
    const c = circuit(templateSchematic(g.topology), { n: p.bulkN, p: p.bulkP });
    assert.deepEqual(c.erc, [], label(p));
    assert.deepEqual(c.ports, g.topology.ports, label(p));
    const names = (x: string) => x; // les nœuds internes sont renommés : on compare leur structure
    const internal = new Map<string, string>();
    const canon = (net: string) => (c.ports.includes(net) ? names(net) : internal.get(net) ?? net);
    // Renommage des nœuds internes de la topologie vers ceux du schéma, transistor par transistor.
    for (const m of g.topology.transistors) {
      const d = c.transistors.find(t => t.name === m.name)!;
      for (const [a, b] of [[m.drain, d.drain], [m.source, d.source]] as const) if (!c.ports.includes(b)) internal.set(b, a);
    }
    assert.deepEqual(c.transistors.map(t => mos({ ...t, drain: canon(t.drain), source: canon(t.source) })).sort(), g.topology.transistors.map(mos).sort(), label(p));
  }
});

test("LVS : tous les layouts routés des modèles correspondent à leur schéma", () => {
  const bad: string[] = [];
  for (const p of ALL) {
    const a = analyze(newCell(RULES, p));
    if (!a.lvs.match) bad.push(`${label(p)} : ${a.lvs.issues[0]?.message}`);
  }
  assert.deepEqual(bad, []);
});

test("ERC : grille en l'air, court-circuit VDD-GND, fils qui se croisent sans se relier", () => {
  const s = templateSchematic(generate(P("INV"), RULES).topology);
  const open = circuit({ ...s, pins: s.pins.filter(p => p.name !== "A"), wires: s.wires.filter(w => w.points[0]!.y !== w.points[w.points.length - 1]!.y || w.points[0]!.x > 6) });
  assert.ok(open.erc.some(e => /grille n'est reliée à rien/.test(e.message)), JSON.stringify(open.erc));
  const vdd = s.pins.find(p => p.kind === "vdd")!, gnd = s.pins.find(p => p.kind === "gnd")!;
  const shorted = circuit({ ...s, wires: [...s.wires, { id: "w99", points: [vdd, { x: 40, y: vdd.y }, { x: 40, y: gnd.y }, gnd] }] });
  assert.ok(shorted.erc.some(e => /« VDD » et « GND » sont reliés/.test(e.message)), JSON.stringify(shorted.erc));
  const cross: Schematic = { devices: [], pins: [{ id: "p1", kind: "input", name: "A", x: 0, y: 5 }, { id: "p2", kind: "input", name: "B", x: 5, y: 0 }], wires: [
    { id: "w1", points: [{ x: 0, y: 5 }, { x: 10, y: 5 }] }, { id: "w2", points: [{ x: 5, y: 0 }, { x: 5, y: 10 }] }] };
  assert.deepEqual(circuit(cross).erc.filter(e => /Court-circuit/.test(e.message)), []);
  const joined = { ...cross, wires: [cross.wires[0]!, { id: "w2", points: [{ x: 5, y: 0 }, { x: 5, y: 5 }] }] };
  assert.ok(circuit(joined).erc.some(e => /Court-circuit/.test(e.message)));
});

test("déplacer un transistor garde ses fils reliés, à angle droit", () => {
  const s = templateSchematic(generate(P("NAND"), RULES).topology);
  const before = circuit(s).transistors.map(mos);
  const moved = moveItems(s, new Set([s.devices[0]!.id, s.devices[3]!.id]), -3, 1);
  assert.deepEqual(circuit(moved).transistors.map(mos), before);
  for (const w of moved.wires) for (let i = 1; i < w.points.length; i++) {
    const a = w.points[i - 1]!, b = w.points[i]!;
    assert.ok(a.x === b.x || a.y === b.y, `fil ${w.id} en biais`);
  }
});

test("placement : DRC vide, tous les transistors reconnus avec leurs W/L, liaisons à faire signalées, aucun court-circuit", () => {
  const cases: [string, Schematic][] = [["AOI21", AOI21], ["XOR", XOR], ...(["INV", "NAND", "NOR", "TGATE"] as CellType[]).map(t => [t, templateSchematic(generate(P(t, { inputs: 4 }), RULES).topology)] as [string, Schematic])];
  for (const [name, s] of cases) {
    const c = circuit(s);
    assert.deepEqual(c.erc.filter(e => e.level === "error"), [], name);
    const layout = place(c, RULES, name);
    assert.deepEqual(drc(layout, RULES).map(e => e.message), [], name);
    const x = extract(layout);
    assert.deepEqual(x.faults, [], name);
    assert.deepEqual(x.transistors.map(t => `${t.kind} ${t.w} ${t.l}`).sort(), c.transistors.map(t => `${t.kind} ${t.w} ${t.l}`).sort(), name);
    const a = analyze({ ...blankCell(RULES, name), schematic: s, layout });
    assert.equal(a.lvs.match, false, name);
    assert.deepEqual(a.lvs.issues.filter(i => i.kind !== "open").map(i => i.message), [], name);
    assert.ok(a.lvs.issues.length > 0 && a.lvs.flylines.length > 0, name);
  }
});

/** Routage à la main d'un inverseur placé, comme le ferait l'utilisateur. */
function routedInverter(): CellFile {
  const s = templateSchematic(generate(P("INV"), RULES).topology);
  const layout = place(circuit(s), RULES, "INV");
  let n = 1000;
  const add = (layer: Layer, x: number, y: number, w: number, h: number): void => { layout.shapes.push({ id: `s${++n}`, layer, x, y, w, h }); };
  const diff = (l: Layer) => layout.shapes.find(r => r.layer === l)!;
  const pads = (net: string) => layout.shapes.filter(r => r.layer === "metal1" && r.net === net && r.group?.startsWith("d"));
  const inside = (a: Shape, b: Shape) => a.y >= b.y - 1 && a.y < b.y + b.h;
  const pdiff = diff("pdiff"), ndiff = diff("ndiff");
  const vddPad = pads("VDD")[0]!, gndPad = pads("GND")[0]!;
  const yP = pads("Y").find(r => inside(r, pdiff))!, yN = pads("Y").find(r => inside(r, ndiff))!;
  const rail = RULES.cell.railWidth, gndRail = layout.shapes.find(r => r.group === "port:GND")!;
  add("metal1", vddPad.x, rail - 1, vddPad.w, vddPad.y - rail + 2);
  add("metal1", gndPad.x, gndPad.y, gndPad.w, gndRail.y - gndPad.y + 1);
  // Sortie : verticale entre les deux rangées puis vers le plot Y.
  add("metal1", yP.x, yP.y, yP.w, yN.y + yN.h - yP.y);
  const outPad = layout.shapes.find(r => r.group === "port:Y")!;
  add("metal1", yP.x, outPad.y, outPad.x - yP.x + 1, outPad.h);
  // Entrée : polysilicium entre les deux grilles, prise de contact à gauche, métal jusqu'au plot A.
  const [g1, g2] = layout.shapes.filter(r => r.layer === "poly");
  const upper = g1!.y < g2!.y ? g1! : g2!, lower = upper === g1 ? g2! : g1!;
  assert.equal(upper.x, lower.x, "grilles alignées");
  add("poly", upper.x, upper.y + upper.h - 1, upper.w, lower.y - upper.y - upper.h + 2);
  const inPad = layout.shapes.find(r => r.group === "port:A")!;
  add("poly", upper.x - 4, inPad.y, 5, 4);
  add("contact", upper.x - 3, inPad.y + 1, 2, 2);
  add("metal1", inPad.x, inPad.y, upper.x - inPad.x, 4);
  return { ...blankCell(RULES, "INV"), schematic: s, layout };
}

test("routage manuel complet d'un inverseur placé : LVS correct et DRC vide", () => {
  const cell = routedInverter(), a = analyze(cell);
  assert.deepEqual(a.lvs.issues.map(i => i.message), []);
  assert.equal(a.lvs.match, true);
  assert.deepEqual(a.drc.map(e => e.message), []);
});

test("LVS : court-circuit, liaison manquante et mauvaise taille sont nommés", () => {
  const cell = routedInverter();
  const outPad = cell.layout.shapes.find(r => r.group === "port:Y")!;
  const short = analyze({ ...cell, layout: { ...cell.layout, shapes: [...cell.layout.shapes, { id: "x1", layer: "metal1", x: outPad.x, y: 0, w: 4, h: outPad.y + 1 }] } });
  assert.ok(short.lvs.issues.some(i => i.kind === "short" && /« VDD » et « Y »/.test(i.message)), JSON.stringify(short.lvs.issues));
  // On retire la liaison au rail GND.
  const gnd = analyze({ ...cell, layout: { ...cell.layout, shapes: cell.layout.shapes.filter(r => r.id !== "s1002") } });
  assert.ok(gnd.lvs.issues.some(i => i.kind === "open" && /Nœud « GND » à relier/.test(i.message)), JSON.stringify(gnd.lvs.issues));
  assert.equal(gnd.lvs.flylines.length, 1);
  const bigger = analyze({ ...cell, schematic: { ...cell.schematic, devices: cell.schematic.devices.map(d => (d.kind === "nmos" ? { ...d, w: 9 } : d)) } });
  assert.ok(bigger.lvs.issues.some(i => /W\/L = 4\/2 λ dans le layout, 9\/2 λ dans le schéma/.test(i.message)), JSON.stringify(bigger.lvs.issues));
});

test("métal 2 : un via relie les deux métaux, sans via ils sont isolés", () => {
  const base = { ...newCell(RULES, P("INV")) };
  const y = base.layout.shapes.find(s => s.layer === "metal1" && s.net === "Y")!;
  const m2: Shape = { id: "m2", layer: "metal2", x: y.x, y: y.y, w: 4, h: 4 };
  const without = extract({ ...base.layout, shapes: [...base.layout.shapes, m2] });
  const net = (x: ReturnType<typeof extract>, id: string) => x.conductors.find(k => k.shape === id)!.net;
  assert.notEqual(net(without, "m2"), net(without, y.id));
  const withVia = extract({ ...base.layout, shapes: [...base.layout.shapes, m2, { id: "v", layer: "via1", x: y.x + 1, y: y.y + 1, w: 2, h: 2 }] });
  assert.equal(net(withVia, "m2"), net(withVia, y.id));
});

test("fichiers : version 1 convertie (schéma reconstruit), anciennes règles complétées, aller-retour version 2", () => {
  const cell = newCell(RULES, P("NAND"));
  const { via1: _a, metal2: _b, ...oldLayers } = RULES.layers;
  const v1 = { format: "cmos-cell", version: 1, params: P("NAND"), rules: { ...RULES, layers: oldLayers }, layout: cell.layout, edited: false };
  const up = parseCell(JSON.stringify(v1));
  assert.equal(up.version, 2);
  assert.ok(up.rules.layers.metal2.width > 0);
  assert.equal(analyze(up).lvs.match, true);
  const back = parseCell(serializeCell(cell));
  assert.deepEqual(back, cell);
  const blank = analyze(parseCell(serializeCell(blankCell(RULES))));
  assert.match(blank.netlist, /\.subckt CELL VDD GND/);
});

test("rectangle privé d'un autre", () => {
  assert.equal(subtract({ x: 0, y: 0, w: 10, h: 4 }, { x: 4, y: -1, w: 2, h: 6 }).length, 2);
  assert.equal(subtract({ x: 0, y: 0, w: 4, h: 4 }, { x: 9, y: 9, w: 1, h: 1 }).length, 1);
  assert.equal(subtract({ x: 0, y: 0, w: 4, h: 4 }, { x: -1, y: -1, w: 9, h: 9 }).length, 0);
});
