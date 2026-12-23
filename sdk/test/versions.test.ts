import { test } from "node:test";
import assert from "node:assert/strict";
import { EVERY, follow, folderOf, leastUseful, list, MAX, read, record, type VersionDisk } from "../versions.ts";

function memory(): VersionDisk & { files: Map<string, string> } {
  const files = new Map<string, string>();
  const under = (p: string) => [...files.keys()].filter(k => k === p || k.startsWith(`${p}/`));
  return {
    files,
    exists: async p => under(p).length > 0,
    mkdir: async () => {},
    rename: async (from, to) => { for (const k of under(from)) { files.set(to + k.slice(from.length), files.get(k)!); files.delete(k); } },
    readText: async p => { const t = files.get(p); if (t === undefined) throw new Error(`${p} : absent`); return t; },
    writeText: async (p, text) => void files.set(p, text)
  };
}
const ROOT = "/data", DOC = "/data/spec/Cours/a.spec.json", MIN = 60_000;

test("une version toutes les dix minutes au plus, sauf si on force ; jamais deux fois le même texte", async () => {
  const d = memory();
  assert.equal(await record(d, ROOT, DOC, "un", { now: 0 }), true);
  assert.equal(await record(d, ROOT, DOC, "deux", { now: MIN }), false);
  assert.equal(await record(d, ROOT, DOC, "deux", { now: EVERY }), true);
  assert.equal(await record(d, ROOT, DOC, "deux", { now: 9 * EVERY, force: true }), false);
  assert.equal(await record(d, ROOT, DOC, "trois", { now: EVERY + 1, force: true }), true);
  assert.equal(await record(d, ROOT, DOC, "  \n", { now: 99 * EVERY }), false, "un document vide n'est pas une version");
  const all = await list(d, ROOT, DOC);
  assert.deepEqual(await Promise.all(all.map(v => read(d, ROOT, DOC, v))), ["trois", "deux", "un"]);
});

test("au plus MAX versions : la première et la dernière restent, les anciennes s'espacent, les textes correspondent", async () => {
  const d = memory(), n = 150;
  for (let i = 0; i < n; i++) await record(d, ROOT, DOC, `texte ${i}`, { now: i * EVERY });
  const all = await list(d, ROOT, DOC);
  assert.equal(all.length, MAX);
  assert.equal(new Set(all.map(v => v.slot)).size, MAX, "une place par version");
  assert.equal(all[0]!.at, (n - 1) * EVERY);
  assert.equal(all.at(-1)!.at, 0);
  for (const v of all) assert.equal(await read(d, ROOT, DOC, v), `texte ${v.at / EVERY}`);
  const recent = all.filter(v => v.at >= (n - 20) * EVERY).length, old = all.filter(v => v.at < 20 * EVERY).length;
  assert.ok(recent > 2 * old, `récentes ${recent}, anciennes ${old}`);
});

test("leastUseful ne choisit ni la première ni la dernière", () => {
  const v = [0, 1, 2].map(at => ({ slot: at, at, size: 1 }));
  assert.equal(leastUseful(v, 3), 1);
});

test("les versions suivent le document et le dossier ; un ancien document du même nom est mis de côté", async () => {
  const d = memory();
  await record(d, ROOT, DOC, "a", { now: 1 });
  await record(d, ROOT, "/data/spec/b.spec.json", "b", { now: 1 });
  await follow(d, ROOT, DOC, "/data/spec/b.spec.json", 7);
  assert.equal((await list(d, ROOT, DOC)).length, 0);
  const [v] = await list(d, ROOT, "/data/spec/b.spec.json");
  assert.equal(await read(d, ROOT, "/data/spec/b.spec.json", v!), "a");
  assert.ok([...d.files.values()].includes("b"), "rien n'est perdu");
  await follow(d, ROOT, "/data/spec", "/data/archives");
  assert.equal((await list(d, ROOT, "/data/archives/b.spec.json")).length, 1);
});

test("un document hors de data/ a son propre dossier de versions", async () => {
  const a = await folderOf(ROOT, "/ailleurs/x.asm"), b = await folderOf(ROOT, "/autre/x.asm");
  assert.notEqual(a, b);
  assert.match(a, /\/data\/\.versions\/\.ailleurs\/x\.asm-[0-9a-f]{10}$/);
});

test("index abîmé : refusé plutôt qu'écrasé", async () => {
  const d = memory();
  await record(d, ROOT, DOC, "a", { now: 1 });
  d.files.set(`${await folderOf(ROOT, DOC)}/index.json`, "{}");
  await assert.rejects(record(d, ROOT, DOC, "b", { now: 9 * EVERY }));
});
