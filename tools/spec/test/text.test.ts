import { layoutCode } from "../src/core/code/code.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canBreak, layoutRichText, plainDoc, plainText, validateRichText, fallbackFont, pickFont, baselineOffsetMm, snapMm,
  editorCss, BLOCK_STYLES, LIST, PT_MM, lineHeightMm, type RtDoc, type RtInline, type RtText
} from "../src/core/text/index.ts";
import { canBreak as cb } from "../src/core/text/breaks.ts";
import { SAMPLE_TEXT } from "../src/core/text/sample.ts";
import { FONTS } from "./fonts.ts";

const para = (content: RtInline[], align?: "left" | "center" | "right" | "justify"): RtDoc => ({
  type: "doc",
  content: [{ type: "paragraph", ...(align ? { attrs: { align } } : {}), content }]
});
const txt = (text: string, marks?: { type: "strong" | "em" | "code" }[]): RtText => ({ type: "text", text, ...(marks ? { marks } : {}) });
const lines = (doc: RtDoc, w: number) => layoutRichText(doc, w, FONTS).lines.map(l => l.text);

/* ---------- Règles de coupure (calibrées sur Chromium, cf. banc d'essai) ---------- */

/** Segmentation d'une chaîne sans espaces selon canBreak. */
function segments(s: string): string[] {
  const cps = Array.from(s), out: string[] = [];
  let cur = cps[0] ?? "";
  for (let i = 1; i < cps.length; i++) {
    if (cb(cps[i - 2] ?? "", cps[i - 1]!, cps[i]!)) { out.push(cur); cur = ""; }
    cur += cps[i];
  }
  out.push(cur);
  return out;
}

// Résultats observés dans Chromium (conteneur de largeur nulle, `pre-wrap`, sans coupure de mot).
const CHROMIUM: Record<string, string> = {
  "1-2": "1-|2", "AXI4-Stream": "AXI4-|Stream", "a-b-c": "a-|b-|c", "é-è": "é-|è", "a/b": "a/b", "http://a.b/c": "http://a.b/c",
  "[7:0]": "[7:0]", "x=1": "x=1", "a.b.c": "a.b.c", "l’état": "l’état", "“cité”": "“cité”", "a…b": "a…|b", "a...b": "a...b",
  "x=-1": "x=-1", "a-)b": "a-)b", "a-(b": "a-|(b", "a?)b": "a?)b", "a?b?c": "a?|b?|c", "a??b": "a??|b", "a!?b": "a!?|b",
  "a?!b": "a?!b", "a—b": "a|—|b", "a——b": "a|——|b", "(—a": "(—|a", "a—)b": "a|—)b", "a—-b": "a|—-|b", "a-—b": "a-|—|b",
  "a--b": "a-|-|b", "a---b": "a-|-|-|b", "a.-b": "a.-|b", "a-.b": "a-.b", "a…?b": "a…?|b", "a…)b": "a…)b", "α-β": "α-|β",
  "a​b": "a​|b", "a‑b": "a‑b", "f(x)-g": "f(x)-|g", "1?2": "1?|2", "a–b": "a–|b", "a–)b": "a–)b"
};

for (const [input, expected] of Object.entries(CHROMIUM)) {
  test(`coupures comme Chromium : ${JSON.stringify(input)}`, () => assert.equal(segments(input).join("|"), expected));
}

test("signe moins d'un nombre : collé après une espace ou un symbole, coupable après une lettre", () => {
  assert.equal(canBreak(" ", "-", "1"), false);
  assert.equal(canBreak("=", "-", "1"), false);
  assert.equal(canBreak("a", "-", "1"), true);
  assert.equal(canBreak(" ", "-", "a"), true);
});

/* ---------- Validation du texte riche ---------- */

test("le texte d'essai est un texte riche valide", () => assert.deepEqual(validateRichText(SAMPLE_TEXT), []));

