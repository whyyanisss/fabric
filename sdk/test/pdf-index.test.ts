import { test } from "node:test";
import assert from "node:assert/strict";
import { distinct, keyOf, marks, parse, search, tidy, type Index } from "../pdf-index.ts";

const index: Index = {
  [keyOf("C:/ue/CM1.pdf")]: { at: 1, pages: ["Introduction\nLe pipeline à cinq étages", "Aléas de données\nUn aléa de données apparaît quand…", ""] },
  [keyOf("C:/ue/TD.pdf")]: { at: 1, pages: ["Exercice 1\nles données puis, plus loin, un aléa"] }
};
const files = ["C:/ue/CM1.pdf", "C:/ue/TD.pdf", "C:/ue/pas lu.pdf"];

test("recherche : tous les mots, sans accents, la page qui en parle le mieux d'abord", () => {
  const hits = search(index, files, "alea de donnees");
  assert.deepEqual([hits[0]!.file, hits[0]!.page], ["C:/ue/CM1.pdf", 2]);
  assert.match(hits[0]!.line, /aléa/i);
  assert.equal(search(index, files, "aléa données").length, 2);
  assert.equal(search(index, files, "aléa volcan").length, 0);
  assert.equal(search(index, files, " ").length, 0);
});

test("les mots de liaison ne comptent pas, une diapo répétée ne donne qu'une réponse", () => {
  const i = { [keyOf("a.pdf")]: { at: 1, pages: ["l'aléa du contrôle", "l'aléa du contrôle", "aléa, puis contrôle"] } }, hits = search(i, ["a.pdf"], "aléa de contrôle");
  assert.equal(hits.length, 3);
  assert.equal(distinct(hits).length, 2);
  assert.equal(search(i, ["a.pdf"], "l’aléa").length, 3);
  assert.deepEqual(marks("aléa de contrôle", "aléa de contrôle"), [[0, 4], [8, 16]]);
});

test("un mot court doit commencer un mot", () => {
  assert.equal(search({ [keyOf("a.pdf")]: { at: 1, pages: ["les étasuniens"] } }, ["a.pdf"], "tas").length, 0);
});

test("texte de PDF remis au propre, et surlignage dans le texte d'origine", () => {
  assert.equal(tidy("eﬃcace   et  \n\n  ﬁn "), "efficace et\nfin");
  assert.deepEqual(marks("Un ALÉA, des aléas", "alea"), [[3, 7], [13, 17]]);
  assert.deepEqual(marks("la ﬁn", "fin"), [[3, 5]]);
  assert.throws(() => parse("[]"));
});
