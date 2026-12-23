import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyBin } from "../../scripts/bin.ts";

test("vider le bin : son contenu et ses versions, rien d'autre", () => {
  const root = mkdtempSync(join(tmpdir(), "fabric-bin-"));
  try {
    const put = (...p: string[]) => { mkdirSync(join(root, ...p.slice(0, -1)), { recursive: true }); writeFileSync(join(root, ...p), "x"); };
    put(".corbeille", "a.asm");
    put(".corbeille", "Cours", "b.spec.json");
    put(".corbeille", ".origines.json");
    put(".versions", ".corbeille", "a.asm", "0.txt");
    put(".versions", "mips", "c.asm", "0.txt");
    put("mips", "c.asm");
    // Un lien rangé dans le bin disparaît, pas ce qu'il désigne.
    symlinkSync(join(root, "mips"), join(root, ".corbeille", "lien"), "junction");
    emptyBin(root);
    assert.deepEqual(readdirSync(join(root, ".corbeille")), []);
    assert.deepEqual(readdirSync(join(root, ".versions", ".corbeille")), []);
    assert.ok(existsSync(join(root, "mips", "c.asm")) && existsSync(join(root, ".versions", "mips", "c.asm", "0.txt")));
    emptyBin(join(root, "absent"));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