test("validation : nœuds, niveaux, marques et couleurs inconnus sont refusés", () => {
  const bad = (x: unknown, re: RegExp) => assert.ok(validateRichText(x).some(e => re.test(e)), JSON.stringify(validateRichText(x)));
  bad({ type: "para" }, /document de texte riche attendu/);
  bad({ type: "doc", content: [] }, /au moins un bloc/);
  bad({ type: "doc", content: [{ type: "heading", attrs: { level: 5 } }] }, /niveau 1 à 4/);
  bad({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "wavy" }] }] }] }, /marque inconnue/);
  bad({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "color", attrs: { color: "red" } }] }] }] }, /couleur/);
  bad({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }] }, /texte non vide/);
  bad({ type: "doc", content: [{ type: "code_block", content: [{ type: "text", text: "a", marks: [{ type: "strong" }] }] }] }, /pas de mise en forme/);
  bad({ type: "doc", content: [{ type: "bullet_list", content: [] }] }, /au moins un élément/);
  bad({ type: "doc", content: [{ type: "paragraph", attrs: { align: "middle" } }] }, /alignement inconnu/);
});

test("texte brut", () => {
  assert.equal(plainText(plainDoc("abc")), "abc");
  assert.equal(plainText(plainDoc()), "");
  assert.match(plainText(SAMPLE_TEXT), /^Contrôleur UART — Spécification\nLe transmetteur/);
});

/* ---------- Mise en page ---------- */

test("déterministe : même entrée, même sortie", () => {
  assert.deepEqual(layoutRichText(SAMPLE_TEXT, 120, FONTS), layoutRichText(SAMPLE_TEXT, 120, FONTS));
});

test("texte d'essai à 120 mm : lignes de référence", () => {
  const l = lines(SAMPLE_TEXT, 120);
  assert.equal(l.length, 27);
  assert.equal(l[1], "Le transmetteur reste dans l'état IDLE tant que valid && ready est");
  assert.equal(l[15], "  if (!rst_n) state <= IDLE;", "les espaces de tête du code sont conservés");
  assert.equal(l[25], "tx_fifo_almost_full_threshold_register_shadow_copy_for_debug_interfa", "mot trop long coupé entre caractères");
});

test("aucune ligne ne déborde (hors mot plus long que la ligne)", () => {
  for (const w of [30, 57.3, 80, 120, 180]) {
    const l = layoutRichText(SAMPLE_TEXT, w, FONTS);
    for (const f of l.fragments) {
      const m = FONTS[f.font];
      const right = f.x + (m.advance(f.text.trimEnd()) / m.unitsPerEm) * f.size;
      assert.ok(right <= w + 1e-3, `${w} mm : « ${f.text} » finit à ${right.toFixed(3)}`);
    }
  }
});

test("espaces suspendus : une fin de ligne ne compte pas ses espaces", () => {
  const word = "contrôleur";
  const ww = (FONTS["sans-regular"].advance(word) / 1000) * BLOCK_STYLES.paragraph.size * PT_MM;
  // Largeur juste suffisante pour le mot : les six espaces qui suivent restent sur la 1re ligne sans la faire
  // déborder (le texte d'une ligne exclut ses espaces suspendus), et aucune ligne vide n'apparaît.
  assert.deepEqual(lines(para([txt(word + "      " + word)]), ww + 0.01), [word, word]);
  // Juste trop étroit pour le mot : il est coupé entre caractères (overflow-wrap: break-word).
  assert.equal(lines(para([txt(word)]), ww - 0.01).length, 2);
});

test("alignements : droite, centre, justifié", () => {
  const W = 60;
  const right = layoutRichText(para([txt("court")], "right"), W, FONTS).fragments[0]!;
  const m = FONTS[right.font], wText = (m.advance("court") / 1000) * right.size;
  assert.ok(Math.abs(right.x + wText - W) < 1e-6);
  const center = layoutRichText(para([txt("court")], "center"), W, FONTS).fragments[0]!;
  assert.ok(Math.abs(center.x - (W - wText) / 2) < 1e-6);

  const long = "la machine à états échantillonne la ligne au milieu de chaque bit afin de tolérer une dérive";
  const j = layoutRichText(para([txt(long)], "justify"), W, FONTS);
  const firstLine = j.lines[0]!;
  const frags = j.fragments.filter(f => Math.abs(f.y - firstLine.baseline) < 1e-9);
  const last = frags[frags.length - 1]!;
  const end = last.x + (FONTS[last.font].advance(last.text) / 1000) * last.size;
  assert.ok(Math.abs(end - W) < 1e-6, "ligne justifiée pleine largeur");
  const lastLine = j.lines[j.lines.length - 1]!;
  assert.equal(j.fragments.filter(f => Math.abs(f.y - lastLine.baseline) < 1e-9).length, 1, "dernière ligne non justifiée (un seul fragment)");
});

