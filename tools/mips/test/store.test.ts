import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../src/app/store.ts";

const store = (...ops: string[]) => new Store(ops.map(op => ({ label: "", op, params: "", comment: "" })));
const ops = (s: Store) => s.rows.map(r => r.op).join(" ");

test("monter un bloc de lignes : il garde son ordre et s'arrête en haut", () => {
  const s = store("a", "b", "c", "d", "e");
  assert.equal(s.moveBy([2, 3], -1), true);
  assert.equal(ops(s), "a c d b e");
  assert.equal(s.moveBy([1, 2], -1), true);
  assert.equal(ops(s), "c d a b e");
  assert.equal(s.moveBy([0, 1], -1), false);
});

test("descendre un bloc de lignes", () => {
  const s = store("a", "b", "c", "d");
  s.moveBy([0, 1], 1);
  assert.equal(ops(s), "c a b d");
  s.moveBy([2, 3], 1);
  assert.equal(ops(s), "c a b d");
});

test("déplacer des lignes devant une autre (glisser-déposer)", () => {
  const s = store("a", "b", "c", "d", "e");
  assert.equal(s.moveTo([0, 1], 4), 2);
  assert.equal(ops(s), "c d a b e");
  assert.equal(s.moveTo([2, 4], 0), 0);
  assert.equal(ops(s), "a e c d b");
  assert.equal(s.moveTo([1], 5), 4);
  assert.equal(ops(s), "a c d b e");
  assert.equal(s.moveTo([1], 2), null, "déposer à sa place ne change rien");
  assert.equal(s.moveTo([1], 1), null);
});

test("supprimer plusieurs lignes, et annuler", () => {
  const s = store("a", "b", "c", "d");
  s.breakpoints.add(s.rows[1]!.id);
  s.selectRows([1, 2]);
  s.removeMany(s.selectedIndices());
  assert.equal(ops(s), "a d");
  assert.equal(s.selection.size, 0);
  assert.equal(s.breakpoints.size, 0);
  s.undo();
  assert.equal(ops(s), "a b c d");
  s.removeMany([0, 1, 2, 3]);
  assert.equal(s.rows.length, 1, "il reste une ligne vide");
  assert.equal(ops(s), "");
});

test("la sélection suit les lignes quand elles bougent", () => {
  const s = store("a", "b", "c");
  s.selectOnly(2);
  s.moveBy(s.targets(), -1);
  assert.deepEqual(s.selectedIndices(), [1]);
  s.selectRows([0]);
  s.selectRange(2);
  assert.deepEqual(s.selectedIndices(), [0, 1, 2]);
  s.toggleSelect(1);
  assert.deepEqual(s.selectedIndices(), [0, 2]);
  s.clearSelection();
  s.cursor = { row: 1, col: 0 };
  assert.deepEqual(s.targets(), [1], "sans sélection, la ligne du curseur est visée");
});
