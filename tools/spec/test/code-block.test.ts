import { test } from "node:test";
import assert from "node:assert/strict";
import { codesOf, formatCode, mapCode, wrapAt } from "../src/webview/editor/codeBlock.ts";
import type { RtDoc } from "../src/core/text/richtext.ts";

const doc = (text: string, attrs = {}): RtDoc => ({ type: "doc", content: [{ type: "callout", attrs: { kind: "definition" }, content: [{ type: "code_block", attrs, content: [{ type: "text", text }] }] }] } as unknown as RtDoc);

test("coupure d'une ligne trop longue : la suite est en retrait de deux colonnes", () => {
  assert.deepEqual(wrapAt("a".repeat(25), 10, 4), [10, 18]);
  assert.deepEqual(wrapAt("a".repeat(10), 10, 4), []);
});

test("réglages d'un bloc, même au fond d'un bloc de cours", () => {
  const d = mapCode(doc("x"), (_p, n) => ({ ...n, attrs: { ...n.attrs, language: "c", lineNumbers: true } }));
  assert.deepEqual(codesOf(d), [{ language: "c", source: "x", lineNumbers: true }]);
  assert.equal(mapCode(d, (_p, n) => n), d, "rien de changé : le même objet");
});

test("formatage à la validation : seulement le code modifié, et si le réglage le veut", () => {
  const src = "loop: add eax, 1 ; un\nmov ebx, eax ; deux", on = doc(src, { language: "nasm" }), empty = doc("");
  assert.notEqual(codesOf(formatCode(on, empty))[0]!.source, src);
  assert.equal(codesOf(formatCode(on, on))[0]!.source, src);
  assert.equal(codesOf(formatCode(doc(src, { language: "nasm", autoFormat: false }), empty))[0]!.source, src);
});
