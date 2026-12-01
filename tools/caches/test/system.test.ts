import { test } from "node:test";
import assert from "node:assert/strict";
import { missCount } from "../src/core/cache.ts";
import { cacheErrors, DEFAULT_CACHE, DEFAULT_MEMORY, emptyDocument, memoryErrors, parseDocument, serializeDocument, trace } from "../src/core/document.ts";
import { EXAMPLES } from "../src/core/examples.ts";
import { Machine, sweep, variants } from "../src/core/system.ts";
import { listTrace, programTrace, type Trace } from "../src/core/trace.ts";

const ok = (t: ReturnType<typeof listTrace>): Trace => {
  assert.ok("accesses" in t, JSON.stringify(t));
  return t;
};
const example = (id: string) => EXAMPLES.find(e => e.id === id)!.make();
const replay = (id: string) => {
  const d = example(id), m = new Machine(d, ok(trace(d)));
  m.seek(m.trace.accesses.length);
  return m;
};

test("trace d'un programme : instructions et données dans l'ordre d'exécution", () => {
  const t = ok(programTrace(".data\nv: .word 7\n.text\nla r8, v\nlw r8, 0(r8)\nsw r8, 4(r29)"));
  assert.deepEqual(t.accesses.map(a => [a.kind, a.addr, a.row]), [
    ["I", 0x400000, 3], ["I", 0x400004, 3], ["I", 0x400008, 4], ["L", 0x10010000, 4], ["I", 0x40000c, 5], ["E", 0x7ffff000, 5]
  ]);
  assert.deepEqual([t.instructions, t.warning], [4, null]);
  assert.ok(t.pipelineCycles! >= 8);
});

test("trace : erreurs d'assemblage, d'exécution, saisies, boucle sans fin", () => {
  assert.deepEqual(programTrace("nop\nfoo"), { row: 1, message: "Instruction inconnue : 'foo'" });
  assert.match(ok(programTrace("lw r8, 1(r0)")).warning!, /non aligné/);
  assert.match(ok(programTrace("li r2, 5\nsyscall")).warning!, /demande une saisie/);
  assert.equal(ok(programTrace("li r2, 5\nsyscall\nli r2, 10\nsyscall", { inputs: ["3"] })).warning, null);
  const loop = ok(programTrace("a: b a", { limit: 100 }));
  assert.deepEqual([loop.instructions, loop.accesses.length], [100, 100]);
  assert.match(loop.warning!, /partielle/);
});

test("liste d'adresses", () => {
  const t = ok(listTrace("L 0x10 ; un\n# rien\nE 4, 8\n0x20 36\ni 0x400000"));
  assert.deepEqual(t.accesses.map(a => [a.kind, a.addr, a.row]), [["L", 16, 0], ["E", 4, 2], ["E", 8, 2], ["L", 32, 3], ["L", 36, 3], ["I", 0x400000, 4]]);
  assert.deepEqual(listTrace("L 4\nL zz"), { row: 1, message: "Adresse invalide : 'zz'" });
  assert.deepEqual(listTrace("E"), { row: 0, message: "Adresse manquante après « E »" });
  assert.deepEqual("accesses" in listTrace("-4"), false);
});

test("la localité : le parcours par lignes manque quatre fois moins que par colonnes", () => {
  const rows = replay("rows"), columns = replay("columns");
  // 256 mots, 4 par ligne de 16 octets : 64 défauts par lignes, 256 par colonnes dans un cache de 128 octets.
  assert.equal(missCount(rows.data!.stats), 64);
  assert.equal(missCount(columns.data!.stats), 256);
  assert.equal(rows.data!.stats.reads, 256);
  assert.ok(columns.cycles().total > rows.cycles().total);
  assert.equal(rows.cycles().total - rows.cycles().base, 64 * 20);
});

test("avancer, reculer, aller au prochain défaut", () => {
  const d = example("list"), m = new Machine(d, ok(trace(d)));
  m.next();
  m.next();
  assert.deepEqual([m.position, m.last!.cache!.hit], [2, true]);
  const at2 = JSON.stringify(m.data!.lines);
  assert.equal(m.nextMiss(), true);
  assert.equal(m.position, 3);
  m.previous();
  assert.deepEqual([m.position, JSON.stringify(m.data!.lines)], [2, at2]);
  m.seek(0);
  assert.deepEqual([m.position, m.last, m.data!.stats.reads], [0, null, 0]);
});

