import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection, type Command } from "prosemirror-state";
import { clearFormat, look, partial, setColor, setHighlight, setLook, setSize, stepSize, wordSize } from "../src/webview/editor/words.ts";
import { schema } from "../src/webview/editor/schema.ts";
import { layoutRichText, validateRichText, type RtDoc } from "../src/core/text/index.ts";
import { toMarkdown } from "../src/core/text/markdown.ts";
import { BLOCK_STYLES } from "../src/core/text/styles.ts";
import { FONTS } from "./fonts.ts";

/** Effets de texte : ils touchent les mots choisis et rien d'autre. */

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const head = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });

function open(blocks: object[], first: string, last = first): EditorState {
  const doc = schema.nodeFromJSON({ type: "doc", content: blocks });
  let from = -1, to = -1;
  doc.descendants((n, pos) => {
    if (!n.isText) return;
    if (from < 0 && n.text!.includes(first)) from = pos + n.text!.indexOf(first);
    if (n.text!.includes(last)) to = pos + n.text!.indexOf(last) + last.length;
  });
  return EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
}
const run = (s: EditorState, c: Command) => { let out = s; c(s, tr => { out = s.apply(tr); }); return out; };
const json = (s: EditorState) => s.doc.toJSON() as RtDoc;
/** Mots → marques. */
const marked = (s: EditorState) => { const out: Record<string, string> = {}; s.doc.descendants(n => { if (n.isText) out[n.text!] = n.marks.map(m => `${m.type.name}${JSON.stringify(m.attrs)}`).join(); }); return out; };

test("¶ sur quelques mots d'un titre : eux seuls prennent le corps du texte, la ligne reste un titre", () => {
  const s = run(open([head(1, "un grand titre")], "grand"), setLook(0));
  assert.deepEqual(marked(s), { "un ": "", grand: 'title{"level":0}', " titre": "" });
  assert.equal(s.doc.firstChild!.type.name, "heading");
  assert.equal(look(s), 0);
  assert.deepEqual(validateRichText(json(s)), []);
  const l = layoutRichText(json(s), 150, FONTS), size = (w: string) => l.fragments.find(f => f.text.includes(w))!.size;
  assert.ok(Math.abs(size("titre") / size("grand") - BLOCK_STYLES.h1.size / BLOCK_STYLES.paragraph.size) < 1e-9);
  assert.equal(toMarkdown(json(s)).trim(), "# un grand titre");
  // L'aspect de la ligne elle-même n'a pas besoin de marque.
  assert.deepEqual(marked(run(s, setLook(1))), { "un grand titre": "" });
});

test("sélection de plusieurs lignes, la première en partie : seuls les mots choisis changent", () => {
  const s0 = open([para("aa bb"), para("cc dd")], "bb", "cc"), s = run(s0, setLook(2));
  assert.ok(partial(s0));
  assert.deepEqual(marked(s), { "aa ": "", bb: 'title{"level":2}', cc: 'title{"level":2}', " dd": "" });
  assert.ok(!partial(open([para("aa bb")], "aa bb")), "ligne entière : la commande vaut pour la ligne");
});

test("taille des mots choisis : pas à pas, en points lus sur la page, sans perdre le gras d'un titre", () => {
  const s = open([para("un mot ici")], "mot"), up = run(s, stepSize(1));
  assert.equal(wordSize(s), 10.5);
  assert.equal(wordSize(up), 12);
  assert.deepEqual(marked(run(up, stepSize(-1))), { "un mot ici": "" }, "retour au corps de la ligne : plus de marque");
  const k = 9 / 10.5; // case de tableau : 9 pt à l'écran
  let c = s;
  for (const want of [10.5, 12, 14]) { c = run(c, stepSize(1, k)); assert.ok(Math.abs(wordSize(c)! * k - want) < 0.05, `${want} pt`); }
  const t = run(run(s, setLook(1)), setSize(24));
  assert.equal(marked(t).mot, 'size{"size":24},strong{}');
  assert.deepEqual(validateRichText(json(t)), []);
  const l = layoutRichText(json(t), 150, FONTS), size = (w: string) => l.fragments.find(f => f.text.includes(w))!.size;
  assert.ok(Math.abs(size("mot") / size("un") - 24 / 10.5) < 1e-9);
  assert.equal(validateRichText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "size", attrs: { size: 500 } }] }] }] }).length, 1);
});

test("couleur, surlignage coloré, puis tout effacer : le reste de la ligne n'est jamais touché", () => {
  let s = run(run(open([para("un mot ici")], "mot"), setColor("#B91C1C")), setHighlight("#BBF7D0"));
  const l = layoutRichText(json(s), 150, FONTS);
  assert.equal(l.fragments.find(f => f.text.includes("mot"))!.color, "#B91C1C");
  assert.equal(l.fragments.find(f => f.text.includes("un"))!.color, BLOCK_STYLES.paragraph.color);
  assert.ok(l.rects.some(r => r.fill === "#BBF7D0"));
  assert.deepEqual(validateRichText(json(s)), []);
  s = run(s, clearFormat);
  assert.deepEqual(marked(s), { "un mot ici": "" });
});
