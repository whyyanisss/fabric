import { test } from "node:test";
import assert from "node:assert/strict";
import { virtualBits, VirtualMemory, type VmConfig } from "../src/core/vm.ts";

const config = (change: Partial<VmConfig> = {}): VmConfig =>
  ({ pageBytes: 4096, levels: 2, tlbEntries: 4, tlbWays: 4, tlbReplacement: "lru", frames: 3, pageReplacement: "lru", ...change });
/** La suite classique qui montre l'anomalie de Belady. */
const SEQUENCE = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];
const faults = (change: Partial<VmConfig>) => {
  const m = new VirtualMemory(config(change));
  for (const page of SEQUENCE) m.translate(page * 4096, false);
  return m.stats.pageFaults;
};

test("découpage d'une adresse virtuelle", () => {
  assert.deepEqual(virtualBits({ pageBytes: 4096, levels: 2 }), { indexes: [10, 10], offset: 12 });
  assert.deepEqual(virtualBits({ pageBytes: 4096, levels: 1 }), { indexes: [20], offset: 12 });
  assert.deepEqual(virtualBits({ pageBytes: 8192, levels: 2 }), { indexes: [10, 9], offset: 13 });
  const r = new VirtualMemory(config()).translate(0x10012abc, false);
  assert.deepEqual([r.vpn, r.offset, r.indexes], [0x10012, 0xabc, [0x40, 0x12]]);
  assert.equal(r.physical, 0xabc, "première page chargée : case 0");
});

test("remplacement de pages : FIFO, LRU et anomalie de Belady", () => {
  assert.equal(faults({ pageReplacement: "fifo", frames: 3 }), 9);
  assert.equal(faults({ pageReplacement: "fifo", frames: 4 }), 10, "plus de cases, plus de défauts");
  assert.equal(faults({ pageReplacement: "lru", frames: 3 }), 10);
  assert.equal(faults({ pageReplacement: "lru", frames: 4 }), 8);
});

test("horloge : une page référencée a droit à une seconde chance", () => {
  const m = new VirtualMemory(config({ pageReplacement: "clock" }));
  const touch = (p: number) => m.translate(p * 4096, false);
  [1, 2, 3].forEach(touch);
  // Toutes référencées : l'aiguille fait un tour complet et reprend la case 0.
  assert.deepEqual(touch(4).evicted, { vpn: 1, dirty: false });
  touch(2);
  assert.deepEqual(touch(5).evicted, { vpn: 3, dirty: false }, "2 vient d'être référencée");
});

test("une page modifiée est réécrite sur disque quand elle part, et quitte la TLB", () => {
  const m = new VirtualMemory(config({ frames: 1 }));
  m.translate(0x1000, true);
  assert.equal(m.translate(0x1004, false).tlbHit, true);
  const r = m.translate(0x2000, false);
  assert.deepEqual([r.pageFault, r.evicted, m.stats.pageWrites], [true, { vpn: 1, dirty: true }, 1]);
  const back = m.translate(0x1000, false);
  assert.deepEqual([back.tlbHit, back.pageFault], [false, true]);
});

test("TLB : défaut sans défaut de page quand la page est encore en mémoire", () => {
  const m = new VirtualMemory(config({ tlbEntries: 1, tlbWays: 1 }));
  m.translate(0x1000, false);
  m.translate(0x2000, false);
  const r = m.translate(0x1000, false);
  assert.deepEqual([r.tlbHit, r.pageFault, r.frame], [false, false, 0]);
  assert.deepEqual(m.stats, { accesses: 3, tlbHits: 0, tlbMisses: 3, pageFaults: 2, pageWrites: 0 });
});

test("TLB à correspondance directe : deux pages du même ensemble se chassent", () => {
  const m = new VirtualMemory(config({ tlbEntries: 4, tlbWays: 1, frames: 8 }));
  for (const p of [0, 4, 0]) m.translate(p * 4096, false);
  assert.equal(m.stats.tlbMisses, 3);
  assert.equal(m.stats.pageFaults, 2);
});
