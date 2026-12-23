import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/webview/editor/schema.ts";
import { finishMathPair, markdownRules, mathPair, openMathPair } from "../src/webview/editor/textEditor.ts";

/** Tape `text` caractère par caractère dans un paragraphe vide, comme le ferait l'utilisateur. */
function type(text: string): unknown {
  const plugin = markdownRules();
  const view: { state: EditorState; dispatch(tr: ReturnType<EditorState["tr"]["insertText"]>): void } = {
    state: EditorState.create({ doc: schema.node("doc", null, [schema.node("paragraph")]), plugins: [plugin] }),
    dispatch(tr) { this.state = this.state.apply(tr); }
  };
  view.dispatch = view.dispatch.bind(view); // comme EditorView, qui lie sa méthode dispatch
  view.state = view.state.apply(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
  for (const ch of text) {
    const { from, to } = view.state.selection;
    const handled = (plugin.props.handleTextInput as (v: unknown, a: number, b: number, t: string) => boolean)(view, from, to, ch);
    if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
  }
  return JSON.parse(JSON.stringify(view.state.doc.toJSON())); // sans prototypes particuliers
}
const marks = (doc: any) => doc.content[0].content.map((n: any) => [n.text, (n.marks ?? []).map((m: any) => m.type)]);

test("# espace : titre ; ## : niveau 2", () => {
  assert.deepEqual((type("# Titre") as any).content[0], { type: "heading", attrs: { level: 1, folded: null, align: null }, content: [{ type: "text", text: "Titre" }] });
  assert.equal((type("## x") as any).content[0].attrs.level, 2);
});

test("- espace : liste à puces ; 1. espace : liste numérotée", () => {
  assert.equal((type("- a") as any).content[0].type, "bullet_list");
  assert.equal((type("1. a") as any).content[0].type, "ordered_list");
});

test("trois apostrophes inverses : bloc de code", () => assert.equal((type("```") as any).content[0].type, "code_block"));

test("**gras**, *italique*, `code`, ~~barré~~, ==surligné==", () => {
  assert.deepEqual(marks(type("a **gras**")), [["a ", []], ["gras", ["strong"]]]);
  assert.deepEqual(marks(type("a *it*")), [["a ", []], ["it", ["em"]]]);
  assert.deepEqual(marks(type("a `c`")), [["a ", []], ["c", ["code"]]]);
  assert.deepEqual(marks(type("a ~~b~~")), [["a ", []], ["b", ["strike"]]]);
  assert.deepEqual(marks(type("a ==h==")), [["a ", []], ["h", ["highlight"]]]);
});

test("une étoile seule ou une multiplication n'est pas une marque", () => {
  assert.deepEqual(marks(type("2 * 3 * 4")), [["2 * 3 * 4", []]]);
});

test("/formule : la paire `$…$` est fermée d'avance, composée en sortant, ôtée si elle reste vide", () => {
  const math = { load: async () => {}, ready: () => () => ({ w: 1, h: 1, baseline: 1, d: "M0 0" }) };
  const make = () => {
    const view: any = { state: EditorState.create({ doc: schema.node("doc", null, [schema.node("paragraph")]), plugins: [mathPair(math)] }), dispatch(tr: any) { view.state = view.state.apply(tr); } };
    view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
    openMathPair(view, math);
    return view;
  };
  const v = make();
  assert.equal(v.state.doc.textContent, "$$");
  v.dispatch(v.state.tr.insertText("x^2"));
  assert.equal(v.state.doc.textContent, "$x^2$");
  finishMathPair(v, math);
  assert.equal(v.state.doc.firstChild.firstChild.attrs.tex, "x^2");
  const e = make();
  finishMathPair(e, math);
  assert.equal(e.state.doc.textContent, "");
});
