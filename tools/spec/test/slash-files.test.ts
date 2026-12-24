import assert from "node:assert/strict";
import { test } from "node:test";
import { readPages, sayPages } from "../src/webview/editor/files.ts";

test("pages tapées : numéros, intervalles, ordre écrit, bornes du document", () => {
  assert.deepEqual(readPages("5-7, 12", 34), [5, 6, 7, 12]);
  assert.deepEqual(readPages("12 5", 34), [12, 5]);
  assert.deepEqual(readPages("7-5", 34), [7, 6, 5]);
  assert.deepEqual(readPages("30-99", 32), [30, 31, 32]);
  assert.deepEqual(readPages("5-", 34), [5]);
  assert.deepEqual(readPages("0, 40", 34), []);
  assert.equal(readPages("bypass 2", 34), null);
  assert.equal(readPages("", 34), null);
  assert.equal(readPages("- ,", 34), null);
});

test("pages choisies, dites en court", () => {
  assert.equal(sayPages([5, 6, 7, 12]), "5–7, 12");
  assert.equal(sayPages([5, 6]), "5, 6");
  assert.equal(sayPages([12, 3]), "12, 3");
});
