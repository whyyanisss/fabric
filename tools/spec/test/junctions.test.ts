import { test } from "node:test";
import assert from "node:assert/strict";
import { junctionDots, type JunctionWire } from "../src/core/connectors/junctions.ts";

const P = (x: number, y: number) => ({ x, y });
const free = { key: null, lead: null };
const wire = (pts: [number, number][], from: JunctionWire["ends"][0] = free, to: JunctionWire["ends"][0] = free): JunctionWire =>
  ({ pts: pts.map(([x, y]) => P(x, y)), ends: [from, to] });
const port = (key: string) => ({ key, lead: P(-1, 0) });

test("deux fils partis de la même borne : un point là où ils se séparent", () => {
  const dots = junctionDots([wire([[0, 0], [20, 0]], port("r.1")), wire([[0, 0], [10, 0], [10, 10]], port("r.1"))]).flat();
  assert.deepEqual(dots, [P(10, 0)]);
});

test("un bout libre posé au milieu d'un fil le raccorde ; un croisement non", () => {
  assert.deepEqual(junctionDots([wire([[0, 0], [20, 0]]), wire([[10, 10], [10, 0]])]).flat(), [P(10, 0)]);
  assert.deepEqual(junctionDots([wire([[0, 0], [20, 0]]), wire([[10, -10], [10, 10]])]).flat(), []);
});

test("un seul fil coudé entre deux bornes : aucun point", () => {
  assert.deepEqual(junctionDots([wire([[0, 0], [10, 0], [10, 10]], port("a"), port("b"))]).flat(), []);
});