test("sans cache d'instructions, les chargements d'instructions sont passés", () => {
  const d = example("rows"), m = new Machine(d, ok(trace(d)));
  m.next();
  assert.equal(m.last!.access.kind, "L");
  m.next();
  m.previous();
  assert.equal(m.last!.access.kind, "L");
  assert.equal(m.position, m.last!.index + 1);
  m.previous();
  assert.equal(m.position, 0);
});

test("l'accès montré reste le dernier simulé ; le prochain défaut ignore les accès non suivis", () => {
  const d = example("rows"), m = new Machine(d, ok(trace(d)));
  m.seek(m.trace.accesses.length);
  assert.equal(m.last!.access.kind, "L");
  m.reset();
  let found = 0;
  while (m.nextMiss()) found++;
  assert.equal(found, 64);
});

test("avec mémoire virtuelle, le cache voit les adresses physiques", () => {
  const t = ok(listTrace("0x12340010"));
  const m = new Machine({ ...emptyDocument(), memory: { ...DEFAULT_MEMORY } }, t);
  m.next();
  assert.equal(m.last!.translation!.physical, 0x10);
  assert.deepEqual([m.last!.cache!.set, m.last!.cache!.tag], [1, 0]);
  assert.deepEqual(m.cycles(), { base: 1, cacheStalls: 20, tlbStalls: 30, total: 51 });
});

test("une page chassée quitte aussi les caches : pas de faux succès sur la case réutilisée", () => {
  const config = { ...emptyDocument(), data: { ...DEFAULT_CACHE, write: "back" as const, allocate: true }, memory: { ...DEFAULT_MEMORY, frames: 1 } };
  const m = new Machine(config, ok(listTrace("E 0x1000\nL 0x2000\nL 0x1000")));
  m.next();
  m.next();
  assert.deepEqual([m.last!.cache!.hit, m.last!.cache!.miss], [false, "obligatoire"]);
  assert.deepEqual(m.last!.invalidated, { lines: 1, written: 1 });
  assert.equal(m.data!.stats.lineWrites, 1);
  m.next();
  assert.equal(m.last!.cache!.hit, false);
});

test("exemple de pagination : suite classique, 3 cases", () => {
  assert.equal(replay("pages").memory!.stats.pageFaults, 10);
});

test("comparaison : un paramètre varie, la capacité reste", () => {
  const base = { ...DEFAULT_CACHE, sets: 8, ways: 2 };
  for (const p of ["ways", "line"] as const) {
    const list = variants(base, p);
    assert.ok(list.length > 2);
    for (const v of list) assert.deepEqual([v.config.sets * v.config.ways * v.config.lineBytes, cacheErrors(v.config)], [256, []], v.label);
  }
  assert.equal(variants(base, "ways").at(-1)!.config.sets, 1);
  const d = example("columns"), rows = sweep(d, ok(trace(d)), "data", "size");
  assert.equal(rows.filter(r => r.current).length, 1);
  assert.ok(rows.at(-1)!.rate < rows[0]!.rate, "un cache assez grand règle le parcours par colonnes");
});

test("fichier : écriture, relecture, valeurs manquantes ou refusées", () => {
  for (const e of EXAMPLES) {
    const d = e.make();
    assert.deepEqual(parseDocument(serializeDocument(d)), d, e.id);
    assert.ok("accesses" in trace(d), e.id);
  }
  assert.deepEqual(parseDocument('{"format":"fabric-cache"}'), { ...emptyDocument(), data: null });
  assert.throws(() => parseDocument('{"a":1}'), /Caches et mémoire/);
  assert.throws(() => parseDocument('{"format":"fabric-cache","data":{"sets":3}}'), /puissance de 2/);
  assert.deepEqual(memoryErrors({ ...DEFAULT_MEMORY, tlbEntries: 6, tlbWays: 2 }).length, 1);
});
