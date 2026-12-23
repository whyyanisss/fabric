import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { contentPages, relayoutDocument } from "../src/core/docs/docfields.ts";
import { findInDocument } from "../src/core/docs/findText.ts";
import { documentMarkdown, fromMarkdown, revisionSheet } from "../src/core/docs/notes.ts";
import { blankTable, createTable } from "../src/core/tables/tables.ts";
import { validateRichText } from "../src/core/text/index.ts";
import { FONTS } from "./fonts.ts";

const NOW = "2026-12-18T10:00:00.000Z";

function doc(md: string, flow = false): { d: SpecDocument; t: SpecObject } {
  const d = createDocument("Cours", NOW), page = d.pages[0]!;
  const t: SpecObject = {
    id: newId("o"), page: page.id, type: "text", x: page.margins[3], y: page.margins[0], w: page.size.w - page.margins[1] - page.margins[3], h: 0, rot: 0,
    locked: false, hidden: false, group: null, props: { content: fromMarkdown(md), ...(flow ? { flow: true } : {}) }, style: {}
  };
  d.objects[t.id] = t; page.order.push(t.id);
  relayoutDocument(d, FONTS);
  return { d, t };
}

const COURSE = `# Pipeline

::: definition Étage
Une étape de l'exécution.
:::

Du texte libre.

## Aléas

::: key
Un aléa de données se règle par bypass.
:::

::: example
Pas repris.
:::

## Conclusion

::: theorem Débit
Le débit idéal est d'une instruction par cycle.
:::
`;

test("la fiche de révision reprend définitions, théorèmes et À retenir, sous leur titre", () => {
  const { d } = doc(COURSE);
  const sheet = revisionSheet(d)!;
  assert.deepEqual(validateRichText(sheet), []);
  const kinds = sheet.content.map(b => (b.type === "callout" ? b.attrs.kind : b.type === "heading" ? `h${b.attrs.level}:${b.content?.map(n => (n.type === "text" ? n.text : "")).join("")}` : b.type));
  assert.deepEqual(kinds, ["h1:Fiche de révision", "h2:Pipeline", "definition", "h2:Aléas", "key", "h2:Conclusion", "theorem"]);
});

test("sans bloc de cours, pas de fiche", () => assert.equal(revisionSheet(doc("# a\n\ntexte").d), null));

test("documentMarkdown : texte et tableaux, ceux de la page et ceux ancrés", () => {
  const { d, t } = doc("# Titre\n\navant");
  const tbl = createTable(d.pages[0]!.id, 15, 150, blankTable(2, 2, 60), FONTS);
  tbl.props = { ...tbl.props, cells: [[{ text: fromMarkdown("A") }, { text: fromMarkdown("B") }], [{ text: fromMarkdown("1") }, { text: fromMarkdown("2") }]] };
  d.objects[tbl.id] = tbl; d.pages[0]!.order.push(tbl.id);
  assert.match(documentMarkdown(d), /# Titre[\s\S]*avant[\s\S]*\| A \| B \|\n\| --- \| --- \|\n\| 1 \| 2 \|/);
  const c = t.props.content as { content: unknown[] };
  t.props = { ...t.props, content: { ...c, content: [...c.content.slice(0, 1), { type: "embed", attrs: { ref: tbl.id, h: 10 } }, ...c.content.slice(1)] } };
  relayoutDocument(d, FONTS);
  const md = documentMarkdown(d);
  assert.ok(md.indexOf("| A | B |") > md.indexOf("# Titre") && md.indexOf("| A | B |") < md.indexOf("avant"), "à sa place dans le texte");
  assert.equal(md.match(/\| A \| B \|/g)!.length, 1, "pas de doublon");
});

test("la recherche trouve sans tenir compte des accents ni de la casse, avec la bonne page", () => {
  const long = Array.from({ length: 80 }, (_, i) => `Paragraphe ${i} sur le pipeline et ses étages successifs, long texte pour remplir la page. `.repeat(3)).join("\n\n") + "\n\nMOT-RARE-ici";
  const { d } = doc(long, true);
  assert.ok(contentPages(d).length > 2);
  const hits = findInDocument(d, "mot-rare");
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.page, contentPages(d).length - 1, "dernière page");
  assert.ok(findInDocument(d, "ETAGES").length > 10);
  assert.deepEqual(findInDocument(d, "   "), []);
  assert.equal(findInDocument(d, "etages", {}, 5).length, 5);
});

test("la recherche couvre aussi les cellules de tableau", () => {
  const { d } = doc("rien");
  const tbl = createTable(d.pages[0]!.id, 15, 150, blankTable(1, 1, 40), FONTS);
  tbl.props = { ...tbl.props, cells: [[{ text: fromMarkdown("Registre PC") }]] };
  d.objects[tbl.id] = tbl; d.pages[0]!.order.push(tbl.id);
  assert.equal(findInDocument(d, "registre")[0]?.obj, tbl.id);
  assert.deepEqual(validateDocument(d), []);
});
