import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generate } from "../src/core/cell.ts";
import { defaultParams } from "../src/core/params.ts";
import { route } from "../src/core/route.ts";
import { circuit, templateSchematic, terminals, type Device, type Point, type Schematic } from "../src/core/schematic.ts";
import type { CellType, Rules } from "../src/core/types.ts";

const RULES = JSON.parse(readFileSync(new URL("../rules/demo.rules.json", import.meta.url), "utf8")) as Rules;
const dev = (id: string, kind: "nmos" | "pmos", x: number, y: number): Device => ({ id, kind, name: `M${id}`, x, y, rot: 0, flip: false, w: 4, l: 2 });
const wired = (s: Schematic, points: Point[]): Schematic => ({ ...s, wires: [...s.wires, { id: "w999", points }] });
const orthogonalOnly = (points: Point[]) => points.every((p, i) => !i || p.x === points[i - 1]!.x || p.y === points[i - 1]!.y);

/** Les bornes regroupées par nœud. */
function groups(s: Schematic, points: Point[]): string[] {
  const c = circuit(s), by = new Map<string, number[]>();
  points.forEach((p, i) => { const n = c.netAt(p) ?? `?${i}`; (by.get(n) ?? by.set(n, []).get(n)!).push(i); });
  return [...by.values()].map(g => g.join(" ")).sort();
}

test("points alignés : un fil droit ; sinon un seul coude quand rien ne gêne", () => {
  const s: Schematic = { devices: [], pins: [], wires: [] };
  assert.deepEqual(route(s, { x: 0, y: 0 }, { x: 8, y: 0 }), [{ x: 0, y: 0 }, { x: 8, y: 0 }]);
  assert.equal(route(s, { x: 0, y: 0 }, { x: 8, y: 5 }).length, 3);
});

test("le fil contourne un transistor placé sur son chemin et ne touche aucune de ses bornes", () => {
  const s: Schematic = { devices: [dev("1", "pmos", 0, 0), dev("2", "nmos", 10, 0), dev("3", "nmos", 20, 0)], pins: [], wires: [] };
  const from = terminals(s.devices[0]!).g, to = { x: 26, y: 0 };
  const path = route(s, from, to);
  assert.ok(orthogonalOnly(path));
  const c = circuit(wired(s, path));
  const net = c.netAt(from);
  for (const d of s.devices.slice(1)) for (const p of Object.values(terminals(d))) assert.notEqual(c.netAt(p), net);
});

test("aucune liaison involontaire : relier deux bornes d'un schéma chargé ne réunit que ces deux nœuds", () => {
  const problems: string[] = [];
  for (const type of ["INV", "NAND", "NOR", "TGATE"] as CellType[]) {
    const s = templateSchematic(generate({ ...defaultParams(RULES, type), inputs: 3 }, RULES).topology);
    const points: Point[] = [...s.devices.flatMap(d => Object.values(terminals(d))), ...s.pins];
    const before = circuit(s);
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
      const a = points[i]!, b = points[j]!, na = before.netAt(a)!, nb = before.netAt(b)!;
      if (na === nb) continue;
      const path = route(s, a, b);
      if (!orthogonalOnly(path)) problems.push(`${type} ${i}-${j} : fil en biais`);
      const expected = new Map<string, number[]>();
      points.forEach((p, k) => { const n = before.netAt(p) === nb ? na : before.netAt(p)!; (expected.get(n) ?? expected.set(n, []).get(n)!).push(k); });
      const want = [...expected.values()].map(g => g.join(" ")).sort(), got = groups(wired(s, path), points);
      if (JSON.stringify(want) !== JSON.stringify(got)) problems.push(`${type} : relier ${na} à ${nb} (${i}-${j}) réunit d'autres nœuds`);
    }
  }
  assert.deepEqual(problems.slice(0, 5), [], `${problems.length} cas`);
});

test("rejoindre un fil existant en son milieu", () => {
  const s: Schematic = { devices: [], pins: [{ id: "p1", kind: "input", name: "A", x: 0, y: 0 }, { id: "p2", kind: "input", name: "B", x: 0, y: 10 }],
    wires: [{ id: "w1", points: [{ x: 0, y: 0 }, { x: 12, y: 0 }] }] };
  const path = route(s, { x: 0, y: 10 }, { x: 6, y: 0 });
  assert.deepEqual(path[path.length - 1], { x: 6, y: 0 });
  assert.ok(circuit(wired(s, path)).erc.some(e => /« A » et « B » sont reliés|« B » et « A » sont reliés/.test(e.message)));
});
