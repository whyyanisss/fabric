import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/webview/editor/schema.ts";
import { calloutSpare, leaveCallout, withSpare, withoutSpare } from "../src/webview/editor/callouts.ts";

const p = (t = "") => schema.node("paragraph", null, t ? [schema.text(t)] : []);
const box = (...c: ReturnType<typeof p>[]) => schema.node("callout", { kind: "theorem" }, c);
const doc = (...c: ReturnType<typeof p>[]) => schema.node("doc", null, c);
const shape = (d: ReturnType<typeof p>) => { const out: string[] = []; d.forEach(n => out.push(`${n.type.name}:${n.textContent}`)); return out; };
const at = (d: ReturnType<typeof p>, pos: number) => EditorState.create({ doc: d, selection: TextSelection.create(d, pos), plugins: [calloutSpare()] });

test("bloc de cours en dernier : une ligne l'attend dessous, jamais enregistrée vide", () => {
  const d = doc(p("a"), box(p("x")));
  assert.deepEqual(shape(withSpare(d)), ["paragraph:a", "callout:x", "paragraph:"]);
  assert.ok(withoutSpare(withSpare(d)).eq(d));
  const s = at(d, 6), next = s.apply(s.tr.insertText("y"));
  assert.equal(next.doc.lastChild!.type.name, "paragraph", "remise après chaque modification");
  for (const same of [doc(p("a"), p()), doc(p()), doc(box(p("x")), p("suite"))]) assert.equal(withoutSpare(same), same);
  assert.equal(withSpare(doc(p("a"))).childCount, 1);
});

test("Ctrl+Entrée : sort du bloc sans le couper, réutilise la ligne vide, ne fait rien ailleurs", () => {
  const run = (d: ReturnType<typeof p>, pos: number) => { let s = at(d, pos); const ok = leaveCallout(s, tr => { s = s.apply(tr); }); return { ok, s }; };
  const mid = run(doc(box(p("un"), p("deux")), box(p("b"))), 3);
  assert.deepEqual(shape(mid.s.doc), ["callout:undeux", "paragraph:", "callout:b", "paragraph:"]);
  assert.equal(mid.s.selection.$from.depth, 1);
  const again = run(doc(box(p("x")), p()), 3);
  assert.deepEqual(shape(again.s.doc), ["callout:x", "paragraph:"]);
  assert.equal(again.s.selection.$from.parent, again.s.doc.lastChild);
  assert.equal(run(doc(p("a")), 1).ok, false);
});
