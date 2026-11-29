import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate, MIGRATIONS, CURRENT_VERSION, type Migration } from "../src/core/model/index.ts";

/** Migrations fictives v1 → v2 → v3 pour éprouver le cadre indépendamment du format réel. */
const chain: Record<number, Migration> = {
  1: d => ({ ...d, renamed: d.old, old: undefined, version: 2 }),
  2: d => ({ ...d, extra: true, version: 3 })
};

test("le cadre applique les migrations dans l'ordre jusqu'à la cible", () => {
  const r = migrate({ format: "spec", version: 1, old: "x" }, chain, 3);
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  assert.equal(r.from, 1);
  assert.equal(r.doc.version, 3);
  assert.equal(r.doc.renamed, "x");
  assert.equal(r.doc.extra, true);
});

test("une migration ne modifie jamais l'objet source", () => {
  const src = { format: "spec", version: 1, old: "x", nested: { a: 1 } };
  const copy = structuredClone(src);
  migrate(src, { 1: d => { (d.nested as { a: number }).a = 2; return { ...d, version: 2 }; } }, 2);
  assert.deepEqual(src, copy);
});

test("étape manquante, exception ou numéro non mis à jour → erreur explicite", () => {
  assert.match(String((migrate({ format: "spec", version: 1 }, {}, 2) as { error: string }).error), /aucune migration de la version 1 vers 2/);
  assert.match(String((migrate({ format: "spec", version: 1 }, { 1: () => { throw new Error("boum"); } }, 2) as { error: string }).error), /boum/);
  assert.match(String((migrate({ format: "spec", version: 1 }, { 1: d => d }, 2) as { error: string }).error), /numéro de version/);
});

test("version future, version invalide, format étranger", () => {
  assert.deepEqual(migrate({ format: "spec", version: 5 }, chain, 3), { status: "newer", version: 5 });
  assert.equal(migrate({ format: "spec", version: 1.5 }, chain, 3).status, "error");
  assert.equal(migrate({ format: "spec", version: 0 }, chain, 3).status, "error");
  assert.equal(migrate({ format: "autre", version: 1 }, chain, 3).status, "error");
  assert.equal(migrate([1, 2], chain, 3).status, "error");
});

test("le registre réel couvre toutes les versions passées", () => {
  for (let v = 1; v < CURRENT_VERSION; v++) assert.ok(MIGRATIONS[v], `migration ${v} → ${v + 1} manquante`);
});
