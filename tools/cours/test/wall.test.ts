import { test } from "node:test";
import assert from "node:assert/strict";
import { below, rowsOf } from "../src/wall.ts";

const at = (left: number, top: number, w = 100) => ({ left, right: left + w, top });
// Trois pages, puis deux, plus larges.
const wall = [at(0, 0), at(110, 0), at(220, 0), at(0, 90, 150), at(160, 90, 150)];

test("rangées et voisines du dessus et du dessous", () => {
  assert.deepEqual(rowsOf(wall), [[0, 1, 2], [3, 4]]);
  assert.equal(below(wall, 0, 1), 3);
  assert.equal(below(wall, 2, 1), 4);
  assert.equal(below(wall, 4, -1), 2);
  assert.equal(below(wall, 1, -1), 1);
  assert.equal(below(wall, 4, 1), 4);
});
