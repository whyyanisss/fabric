import { test } from "node:test";
import assert from "node:assert/strict";
import { rewrite } from "../locked.ts";

/** Un verrou par nom, comme celui du navigateur. */
function locks() {
  const tails = new Map<string, Promise<unknown>>();
  return { request: (name: string, run: () => Promise<unknown>) => {
    const next = (tails.get(name) ?? Promise.resolve()).then(run);
    tails.set(name, next.catch(() => {}));
    return next;
  } };
}
const settle = () => new Promise<void>(r => setImmediate(r));

test("deux fenêtres ajoutent en même temps : rien n'est perdu", async t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: locks() } });
  t.after(() => { if (before) Object.defineProperty(globalThis, "navigator", before); });
  let disk: string[] = [], writes = 0;
  const read = async () => { const now = disk; await settle(); return now; };
  const save = async (next: string[]) => { await settle(); disk = next; writes++; };
  await Promise.all(["a", "b", "c"].map(x => rewrite("essai", read, l => [...l, x], save)));
  assert.deepEqual(disk, ["a", "b", "c"]);
  await rewrite("essai", read, l => l, save);
  assert.equal(writes, 3, "rien n'a changé : rien n'est écrit");
});