test("saut de ligne forcé et paragraphe vide : une ligne chacun", () => {
  assert.deepEqual(lines(para([txt("a"), { type: "hard_break" }, txt("b")]), 100), ["a", "b"]);
  assert.deepEqual(lines(para([txt("a"), { type: "hard_break" }]), 100), ["a", ""]);
  const empty = layoutRichText(plainDoc(), 100, FONTS);
  assert.equal(empty.lines.length, 1);
  assert.ok(Math.abs(empty.height - snapMm(lineHeightMm(BLOCK_STYLES.paragraph))) < 1e-9);
});

test("marques : gras, italique, code en ligne utilisent les bonnes polices", () => {
  const f = layoutRichText(para([txt("a "), txt("b ", [{ type: "strong" }]), txt("c ", [{ type: "em" }]), txt("d", [{ type: "code" }])]), 100, FONTS).fragments;
  assert.deepEqual(f.map(x => x.font), ["sans-regular", "sans-bold", "sans-italic", "mono-regular"]);
  const h = layoutRichText({ type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [txt("T "), txt("x", [{ type: "code" }])] }] }, 100, FONTS).fragments;
  assert.deepEqual(h.map(x => x.font), ["sans-semibold", "mono-bold"], "demi-gras → gras en mono (pas de 600)");
});

test("police de secours : grec dans du code → Plex Sans ; ⊕ absent partout → police d'origine", () => {
  assert.equal(fallbackFont("mono-regular", "α".codePointAt(0)!, FONTS), "sans-regular");
  assert.equal(fallbackFont("mono-bold", "Ω".codePointAt(0)!, FONTS), "sans-bold");
  assert.equal(fallbackFont("sans-regular", "a".codePointAt(0)!, FONTS), "sans-regular");
  assert.equal(fallbackFont("sans-regular", "⊕".codePointAt(0)!, FONTS), "sans-regular");
  const code: RtDoc = { type: "doc", content: [{ type: "code_block", content: [txt("x = α + 1")] }] };
  assert.deepEqual(layoutRichText(code, 100, FONTS).fragments.map(f => [f.text, f.font]), [["x = ", "mono-regular"], ["α", "sans-regular"], [" + 1", "mono-regular"]]);
});

test("pickFont", () => {
  assert.equal(pickFont("sans", 600, true), "sans-semibolditalic");
  assert.equal(pickFont("mono", 600, false), "mono-bold");
  assert.equal(pickFont("mono", 400, true), "mono-italic");
});

test("listes : retrait, marqueurs à puces par niveau et numérotation", () => {
  const l = layoutRichText(SAMPLE_TEXT, 120, FONTS);
  const markers = l.fragments.filter(f => ["•", "–", "1.", "2."].includes(f.text)).sort((a, b) => a.y - b.y);
  assert.deepEqual(markers.map(f => f.text), ["•", "•", "–", "–", "1.", "2."]);
  const bullet = markers[0]!;
  const m = FONTS["sans-regular"];
  const right = bullet.x + (m.advance("•") / 1000) * bullet.size;
  assert.ok(Math.abs(right - (LIST.indent - LIST.markerGap)) < 1e-9, "marqueur aligné à droite avant le retrait");
});

test("bloc de code : fond englobant, tabulation = 4 espaces, texte décalé du rembourrage", () => {
  const code: RtDoc = { type: "doc", content: [{ type: "code_block", content: [txt("\tx;\ny;")] }] };
  const l = layoutRichText(code, 100, FONTS);
  assert.equal(l.rects.length, 1);
  assert.deepEqual(l.lines.map(x => x.text), ["    x;", "y;"]);
  assert.ok(Math.abs(l.rects[0]!.h - l.height) < 1e-9);
  assert.equal(l.fragments[0]!.x, 2);
});

test("trait d'union conditionnel invisible et sans largeur", () => {
  assert.deepEqual(lines(para([txt("multi­plexeur")]), 100), ["multiplexeur"]);
});

