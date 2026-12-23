import assert from "node:assert/strict";
import { test } from "node:test";
import { searchTopics, TOPICS } from "../src/webview/features/shortcuts.ts";

test("aide-mémoire : la recherche ignore accents et casse, et veut tous les mots", () => {
  assert.deepEqual(searchTopics("REGLER"), []);
  assert.deepEqual(searchTopics("theoreme").map(t => [t.name, t.rows.length]), [["Texte", 1]]);
  assert.ok(searchTopics("ctrl espace").some(t => t.rows.some(r => r[0] === "Ctrl+Entrée")));
  assert.equal(searchTopics("").length, TOPICS.length);
});

test("aide-mémoire : une touche n'y est qu'une fois par thème, un type ne mène qu'à un thème", () => {
  for (const t of TOPICS) assert.equal(new Set(t.rows.map(r => r[0])).size, t.rows.length, t.name);
  const types = TOPICS.flatMap(t => t.types ?? []);
  assert.equal(new Set(types).size, types.length);
});
