import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Le cœur (src/core) est du TypeScript pur : il n'importe ni l'application, ni le SDK, ni Node, ni le DOM. */
test("architecture : le cœur reste pur (il ne dépend que du cœur MIPS)", () => {
  const dir = fileURLToPath(new URL("../src/core/", import.meta.url));
  const bad: string[] = [];
  for (const f of readdirSync(dir)) {
    const src = readFileSync(join(dir, f), "utf8");
    for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) if (!m[1]!.startsWith("./") && !m[1]!.startsWith("../../../mips/src/core/")) bad.push(`${f} → ${m[1]}`);
    const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").replace(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g, '""');
    if (/\b(document|window|localStorage)\.\w|\bprocess\.\w|\bBuffer\.\w/.test(code)) bad.push(`${f} : accès au DOM ou à Node`);
  }
  assert.deepEqual(bad, []);
});
