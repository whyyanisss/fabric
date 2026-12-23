import { test } from "node:test";
import assert from "node:assert/strict";
import { add, edit, ordered, parse, remove, restore, toggle } from "../tasks-list.ts";

const three = () => add(add(add([], "un", "1"), "  deux ", "2"), "trois", "3");

test("ajout : espaces retirés, texte vide ignoré", () => {
  assert.deepEqual(three().map(t => t.text), ["un", "deux", "trois"]);
  assert.equal(add(three(), "   ", "4").length, 3);
});

test("les tâches terminées passent en bas", () => {
  assert.deepEqual(ordered(toggle(three(), "1")).map(t => t.id), ["2", "3", "1"]);
});

test("modification : un texte vide ne change rien", () => {
  assert.equal(edit(three(), "2", "autre")[1]!.text, "autre");
  assert.equal(edit(three(), "2", " ")[1]!.text, "deux");
});

test("supprimer puis reprendre rend les mêmes places, sans doublon", () => {
  const { list, removed } = remove(three(), ["1", "3"]);
  assert.deepEqual(list.map(t => t.id), ["2"]);
  assert.deepEqual(restore(list, removed), three());
  assert.deepEqual(restore(three(), removed), three());
});

test("un fichier qui n'est pas une liste de tâches est refusé", () => {
  assert.deepEqual(parse(JSON.stringify(three())), three());
  for (const bad of ["{}", "[1]", "[{\"id\":\"1\"}]", "pas du JSON"]) assert.throws(() => parse(bad));
});
