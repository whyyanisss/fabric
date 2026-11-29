import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { autoLayout } from "../src/core/autoroute.ts";
import { analyze, blankCell, generate } from "../src/core/cell.ts";
import { defaultParams } from "../src/core/params.ts";
import { circuit, templateSchematic, type Schematic } from "../src/core/schematic.ts";
import type { CellType, Rules } from "../src/core/types.ts";
import { ADDER, AOI21, LATCH, MUX2, OAI22, XOR } from "./circuits.ts";

const RULES = JSON.parse(readFileSync(new URL("../rules/demo.rules.json", import.meta.url), "utf8")) as Rules;

/** Layout automatique, puis vérification indépendante par l'analyse de la cellule. */
function check(name: string, s: Schematic): string | null {
  const result = autoLayout(circuit(s), RULES, name);
  const a = analyze({ ...blankCell(RULES, name), schematic: s, layout: result.layout });
  const problem = a.drc[0]?.message ?? a.lvs.issues[0]?.message;
  assert.equal(result.complete, !problem, `${name} : le drapeau « complet » ment (${problem})`);
  return problem ? `${name} : ${problem} [non routés : ${result.unrouted.join(", ") || "aucun"} ; DRC ${a.drc.length}, LVS ${a.lvs.issues.length}]` : null;
}

test("layout automatique : tous les modèles, avec plusieurs tailles — DRC vide et LVS correct", () => {
  const bad: string[] = [];
  for (const type of ["INV", "NAND", "NOR", "TGATE"] as CellType[])
    for (const inputs of type === "NAND" || type === "NOR" ? [2, 3, 4] : [1])
      for (const [wn, wp, l, seriesCompensation] of [[4, 8, 2, false], [4, 4, 2, true], [10, 20, 5, false]] as const) {
        const g = generate({ ...defaultParams(RULES, type), inputs, wn, wp, l, seriesCompensation }, RULES);
        const p = check(`${g.topology.name} W=${wn}/${wp} L=${l}`, templateSchematic(g.topology));
        if (p) bad.push(p);
      }
  assert.deepEqual(bad, []);
});

for (const [name, s] of [["AOI21", AOI21], ["OAI22", OAI22], ["MUX2", MUX2], ["XOR", XOR], ["LATCH", LATCH], ["ADDER", ADDER]] as const) {
  test(`layout automatique : ${name} (${s.devices.length} transistors)`, () => {
    assert.deepEqual(circuit(s).erc.filter(e => e.level === "error"), []);
    assert.equal(check(name, s), null);
  });
}
