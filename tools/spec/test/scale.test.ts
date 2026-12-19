import { test } from "node:test";
import assert from "node:assert/strict";
import { scaledObject } from "../src/core/model/scaleOps.ts";
import type { SpecObject } from "../src/core/model/types.ts";

const obj = (type: string, props: Record<string, unknown> = {}) => ({ type, x: 20, y: 30, w: 20, h: 10, rot: 0, props, style: {} }) as unknown as SpecObject;
const anchor = { x: 10, y: 10 };

test("agrandir une sélection : positions et tailles suivent autour du coin fixe", () => {
  const b = scaledObject(obj("block", { ports: [{ id: "p", name: "a", dir: "in", width: 1, side: "left", t: 0.4 }] }), anchor, 2);
  assert.deepEqual([b.x, b.y, b.w, b.h, (b.props.ports as { t: number }[])[0]!.t], [30, 50, 40, 20, 0.4]);
  const t = scaledObject(obj("text"), anchor, 2);
  assert.deepEqual([t.x, t.w, t.h], [30, 40, 10]);
  const w = scaledObject(obj("connector", { from: { x: 20, y: 20 }, to: { obj: "o", port: "p" }, waypoints: [[15, 10]] }), anchor, 2);
  assert.deepEqual([w.props.from, w.props.to, w.props.waypoints], [{ x: 30, y: 30 }, { obj: "o", port: "p" }, [[20, 10]]]);
});
