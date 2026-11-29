import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { generate, newCell, parseCell, serializeCell, ParamError } from "../src/core/cell.ts";
import { defaultParams, validateRules } from "../src/core/params.ts";
import { parseLayout, serializeLayout } from "../src/core/layout.ts";
import { checkSubcktSyntax } from "../src/core/netlist.ts";
import { drc } from "../src/core/drc.ts";
import type { CellParams, CellType, Rules } from "../src/core/types.ts";

/** Critères d'acceptation T1 à T8 du cahier des charges (§ 6). */

const RULES = JSON.parse(readFileSync(new URL("../rules/demo.rules.json", import.meta.url), "utf8")) as Rules;
const P = (type: CellType, extra: Partial<CellParams> = {}): CellParams => ({ ...defaultParams(RULES, type), ...extra });
const series = (g: ReturnType<typeof generate>, kind: "nmos" | "pmos") => {
  // Pile en série : chaque transistor partage un nœud interne avec le suivant, un seul touche le rail.
  const ms = g.topology.transistors.filter(m => m.kind === kind);
  const rail = kind === "nmos" ? "GND" : "VDD";
  return ms.filter(m => m.source === rail || m.drain === rail).length === 1 && ms.filter(m => m.drain === "Y" || m.source === "Y").length === 1;
};
const parallel = (g: ReturnType<typeof generate>, kind: "nmos" | "pmos") => {
  const rail = kind === "nmos" ? "GND" : "VDD";
  return g.topology.transistors.filter(m => m.kind === kind).every(m => [m.drain, m.source].sort().join() === [rail, "Y"].sort().join());
};

test("les règles de démonstration sont valides", () => {
  assert.deepEqual(validateRules(RULES), []);
});

test("T1 : INV, valeurs par défaut → 2 transistors, DRC vide", () => {
  const g = generate(P("INV"), RULES);
  assert.equal(g.topology.transistors.length, 2);
  assert.deepEqual(g.drc, []);
  assert.equal(g.topology.name, "INV");
});

test("T2 : NAND N=2 → 4 transistors, 2 NMOS en série, 2 PMOS en parallèle", () => {
  const g = generate(P("NAND", { inputs: 2 }), RULES);
  assert.equal(g.topology.transistors.length, 4);
  assert.ok(series(g, "nmos"), "NMOS en série");
  assert.ok(parallel(g, "pmos"), "PMOS en parallèle");
  assert.deepEqual(g.drc, []);
});

test("T3 : NOR N=3 → 6 transistors, 3 PMOS en série", () => {
  const g = generate(P("NOR", { inputs: 3 }), RULES);
  assert.equal(g.topology.transistors.length, 6);
  assert.equal(g.topology.transistors.filter(m => m.kind === "pmos").length, 3);
  assert.ok(series(g, "pmos"), "PMOS en série");
  assert.ok(parallel(g, "nmos"), "NMOS en parallèle");
  assert.deepEqual(g.drc, []);
});

test("T4 : TGATE → 2 transistors, signaux CMD et CMD_bar présents", () => {
  const g = generate(P("TGATE"), RULES);
  assert.equal(g.topology.transistors.length, 2);
  assert.ok(g.topology.ports.includes("CMD") && g.topology.ports.includes("CMD_bar"));
  assert.match(g.netlist, /\bCMD\b/);
  assert.match(g.netlist, /\bCMD_bar\b/);
  assert.ok(g.layout.labels.some(l => l.text === "CMD") && g.layout.labels.some(l => l.text === "CMD_bar"));
  assert.deepEqual(g.drc, []);
});

