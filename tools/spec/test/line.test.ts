import test from "node:test";
import assert from "node:assert/strict";
import { endOfLine, lineStarts, startOfLine } from "../src/webview/editor/line.ts";

/** Texte à chasse fixe de `width` caractères par ligne. */
const wrapped = (width: number) => (i: number) => { const row = Math.floor(i / width); return { left: (i % width) * 8, top: row * 20, bottom: row * 20 + 16 }; };

test("les lignes sont celles qu'on voit, retours automatiques compris", () => {
  const s = lineStarts(25, wrapped(10));
  assert.deepEqual(s, [0, 10, 20]);
  assert.equal(startOfLine(s, 14), 10);
  assert.equal(endOfLine(s, 25, 14, false), 20);
  assert.equal(endOfLine(s, 25, 22, false), 25);
});

test("une ligne déjà prise s'étend à la suivante", () => {
  const s = lineStarts(25, wrapped(10));
  assert.equal(endOfLine(s, 25, 10, true), 10);
  assert.equal(endOfLine(s, 25, 10, false), 20);
});

test("lignes vides, et exposant qui n'est pas une ligne", () => {
  const rows = [0, 20, 40];
  assert.deepEqual(lineStarts(2, i => ({ left: 0, top: rows[i]!, bottom: rows[i]! + 16 })), [0, 1, 2]);
  assert.deepEqual(lineStarts(2, i => ({ left: i * 8, top: i === 1 ? -5 : 0, bottom: i === 1 ? 6 : 16 })), [0]);
});
