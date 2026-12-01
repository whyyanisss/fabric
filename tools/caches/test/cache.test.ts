import { test } from "node:test";
import assert from "node:assert/strict";
import { addressBits, Cache, missCount, randomSource, type CacheConfig } from "../src/core/cache.ts";

const config = (change: Partial<CacheConfig> = {}): CacheConfig =>
  ({ sets: 4, ways: 1, lineBytes: 16, replacement: "lru", write: "through", allocate: false, ...change });
const run = (c: Cache, addresses: number[]) => addresses.map(a => c.access(a, false).hit);

test("découpage d'une adresse : étiquette, index, déplacement", () => {
  assert.deepEqual(addressBits({ sets: 64, lineBytes: 32 }), { tag: 21, set: 6, offset: 5 });
  const c = new Cache(config({ sets: 64, lineBytes: 32 }));
  assert.deepEqual(c.split(0x12345678), { tag: 0x12345678 >>> 11, set: (0x12345678 >>> 5) & 63, offset: 0x18, base: 0x12345660 });
  assert.deepEqual(c.split(0xfffffffc), { tag: 0x1fffff, set: 63, offset: 28, base: 0xffffffe0 });
});

test("correspondance directe : deux lignes du même ensemble se chassent", () => {
  const c = new Cache(config());
  // 0x00 et 0x40 tombent dans l'ensemble 0.
  assert.deepEqual(run(c, [0x00, 0x04, 0x40, 0x00, 0x10, 0x14]), [false, true, false, false, false, true]);
  assert.deepEqual(c.stats.misses, { obligatoire: 3, "capacité": 0, conflit: 1 });
});

test("deux voies suppriment le conflit", () => {
  const c = new Cache(config({ sets: 2, ways: 2 }));
  assert.deepEqual(run(c, [0x00, 0x40, 0x00, 0x40]), [false, false, true, true]);
});

test("LRU garde la ligne récemment utilisée, FIFO la plus récemment chargée", () => {
  const sequence = [0x00, 0x10, 0x00, 0x20, 0x00];
  const lru = new Cache(config({ sets: 1, ways: 2 })), fifo = new Cache(config({ sets: 1, ways: 2, replacement: "fifo" }));
  assert.deepEqual(run(lru, sequence), [false, false, true, false, true]);
  assert.deepEqual(run(fifo, sequence), [false, false, true, false, false]);
});

test("trop de lignes pour la capacité : défauts de capacité", () => {
  const c = new Cache(config({ sets: 2, ways: 2 }));
  const loop = [0, 1, 2, 3, 4, 5].map(i => i * 16);
  run(c, [...loop, ...loop]);
  assert.deepEqual(c.stats.misses, { obligatoire: 6, "capacité": 6, conflit: 0 });
});

test("écriture immédiate sans allocation : la mémoire est écrite, la ligne n'est pas chargée", () => {
  const c = new Cache(config());
  const miss = c.access(0x00, true);
  assert.deepEqual([miss.hit, miss.way, miss.filled, miss.memoryWrite], [false, null, false, "word"]);
  assert.equal(c.access(0x00, false).miss, "obligatoire", "jamais chargée jusque-là");
  const hit = c.access(0x04, true);
  assert.deepEqual([hit.hit, hit.memoryWrite, c.lines[0]![0]!.dirty], [true, "word", false]);
  assert.deepEqual([c.stats.wordWrites, c.stats.lineWrites, c.stats.fills], [2, 0, 1]);
});

test("écriture différée avec allocation : la ligne modifiée est réécrite quand elle est remplacée", () => {
  const c = new Cache(config({ write: "back", allocate: true }));
  const first = c.access(0x00, true);
  assert.deepEqual([first.filled, first.memoryWrite, c.lines[0]![0]!.dirty], [true, null, true]);
  c.access(0x04, true);
  const evict = c.access(0x40, false);
  assert.deepEqual([evict.evicted, evict.memoryWrite], [{ base: 0, dirty: true }, "line"]);
  assert.deepEqual(c.access(0x80, false).evicted, { base: 0x40, dirty: false });
  assert.deepEqual([c.stats.wordWrites, c.stats.lineWrites], [0, 1]);
});

test("écriture différée sans allocation : un défaut d'écriture va droit en mémoire", () => {
  const c = new Cache(config({ write: "back" }));
  assert.equal(c.access(0x00, true).memoryWrite, "word");
  c.access(0x00, false);
  assert.equal(c.access(0x00, true).memoryWrite, null);
});

test("remplacement aléatoire reproductible", () => {
  const sequence = Array.from({ length: 200 }, (_, i) => ((i * 7) % 13) * 16);
  const hits = () => run(new Cache(config({ sets: 1, ways: 4, replacement: "random" })), sequence);
  assert.deepEqual(hits(), hits());
});

test("contre un modèle de référence naïf, sur des suites tirées au hasard", () => {
  const random = randomSource(123);
  for (let trial = 0; trial < 300; trial++) {
    const c = config({
      sets: 1 << random(4), ways: 1 + random(4), lineBytes: 4 << random(4), replacement: random(2) ? "lru" : "fifo",
      write: random(2) ? "back" : "through", allocate: !!random(2)
    });
    const cache = new Cache(c);
    // Référence : chaque ensemble est une liste de lignes, la prochaine victime en tête.
    const sets: { line: number; dirty: boolean }[][] = Array.from({ length: c.sets }, () => []);
    const expected = { hits: 0, fills: 0, wordWrites: 0, lineWrites: 0 };
    for (let i = 0; i < 300; i++) {
      const addr = random(2048), write = random(3) === 0, line = Math.floor(addr / c.lineBytes), set = sets[line % c.sets]!;
      let at = set.findIndex(e => e.line === line);
      if (at >= 0) {
        expected.hits++;
        if (c.replacement === "lru") { set.push(...set.splice(at, 1)); at = set.length - 1; }
      } else if (!write || c.allocate) {
        if (set.length === c.ways && set.shift()!.dirty) expected.lineWrites++;
        at = set.push({ line, dirty: false }) - 1;
        expected.fills++;
      }
      if (write) { if (c.write === "back" && at >= 0) set[at]!.dirty = true; else expected.wordWrites++; }
      cache.access(addr, write);
    }
    const { hits, fills, wordWrites, lineWrites } = cache.stats;
    assert.deepEqual({ hits, fills, wordWrites, lineWrites }, expected, JSON.stringify(c));
    assert.equal(hits + missCount(cache.stats), 300);
  }
});