test("T5 : W_n sous le minimum → refus avec message explicite", () => {
  assert.throws(() => generate(P("INV", { wn: 2 }), RULES), (e: unknown) => {
    assert.ok(e instanceof ParamError);
    assert.match(e.errors[0]!, /W_n = 2 λ est sous le minimum de la règle \(4 λ/);
    return true;
  });
  assert.throws(() => generate(P("INV", { wn: 3 }), RULES), /minimum de la règle \(4 λ : contact/);
  assert.throws(() => generate(P("NAND", { inputs: 5 }), RULES), /entier de 2 à 4/);
  assert.throws(() => generate(P("INV", { name: "2bad" }), RULES), /identifiant SPICE/);
});

test("T6 : netlist générée — syntaxe correcte (et lue par ngspice s'il est installé)", () => {
  const cells: CellParams[] = [P("INV"), P("NAND", { inputs: 3 }), P("NOR", { inputs: 4 }), P("TGATE")];
  for (const c of cells) {
    const text = generate(c, RULES).netlist;
    assert.deepEqual(checkSubcktSyntax(text), [], text);
    assert.match(text, /\.subckt \w+ (\w+ )+VDD GND/);
  }
  const probe = spawnSync("ngspice", ["-v"], { encoding: "utf8" });
  if (probe.error) return; // ngspice absent : contrôle interne seulement
  const dir = mkdtempSync(join(tmpdir(), "cmos-"));
  const net = generate(P("NAND", { inputs: 2 }), RULES).netlist;
  const deck = `* T6\n.model nmos nmos level=1\n.model pmos pmos level=1\n${net}\nX1 a b y vdd 0 NAND2\nV1 vdd 0 1.8\nVa a 0 1.8\nVb b 0 0\n.op\n.end\n`;
  writeFileSync(join(dir, "t6.cir"), deck);
  const r = spawnSync("ngspice", ["-b", join(dir, "t6.cir")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /error/i);
});

test("T7 : layout exporté en JSON → réouverture, formes identiques", () => {
  const cell = newCell(RULES, P("NOR", { inputs: 2 }));
  const back = parseLayout(serializeLayout(cell.layout));
  assert.deepEqual(back.shapes, cell.layout.shapes);
  const reopened = parseCell(serializeCell(cell));
  assert.deepEqual(reopened.layout, cell.layout);
  assert.throws(() => parseLayout('{"format":"autre"}'), /layout-lambda/);
});

test("T8 : compensation série active → W du NMOS en série = N × W_n", () => {
  for (const n of [2, 3, 4]) {
    const g = generate(P("NAND", { inputs: n, seriesCompensation: true }), RULES);
    for (const m of g.topology.transistors.filter(t => t.kind === "nmos")) assert.equal(m.w, n * P("NAND").wn);
    const nor = generate(P("NOR", { inputs: n, seriesCompensation: true }), RULES);
    for (const m of nor.topology.transistors.filter(t => t.kind === "pmos")) assert.equal(m.w, n * P("NOR").wp);
  }
  // Sans compensation (défaut, § 8) : W_n inchangé.
  const plain = generate(P("NAND", { inputs: 3 }), RULES);
  for (const m of plain.topology.transistors.filter(t => t.kind === "nmos")) assert.equal(m.w, P("NAND").wn);
});

test("DRC vide pour toutes les cellules, avec et sans compensation, plusieurs tailles", () => {
  const bad: string[] = [];
  for (const type of ["INV", "NAND", "NOR", "TGATE"] as CellType[])
    for (const inputs of type === "NAND" || type === "NOR" ? [2, 3, 4] : [1])
      for (const seriesCompensation of [false, true])
        for (const [wn, wp, l] of [[4, 4, 2], [4, 8, 2], [7, 13, 3], [10, 20, 5]] as const) {
          const g = generate(P(type, { inputs, seriesCompensation, wn, wp, l }), RULES);
          if (g.drc.length) bad.push(`${g.topology.name} W=${wn}/${wp} L=${l}${seriesCompensation ? " comp" : ""} : ${g.drc[0]!.message}`);
        }
  assert.deepEqual(bad, []);
});

test("DRC : une forme déplacée trop près d'une autre est signalée ; une forme trop fine aussi", () => {
  const cell = newCell(RULES, P("INV"));
  const poly = cell.layout.shapes.find(s => s.layer === "poly")!;
  const narrow = { ...cell.layout, shapes: [...cell.layout.shapes, { id: "x1", layer: "poly" as const, x: poly.x + poly.w + 1, y: poly.y + 4, w: 1, h: 6 }] };
  const errs = drc(narrow, RULES);
  assert.ok(errs.some(e => e.rule === "width" && e.shapes.includes("x1")));
  assert.ok(errs.some(e => e.rule === "spacing" && e.shapes.includes("x1")));
});

test("bulk paramétrable : nœud personnalisé ajouté aux ports", () => {
  const g = generate(P("INV", { bulkN: "VSUB" }), RULES);
  assert.ok(g.topology.ports.includes("VSUB"));
  assert.match(g.netlist, /^MN1 Y A GND VSUB nmos/m);
});
