import { test } from "node:test";
import assert from "node:assert/strict";
import { complete, matches, parseCommand } from "../commands.ts";

const tools = [{ id: "cmos-cells", name: "Cellules CMOS" }, { id: "mips", name: "Atelier MIPS32" }, { id: "spec", name: "SPEC" }];

test("un outil seul, ou suivi du nom du document", () => {
  assert.deepEqual(parseCommand("spec", tools), { type: "tool", tool: "spec", name: "" });
  assert.deepEqual(parseCommand("  SPEC réunion labo ", tools), { type: "tool", tool: "spec", name: "réunion labo" });
  assert.deepEqual(parseCommand("cmos nand3", tools), { type: "tool", tool: "cmos-cells", name: "nand3" });
});

test("commandes, et texte libre qui filtre", () => {
  assert.equal(parseCommand("", tools).type, "none");
  assert.equal(parseCommand("aide", tools).type, "help");
  assert.equal(parseCommand("dossier", tools).type, "folder");
  assert.equal(parseCommand("labo", tools).type, "filter");
});

test("chercher : cherche dans les documents", () => {
  assert.deepEqual(parseCommand("chercher aléa de données", tools), { type: "search", query: "aléa de données" });
  assert.equal(parseCommand("chercher", tools).type, "filter");
});

test("complétion et filtrage", () => {
  assert.equal(complete("sp", tools), "spec ");
  assert.equal(complete("spec a", tools), "spec a");
  assert.ok(matches("réunion labo", "reunion"));
  assert.ok(!matches("Atelier MIPS32", "spec"));
});