test("géométrie verticale « Chromium » : lignes de base mesurées dans le navigateur", () => {
  // Valeurs mesurées dans Chromium (px CSS, voir banc d'essai) : p 15, h1 24, h2 19, h3 16,5.
  const px = (mm: number) => mm * 96 / 25.4;
  const off = (s: keyof typeof BLOCK_STYLES) => px(baselineOffsetMm(BLOCK_STYLES[s].size, lineHeightMm(BLOCK_STYLES[s]), 1.025, 0.275));
  assert.ok(Math.abs(off("paragraph") - 15) < 1e-6);
  assert.ok(Math.abs(off("h1") - 24) < 1e-6);
  assert.ok(Math.abs(off("h2") - 19) < 1e-6);
  assert.ok(Math.abs(off("h3") - 16.5) < 1e-6);
  assert.ok(Math.abs(px(snapMm(lineHeightMm(BLOCK_STYLES.paragraph))) - 1299 / 64) < 1e-9, "hauteur de ligne au 1/64 px");
});

test("le CSS de l'éditeur reprend les styles et désactive crénage et ligatures", () => {
  const css = editorCss();
  assert.match(css, /white-space:pre-wrap/);
  assert.match(css, /font-kerning:none/);
  assert.match(css, /font-variant-ligatures:none/);
  assert.match(css, new RegExp(`h1\\{[^}]*font-size:${BLOCK_STYLES.h1.size}pt`));
  assert.match(css, new RegExp(`line-height:${lineHeightMm(BLOCK_STYLES.paragraph)}mm`));
});

test("tabulation : le texte qui suit s'aligne sur un taquet de 10 mm", () => {
  const xs = ["a", "abcd"].map(w => layoutRichText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `${w}\tb` }] }] }, 100, FONTS).fragments.find(f => f.text === "b")!.x);
  assert.deepEqual(xs.map(x => +x.toFixed(6)), [10, 10]);
});

test("aspect de titre sur quelques mots : eux seuls grandissent, leur ligne s'agrandit, les autres non", () => {
  const T = (text: string, level?: 1 | 2) => ({ type: "text" as const, text, ...(level ? { marks: [{ type: "title" as const, attrs: { level } }] } : {}) });
  const mk = (...content: ReturnType<typeof T>[]): RtDoc => ({ type: "doc", content: [{ type: "paragraph", content }, { type: "paragraph", content: [T("suite")] }] });
  const plain = layoutRichText(mk(T("un mot fort ici")), 120, FONTS), l = layoutRichText(mk(T("un "), T("mot fort", 1), T(" ici")), 120, FONTS);
  assert.deepEqual(validateRichText(mk(T("x", 2))), []);
  assert.equal(validateRichText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "title", attrs: { level: 9 } }] }] }] }).length, 1);
  const size = (s: string) => l.fragments.find(f => f.text.includes(s))!.size;
  assert.ok(size("mot") > size("un") * 1.6);
  assert.equal(size("un"), size("ici"));
  assert.equal(l.fragments.find(f => f.text.includes("mot"))!.y, l.fragments[0]!.y, "même ligne de base");
  assert.ok(l.lines[0]!.height > plain.lines[0]!.height);
  assert.equal(l.lines[1]!.height, plain.lines[1]!.height);
  assert.equal(l.lines[0]!.head, undefined, "pas un titre du plan");
});

test("bloc de code dans un texte : le même que l'objet « code » (couleurs, numéros, coupures, corps)", () => {
  const source = "module m; // un commentaire assez long pour passer à la ligne suivante du bloc\n\tassign a = 1;\nendmodule";
  const attrs = { language: "verilog", lineNumbers: true, size: 10 };
  const inText = layoutRichText({ type: "doc", content: [{ type: "code_block", attrs, content: [txt(source)] }] }, 80, FONTS);
  const object = layoutCode({ props: { ...attrs, source }, w: 80 }, FONTS);
  const look = (f: { text: string; font: string; size: number; color: string; x: number }) => [f.text, f.font, f.size, f.color, +f.x.toFixed(6)];
  assert.deepEqual(inText.fragments.map(look), object.fragments.map(look));
  assert.equal(inText.lines.length, object.lines);
  assert.ok(Math.abs(inText.height - object.height) < 0.05);
});

test("bloc de code : réglages vérifiés à l'ouverture, anciens documents acceptés", () => {
  const doc = (attrs?: object) => ({ type: "doc", content: [{ type: "code_block", ...(attrs ? { attrs } : {}), content: [txt("x")] }] });
  assert.deepEqual(validateRichText(doc()), []);
  assert.deepEqual(validateRichText(doc({ language: "", lineNumbers: null, autoFormat: null, size: null })), []);
  assert.equal(validateRichText(doc({ size: "gros" })).length, 1);
  assert.equal(validateRichText(doc({ lineNumbers: 1 })).length, 1);
});
