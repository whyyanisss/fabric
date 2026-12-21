import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTOSAVE, Autosave, type Clock } from "../src/desktop/autosave.ts";

function clock(): Clock & { go(ms: number): Promise<void> } {
  let t = 0, next = 1;
  const jobs = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    set: (fn, ms) => { jobs.set(next, { at: t + ms, fn }); return next++; },
    clear: h => { jobs.delete(h as number); },
    async go(ms) {
      for (const end = t + ms; t < end;) {
        t += 100;
        for (const [k, j] of [...jobs]) if (j.at <= t) { jobs.delete(k); j.fn(); await new Promise(r => setImmediate(r)); }
      }
    }
  };
}

test("enregistrement automatique : une seule écriture après la pause, rien sans modification", async () => {
  const c = clock(); let n = 0;
  const a = new Autosave(async () => { n++; return true; }, c);
  await c.go(20000); assert.equal(n, 0);
  a.touch(); await c.go(500); a.touch(); await c.go(500); assert.equal(n, 0);
  await c.go(1000); assert.equal(n, 1);
  await c.go(60000); assert.equal(n, 1);
});

test("enregistrement automatique : une frappe sans pause est écrite quand même", async () => {
  const c = clock(); let n = 0;
  const a = new Autosave(async () => { n++; return true; }, c);
  for (let i = 0; i < 40; i++) { a.touch(); await c.go(500); }
  assert.ok(n >= 2, String(n));
});

test("enregistrement automatique : un échec est retenté", async () => {
  const c = clock(); let n = 0;
  const a = new Autosave(async () => ++n > 1, c);
  a.touch(); await c.go(AUTOSAVE.pause); assert.equal(n, 1);
  await c.go(AUTOSAVE.retry); assert.equal(n, 2);
  await c.go(60000); assert.equal(n, 2);
});
