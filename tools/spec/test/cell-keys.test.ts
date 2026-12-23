import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/webview/editor/schema.ts";
import { cellNewline } from "../src/webview/editor/textEditor.ts";

const p = (t: string) => schema.node("paragraph", null, [schema.text(t)]);
function run(kind: "cell" | "title", ...content: ReturnType<typeof p>[]) {
  const doc = schema.node("doc", null, content);
  let s = EditorState.create({ doc, selection: TextSelection.atEnd(doc) });
  assert.equal(cellNewline(kind)(s, tr => { s = s.apply(tr); }), true);
  return s.doc;
}

test("Maj+Entrée dans une case : à la ligne ; dans une liste, élément suivant ; dans le titre, sous-titre", () => {
  const cell = run("cell", p("a"));
  assert.equal(cell.childCount, 1);
  assert.equal(cell.firstChild!.lastChild!.type.name, "hard_break");
  assert.equal(run("title", p("a")).childCount, 2);
  const list = run("cell", schema.node("bullet_list", null, [schema.node("list_item", null, [p("a")])]));
  assert.equal(list.firstChild!.childCount, 2);
  assert.equal(run("cell", schema.node("code_block", null, [schema.text("nop")])).firstChild!.textContent, "nop\n");
});
