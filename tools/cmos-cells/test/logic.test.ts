import { test } from "node:test";
import assert from "node:assert/strict";
import { expression, expressionText, simulate, tableText, truthTable, type Bit } from "../src/core/logic.ts";
import { circuit, templateSchematic, type Schematic } from "../src/core/schematic.ts";
import { topology } from "../src/core/topology.ts";
import type { CellParams, CellType } from "../src/core/types.ts";
import { ADDER, AOI21, LATCH, MUX2, netSchematic, OAI22, XOR } from "./circuits.ts";

const P = (type: CellType, inputs = 2): CellParams => ({ type, inputs, wn: 4, wp: 8, l: 2, seriesCompensation: false, name: "", bulkN: "GND", bulkP: "VDD" });
const template = (type: CellType, inputs?: number) => circuit(templateSchematic(topology(P(type, inputs))));
const column = (s: Schematic, k = 0) => truthTable(circuit(s))!.rows.map(r => r.outputs[k]!.level).join("");
const bit = (v: boolean) => (v ? 1 : 0);

test("modèles : chaque cellule fait ce que dit son nom, avec des niveaux francs", () => {
  for (const [type, n, gate] of [["INV", 1, "INV"], ["NAND", 2, "NAND2"], ["NAND", 4, "NAND4"], ["NOR", 2, "NOR2"], ["NOR", 3, "NOR3"]] as const) {
    const t = truthTable(template(type, n))!;
    assert.equal(expression(t, 0)!.gate, gate);
    assert.ok(t.rows.every(r => !r.fight && !r.outputs[0]!.weak), gate);
  }
});

test("portes complexes : comparées à leur équation, ligne par ligne", () => {
  const check = (s: Schematic, f: (...b: boolean[]) => boolean, k = 0) => {
    const t = truthTable(circuit(s))!;
    for (const r of t.rows) assert.equal(r.outputs[k]!.level, bit(f(...r.inputs.map(Boolean))), r.inputs.join(""));
  };
  check(AOI21, (a, b, c) => !(a && b || c));
  check(OAI22, (a, b, c, d) => !((a || b) && (c || d)));
  check(XOR, (a, b) => a !== b);
  check(MUX2, (a, b, s) => (s ? b! : a!));
  check(ADDER, (a, b, c) => (Number(a) + Number(b) + Number(c)) % 2 === 1, 0);
  check(ADDER, (a, b, c) => Number(a) + Number(b) + Number(c) > 1, 1);
});

test("expressions réduites, vérifiées en les évaluant", () => {
  const text = (s: Schematic, k = 0) => expressionText(expression(truthTable(circuit(s))!, k)!);
  assert.equal(text(AOI21), "¬(A·B + C)");
  assert.equal(text(XOR), "A·¬B + ¬A·B");
  assert.equal(text(MUX2), "A·¬S + B·S");
  assert.equal(text(ADDER, 1), "A·B + A·C + B·C");
  for (const s of [AOI21, OAI22, XOR, MUX2, ADDER]) {
    const t = truthTable(circuit(s))!;
    t.outputs.forEach((_, k) => {
      const e = expression(t, k)!;
      for (const r of t.rows) {
        const value = e.terms.some(p => p.every(v => (r.inputs[t.inputs.indexOf(v.name)] === 1) !== v.not)) !== e.not;
        assert.equal(bit(value), r.outputs[k]!.level);
      }
    });
  }
});

test("porte de transmission : haute impédance quand elle est fermée", () => {
  const c = template("TGATE");
  const y = (A: Bit, CMD: Bit) => simulate(c, { A, CMD, CMD_bar: (1 - CMD) as Bit }).nets.get("Y")!;
  assert.deepEqual([y(0, 0).level, y(1, 0).level, y(0, 1).level, y(1, 1).level], ["Z", "Z", 0, 1]);
  assert.equal(y(1, 1).weak, false);
  assert.equal(expression(truthTable(c)!, 0), null);
});

test("niveaux dégradés : un NMOS seul passe mal le 1, un PMOS seul passe mal le 0", () => {
  const n = truthTable(circuit(netSchematic([["nmos", "E", "A", "Y"]], ["A", "E"], ["Y"])))!;
  assert.deepEqual(n.rows.map(r => `${r.outputs[0]!.level}${r.outputs[0]!.weak ? "faible" : ""}`), ["Z", "0", "Z", "1faible"]);
  const p = truthTable(circuit(netSchematic([["pmos", "E", "A", "Y"]], ["A", "E"], ["Y"])))!;
  assert.deepEqual(p.rows.map(r => `${r.outputs[0]!.level}${r.outputs[0]!.weak ? "faible" : ""}`), ["0faible", "Z", "1", "Z"]);
});

test("conflit entre VDD et GND signalé", () => {
  // Deux inverseurs aux sorties reliées.
  const s = netSchematic([["pmos", "A", "VDD", "Y"], ["nmos", "A", "Y", "GND"], ["pmos", "B", "VDD", "Y"], ["nmos", "B", "Y", "GND"]], ["A", "B"], ["Y"]);
  assert.deepEqual(truthTable(circuit(s))!.rows.map(r => [r.outputs[0]!.level, r.fight]), [[1, false], ["X", true], ["X", true], [0, false]]);
});

test("bascule RS : inconnue en partant de rien, elle mémorise d'un état à l'autre", () => {
  const c = circuit(LATCH);
  const q = (s: ReturnType<typeof simulate>) => `${s.nets.get("Q")!.level}${s.nets.get("Qn")!.level}`;
  assert.equal(q(simulate(c, { R: 0, S: 0 })), "XX");
  const set = simulate(c, { R: 0, S: 1 });
  assert.equal(q(set), "10");
  assert.equal(q(simulate(c, { R: 0, S: 0 }, set)), "10");
  const reset = simulate(c, { R: 1, S: 0 }, set);
  assert.equal(q(simulate(c, { R: 0, S: 0 }, reset)), "01");
});

test("anneau d'inverseurs : inconnu, et le calcul s'arrête", () => {
  const s = netSchematic([["pmos", "b", "VDD", "a"], ["nmos", "b", "a", "GND"], ["pmos", "a", "VDD", "c"], ["nmos", "a", "c", "GND"], ["pmos", "c", "VDD", "b"], ["nmos", "c", "b", "GND"]], [], ["a"]);
  const c = circuit(s), start = simulate(c, {});
  start.nets.set("a", { level: 1, weak: false });
  assert.equal(simulate(c, {}, start).nets.get("a")!.level, "X");
});

test("table absente quand elle n'a pas de sens ; texte à coller", () => {
  assert.equal(truthTable(circuit({ devices: [], pins: [], wires: [] })), null);
  assert.equal(tableText(truthTable(template("INV"))!), "A\tY\n0\t1\n1\t0\n");
  assert.equal(column(XOR), "0110");
});
