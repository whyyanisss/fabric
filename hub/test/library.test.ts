import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { duplicate, move, relocate, splitName, trash, type Disk } from "../library.ts";

const disk: Disk = {
  exists: async p => existsSync(p),
  mkdir: async p => void mkdirSync(p, { recursive: true }),
  rename: async (a, b) => renameSync(a, b),
  readText: async p => readFileSync(p, "utf8"),
  writeText: async (p, t) => writeFileSync(p, t),
  readBytes: async p => readFileSync(p),
  writeBytes: async (p, b) => writeFileSync(p, b),
  listDir: async p => readdirSync(p, { withFileTypes: true }).map(e => ({ name: e.name, dir: e.isDirectory() }))
};

const spec = (asset: string, source: string) => JSON.stringify({
  assets: { a1: { path: asset } },
  objects: { o1: { type: "block", props: { source: { file: source } } }, o2: { type: "asmpipe", props: { source: "nop" } } }
}, null, 2);

function sandbox(run: (root: string) => Promise<void>) {
  return async () => {
    const root = mkdtempSync(join(tmpdir(), "fabric-"));
    try {
      mkdirSync(join(root, "a.assets"));
      writeFileSync(join(root, "a.assets", "img.png"), "png");
      writeFileSync(join(root, "a.spec.json"), spec("a.assets/img.png", "../src/m.v"));
      mkdirSync(join(root, "projet"));
      await run(root);
    } finally { rmSync(root, { recursive: true, force: true }); }
  };
}
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));

test("noms composés", () => {
  assert.deepEqual(splitName("notes v1.spec.json"), ["notes v1", ".spec.json"]);
  assert.deepEqual(splitName("nand.cell.json"), ["nand", ".cell.json"]);
  assert.deepEqual(splitName("boucle.asm"), ["boucle", ".asm"]);
  assert.deepEqual(splitName("Makefile"), ["Makefile", ""]);
});

test("déplacer un document SPEC emmène ses images et garde le lien Verilog", sandbox(async root => {
  await move(disk, join(root, "a.spec.json"), join(root, "projet", "b.spec.json"), false);
  assert.ok(existsSync(join(root, "projet", "b.assets", "img.png")));
  assert.ok(!existsSync(join(root, "a.assets")));
  const doc = read(join(root, "projet", "b.spec.json"));
  assert.equal(doc.assets.a1.path, "b.assets/img.png");
  assert.equal(doc.objects.o1.props.source.file, "../../src/m.v");
  assert.equal(doc.objects.o2.props.source, "nop");
}));

test("rien n'est écrasé, et un dossier ne va pas dans lui-même", sandbox(async root => {
  writeFileSync(join(root, "projet", "a.spec.json"), "{}");
  await assert.rejects(move(disk, join(root, "a.spec.json"), join(root, "projet", "a.spec.json"), false), /existe déjà/);
  await assert.rejects(move(disk, join(root, "projet"), join(root, "projet", "dedans"), true), /lui-même/);
  assert.ok(existsSync(join(root, "a.spec.json")) && existsSync(join(root, "a.assets", "img.png")));
}));

test("dupliquer copie les images ; la corbeille garde tout", sandbox(async root => {
  const copy = await duplicate(disk, join(root, "a.spec.json"), false);
  assert.equal(copy.replace(/.*[\\/]/, ""), "a 2.spec.json");
  assert.equal(read(copy).assets.a1.path, "a 2.assets/img.png");
  assert.ok(existsSync(join(root, "a 2.assets", "img.png")));
  const gone = await trash(disk, root, copy, false);
  assert.ok(existsSync(gone) && gone.includes(".corbeille"));
  assert.ok(existsSync(join(root, ".corbeille", "a 2.assets", "img.png")));
}));

test("un dossier déplacé garde ses liens, dedans comme dehors", sandbox(async root => {
  mkdirSync(join(root, "p", "docs"), { recursive: true });
  writeFileSync(join(root, "p", "docs", "d.spec.json"), spec("d.assets/i.png", "../m.v"));
  writeFileSync(join(root, "p", "docs", "e.spec.json"), spec("e.assets/i.png", "../../m.v"));
  await move(disk, join(root, "p"), join(root, "projet", "p"), true);
  const file = (n: string) => read(join(root, "projet", "p", "docs", n)).objects.o1.props.source.file;
  assert.equal(file("d.spec.json"), "../m.v");
  assert.equal(file("e.spec.json"), "../../../m.v");
}));

test("un texte illisible n'est pas modifié", () => {
  assert.equal(relocate("pas du JSON", "/x/a.spec.json", "/y/a.spec.json"), "pas du JSON");
});
