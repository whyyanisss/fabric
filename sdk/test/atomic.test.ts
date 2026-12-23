import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replace, writeAtomic } from "../../scripts/atomic.ts";

const failing = (code: string, times: number) => {
  let calls = 0;
  const rename = () => { if (calls++ < times) throw Object.assign(new Error(code), { code }); };
  return { rename, calls: () => calls };
};

test("écriture : dossier créé, contenu remplacé, rien ne traîne", t => {
  const dir = mkdtempSync(join(tmpdir(), "fabric-atomic-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "sous", "a.json");
  writeAtomic(file, "un");
  writeAtomic(file, "deux é");
  assert.equal(readFileSync(file, "utf8"), "deux é");
  assert.deepEqual(readdirSync(join(dir, "sous")), ["a.json"]);
  assert.throws(() => writeAtomic(join(dir, "sous"), "x"), "un dossier n'est pas remplacé");
  assert.deepEqual(readdirSync(dir), ["sous"], "le fichier temporaire est retiré après un échec");
});

test("fichier tenu par un autre programme : on insiste, puis on abandonne ; une autre erreur sort tout de suite", () => {
  const brief = failing("EPERM", 3);
  replace("a", "b", brief.rename, () => {});
  assert.equal(brief.calls(), 4);
  const stuck = failing("EBUSY", Infinity);
  assert.throws(() => replace("a", "b", stuck.rename, () => {}), /EBUSY/);
  assert.equal(stuck.calls(), 11);
  const missing = failing("ENOENT", Infinity);
  assert.throws(() => replace("a", "b", missing.rename, () => {}), /ENOENT/);
  assert.equal(missing.calls(), 1);
});
