import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMarkdown, tableToMarkdown, toMarkdown } from "../src/core/text/markdown.ts";
import { layoutRichText, plainText, validateRichText, type RtDoc } from "../src/core/text/index.ts";
import { FONTS } from "./fonts.ts";

const SAMPLE = `# Pipeline

Un **pipeline** découpe l'*exécution* en \`étages\`, ~~sans~~ avec ==surlignage== et $x^2$.

::: definition Aléa de données
Une instruction dépend du résultat d'une précédente.
:::

- fetch
- decode
  - sous-élément
- execute

1. un
2. deux

\`\`\`c
int main() { return 0; }
\`\`\`

> à retenir ailleurs
`;

test("le Markdown devient un texte riche valide, avec ses blocs de cours", () => {
  const d = fromMarkdown(SAMPLE);
  assert.deepEqual(validateRichText(d), []);
  assert.deepEqual(d.content.map(b => b.type), ["heading", "paragraph", "callout", "bullet_list", "ordered_list", "code_block", "callout"]);
  const callout = d.content[2] as Extract<RtDoc["content"][number], { type: "callout" }>;
  assert.equal(callout.attrs.kind, "definition");
  assert.equal(callout.attrs.title, "Aléa de données");
  assert.equal((d.content[6] as typeof callout).attrs.kind, "remark", "une citation devient une remarque");
});

test("les marques en ligne sont reconnues, imbriquées comprises", () => {
  const p = fromMarkdown("a **gras *et italique* fin** b").content[0] as { content: { text: string; marks?: { type: string }[] }[] };
  const kinds = p.content.map(n => [n.text, (n.marks ?? []).map(m => m.type).sort()]);
  assert.deepEqual(kinds, [["a ", []], ["gras ", ["strong"]], ["et italique", ["em", "strong"]], [" fin", ["strong"]], [" b", []]]);
});

test("aller-retour : le Markdown produit se relit à l'identique", () => {
  const once = toMarkdown(fromMarkdown(SAMPLE));
  assert.equal(toMarkdown(fromMarkdown(once)), once);
  assert.ok(once.includes("::: definition Aléa de données") && once.includes("$x^2$") && once.includes("  - sous-élément"));
});

test("une formule sans composeur reste un nœud sans tracé, avec : un tracé", () => {
  const bare = fromMarkdown("soit $y$").content[0] as { content: { type: string; attrs?: { render?: unknown } }[] };
  assert.equal(bare.content[1]!.type, "math");
  assert.equal(bare.content[1]!.attrs!.render, undefined);
  const typed = fromMarkdown("soit $y$", () => ({ w: 1, h: 1, baseline: 1, d: "M0 0L1 1Z" })).content[0] as typeof bare;
  assert.ok(typed.content[1]!.attrs!.render);
});

test("rien d'inconnu ne casse : le texte quelconque donne un document valide et mis en page", () => {
  for (const md of ["", "\n\n", "***", "```\nnon fermé", ":::inconnu\nx\n:::", "- \n-", "# \n", "* * *\ntexte", "| a | b |\n|---|---|"]) {
    const d = fromMarkdown(md);
    assert.deepEqual(validateRichText(d), [], JSON.stringify(md));
    assert.doesNotThrow(() => layoutRichText(d, 100, FONTS));
  }
  assert.equal(plainText(fromMarkdown("a\nb")), "a b");
});

test("un bloc de cours est mis en page : numéroté par genre, cadre et barre", () => {
  const d = fromMarkdown("::: definition\nun\n:::\n\n::: definition B\ndeux\n:::\n\n::: example\ntrois\n:::");
  const l = layoutRichText(d, 120, FONTS);
  const titles = l.lines.filter(x => x.head).map(x => x.text);
  assert.deepEqual(titles, ["Définition 1", "Définition 2 — B", "Exemple 1"]);
  assert.equal(l.rects.length, 6, "un fond et une barre par bloc");
  assert.ok(l.rects.every(r => r.h > 0));
});

test("tableToMarkdown : en-tête, filet, lignes ; les barres sont protégées", () => {
  assert.equal(tableToMarkdown([["a", "b"], ["1|2", "3"]]), "| a | b |\n| --- | --- |\n| 1\\|2 | 3 |");
});
