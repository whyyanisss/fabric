import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readFace } from "../sfnt.ts";
// Référence : le lecteur côté Node de SPEC, que celui du navigateur doit suivre.
import { readFaceInfo } from "../../tools/spec/src/export/fontScan.ts";

const DIR = join(process.env.WINDIR ?? "C:\\Windows", "Fonts");

test("lecture d'en-tête : mêmes réponses que le lecteur de SPEC sur les polices de la machine", { skip: !existsSync(DIR) }, async () => {
  const files = readdirSync(DIR).filter(f => /\.(ttf|otf)$/i.test(f)).slice(0, 150);
  assert.ok(files.length > 0);
  const differences: string[] = [];
  for (const f of files) {
    const expected = readFaceInfo(join(DIR, f));
    const got = await readFace(new Blob([readFileSync(join(DIR, f))]));
    if (!expected || !expected.family) continue;
    const { path: _, ...rest } = expected;
    if (JSON.stringify(got, Object.keys(rest).sort()) !== JSON.stringify(rest, Object.keys(rest).sort())) differences.push(`${f} : ${JSON.stringify(got)} ≠ ${JSON.stringify(rest)}`);
  }
  assert.deepEqual(differences, []);
});

test("lecture d'en-tête : un fichier qui n'est pas une police est refusé", async () => {
  assert.equal(await readFace(new Blob(["pas une police"])), null);
  assert.equal(await readFace(new Blob([])), null);
});
