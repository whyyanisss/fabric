import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { layoutRichText, mathPaths, plainText, validateRichText, INLINE_MATH_PT, type RtDoc, type RtMathRender } from "../src/core/text/index.ts";
import { typeset } from "../src/core/math/typeset.ts";
import { schema } from "../src/webview/editor/schema.ts";
import { composeMath, markdownRules } from "../src/webview/editor/textEditor.ts";
import { FONTS } from "./fonts.ts";

const render = (tex: string): RtMathRender => typeset(tex, false, INLINE_MATH_PT);
const doc = (tex: string, tail = " fin"): RtDoc => ({
  type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "avant " }, { type: "math", attrs: { tex, render: render(tex) } }, { type: "text", text: tail }] }]
});

test("une formule en ligne est valide, et son code apparaît dans le texte brut", () => {
  assert.deepEqual(validateRichText(doc("x^2")), []);
  assert.equal(plainText(doc("x^2")), "avant $x^2$ fin");
  assert.ok(validateRichText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "math", attrs: { tex: "" } }] }] }).length > 0);
  assert.ok(validateRichText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "math", attrs: { tex: "x", render: { w: 1, h: 1, baseline: 1, d: "<script>" } } }] }] }).length > 0);
});

test("la formule occupe sa largeur dans la ligne et ne change pas la hauteur", () => {
  const plain: RtDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "avant  fin" }] }] };
  const a = layoutRichText(plain, 100, FONTS), b = layoutRichText(doc("x^2", " fin"), 100, FONTS);
  assert.equal(b.height, a.height);
  assert.equal(b.math.length, 1);
  const m = b.math[0]!, r = render("x^2");
  assert.ok(Math.abs(m.k - 1) < 1e-9, "paragraphe à 10,5 pt : échelle 1");
  const second = b.fragments.find(f => f.text.includes("fin"))!;
  assert.ok(second.x >= m.x + r.w - 1e-6, "le texte suivant commence après la formule");
  assert.ok(Math.abs(m.y + r.baseline * m.k - b.lines[0]!.baseline) < 1e-6, "la ligne de base de la formule est celle du texte");
});

test("dans un titre, la formule suit le corps du titre", () => {
  const h: RtDoc = { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "math", attrs: { tex: "a+b", render: render("a+b") } }] }] };
  assert.ok(layoutRichText(h, 100, FONTS).math[0]!.k > 1.5);
});

test("une formule trop large passe à la ligne suivante, comme un mot", () => {
  const l = layoutRichText(doc("\\frac{a+b+c+d+e+f}{g+h}", " et la suite du texte"), 40, FONTS);
  assert.ok(l.lines.length >= 2);
  assert.equal(l.math.length, 1);
});

test("les chemins de la formule sont posés sur la page", () => {
  const l = layoutRichText(doc("x^2"), 100, FONTS), [p] = mathPaths(l, 5, 7);
  assert.ok(p!.d.startsWith("M") && p!.fill === "#1F2937");
});

test("sans tracé, la formule s'affiche comme son code", () => {
  const d: RtDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "math", attrs: { tex: "x^2" } }] }] };
  const l = layoutRichText(d, 100, FONTS);
  assert.equal(l.math.length, 0);
  assert.equal(l.lines[0]!.text, "$x^2$");
});

/* ---------- Saisie ---------- */

function type(text: string, ready = true): { json: any; later: () => Promise<any> } {
  let loaded = ready;
  const plugin = markdownRules({
    ready: () => (loaded ? render : null),
    load: async () => { loaded = true; }
  });
  const view: any = {
    state: EditorState.create({ doc: schema.node("doc", null, [schema.node("paragraph")]), plugins: [plugin] }),
    dispatch(tr: any) { this.state = this.state.apply(tr); }
  };
  view.dispatch = view.dispatch.bind(view);
  view.state = view.state.apply(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
  for (const ch of text) {
    const { from, to } = view.state.selection;
    if (!(plugin.props.handleTextInput as any)(view, from, to, ch)) view.dispatch(view.state.tr.insertText(ch, from, to));
  }
  const snap = () => JSON.parse(JSON.stringify(view.state.doc.toJSON()));
  return { json: snap(), later: async () => { await new Promise(r => setTimeout(r, 5)); return snap(); } };
}
const kinds = (d: any) => d.content[0].content.map((n: any) => n.type === "math" ? `math:${n.attrs.tex}` : n.text);

test("$x^2$ tapé devient une formule composée", () => {
  const { json } = type("soit $x^2$ ok");
  assert.deepEqual(kinds(json), ["soit ", "math:x^2", " ok"]);
  assert.ok(json.content[0].content[1].attrs.render.d.startsWith("M"));
});

test("« 5 $ et 6 $ » n'est pas une formule ; un TeX invalide reste du texte", () => {
  assert.deepEqual(kinds(type("5 $ et 6 $").json), ["5 $ et 6 $"]);
  assert.deepEqual(kinds(type("$\\frac{$").json), ["$\\frac{$"]);
});

test("MathJax pas encore chargé : le code est remplacé à l'arrivée", async () => {
  const t = type("a $x^2$ b", false);
  assert.deepEqual(kinds(t.json), ["a $x^2$ b"]);
  assert.deepEqual(kinds(await t.later()), ["a ", "math:x^2", " b"]);
});

test("le schéma de l'éditeur accepte un repère d'objet ancré au premier niveau, pas dans une liste", () => {
  const ok = { type: "doc", content: [{ type: "paragraph" }, { type: "embed", attrs: { ref: "o_1", h: 20 } }, { type: "paragraph" }] };
  schema.nodeFromJSON(ok).check();
  assert.deepEqual(validateRichText(ok), []);
  const inList = { type: "doc", content: [{ type: "bullet_list", content: [{ type: "list_item", content: [{ type: "embed", attrs: { ref: "o_1", h: 20 } }] }] }] };
  assert.ok(validateRichText(inList).length > 0);
  assert.throws(() => schema.nodeFromJSON(inList).check());
});

test("`$…$` resté en code (collé) : composé, sauf dans du code, un prix ou un TeX invalide", () => {
  const p = (...c: any[]) => schema.node("paragraph", null, c), t = (s: string, code = false) => schema.text(s, code ? [schema.marks.code!.create()] : []);
  const run = (...c: any[]) => {
    const tr = composeMath(EditorState.create({ doc: schema.node("doc", null, [p(...c)]) }), render);
    return tr && kinds(JSON.parse(JSON.stringify(tr.doc.toJSON())));
  };
  assert.deepEqual(run(t("a $\\frac{1}{2}$ b $x^2$ c")), ["a ", "math:\\frac{1}{2}", " b ", "math:x^2", " c"]);
  assert.equal(run(t("$x$", true)), null);
  for (const s of ["5 $ et 6 $", "de $5/$6", "$\\frac{$", "\\$x$"]) assert.equal(run(t(s)), null, s);
});
