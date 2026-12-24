import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { locate, POINTER, readPointer, removePointer, renamePointer, setPointer, within } from "../pointer.ts";
import { scan } from "../find.ts";

const disk = {
  listDir: async (p: string) => readdirSync(p, { withFileTypes: true }).map(e => ({ name: e.name, dir: e.isDirectory() })),
  readText: async (p: string) => readFileSync(p, "utf8"),
  writeText: async (p: string, t: string) => writeFileSync(p, t),
  mtimes: async (l: string[]) => l.map(() => 1)
};
const box = (run: (root: string, archi: string, ue: string) => Promise<void>) => async () => {
  const top = mkdtempSync(join(tmpdir(), "fabric-")), root = join(top, "data"), archi = join(root, "spec", "Archi"), ue = join(top, "M1", "ARCHI");
  try {
    for (const d of [archi, join(root, "mips"), join(ue, "TD", "S1")]) mkdirSync(d, { recursive: true });
    writeFileSync(join(ue, "TD", "S1", "td1.pdf"), "pdf");
    writeFileSync(join(archi, "a.spec.json"), "{}");
    await run(root, archi, ue);
  } finally { rmSync(top, { recursive: true, force: true }); }
};

test("pointer : un seul par dossier, renommé, retiré, sans jamais toucher au dossier visé", box(async (_root, archi, ue) => {
  await setPointer(disk, archi, ue + "\\");
  await assert.rejects(setPointer(disk, archi, join(ue, "TD")), /déjà un pointer/);
  await renamePointer(disk, archi, "Cours");
  assert.deepEqual(await readPointer(disk, archi), { name: "Cours", path: ue });
  await assert.rejects(renamePointer(disk, archi, "a.spec.json"), /existe déjà/);
  await removePointer(disk, archi);
  assert.equal(await readPointer(disk, archi), null);
  assert.ok(existsSync(join(ue, "TD", "S1", "td1.pdf")));
  await setPointer(disk, archi, join(ue, "TD"));
  assert.equal((await readPointer(disk, archi))!.name, "TD", "de nouveau possible une fois retiré");
}));

test("pointer : un vrai dossier du même nom garde le sien ; un fichier abîmé n'est pas écrasé", box(async (_root, archi, ue) => {
  await setPointer(disk, archi, ue);
  mkdirSync(join(archi, "ARCHI"));
  assert.equal((await readPointer(disk, archi))!.name, "ARCHI 2");
  writeFileSync(join(archi, POINTER), "{abîmé");
  assert.equal(await readPointer(disk, archi), null);
  await assert.rejects(setPointer(disk, archi, ue), /illisible/);
  assert.equal(readFileSync(join(archi, POINTER), "utf8"), "{abîmé");
}));

test("parcours : on sort de data/ par un pointer ; vers un autre dossier de data/, on y va vraiment", box(async (root, archi, ue) => {
  await setPointer(disk, archi, ue);
  await setPointer(disk, join(root, "spec"), join(root, "mips"));
  assert.deepEqual(await locate(disk, root, "spec/Archi"), { at: "spec/Archi", dir: archi, outside: false });
  assert.deepEqual(await locate(disk, root, "spec/Archi/ARCHI/TD"), { at: "spec/Archi/ARCHI/TD", dir: join(ue, "TD"), outside: true });
  assert.deepEqual(await locate(disk, root, "spec/mips"), { at: "mips", dir: join(root, "mips"), outside: false });
  assert.ok(!within(root, `${root}2`));
}));

test("recherche : les fichiers visés sont trouvés, une seule fois, marqués hors de data/", box(async (root, archi, ue) => {
  await setPointer(disk, archi, ue);
  await setPointer(disk, join(root, "mips"), ue);
  const found = await scan(disk, root), pdf = found.filter(f => f.rel.endsWith("td1.pdf"));
  assert.equal(pdf.length, 1);
  assert.equal(pdf[0]!.path, join(ue, "TD", "S1", "td1.pdf"));
  assert.equal(pdf[0]!.outside, true);
  assert.equal(pdf[0]!.behind, found.find(f => f.pointer)!.rel);
  assert.equal(found.find(f => f.rel === "spec/Archi")!.to, ue, "son dossier sait où il mène");
  assert.equal(found.find(f => f.rel === "spec/Archi/a.spec.json")!.outside, undefined);
}));
