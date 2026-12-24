import { test } from "node:test";
import assert from "node:assert/strict";
import { diffLines, facts, readable } from "../doc-text.ts";
import { byName, Contents, onlyNamed, pointersNamed, scan, splitNear, stem, trail } from "../find.ts";

const spec = JSON.stringify({ pages: [{}], objects: { a: { type: "text", props: { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Aléa de données" }] }] } } } } });
const TREE: Record<string, string> = { "/d/spec/a.spec.json": spec, "/d/mips/tri.asm": "main: li r4, 1 ; début\n", "/d/.versions/x.asm": "main", "/d/spec/a.assets/i.png": "main", "/d/tracfin/t.tracfin.json": "main" };
let reads = 0;
const disk = {
  listDir: async (p: string) => [...new Map(Object.keys(TREE).filter(k => k.startsWith(`${p}/`)).map(k => { const [name, ...rest] = k.slice(p.length + 1).split("/"); return [name!, { name: name!, dir: rest.length > 0 }]; })).values()],
  readText: async (p: string) => { reads++; return TREE[p]!; },
  mtimes: async (l: string[]) => l.map(() => 1)
};

test("scan : ni fichiers cachés, ni images, ni dossiers des outils", async () => {
  assert.deepEqual((await scan(disk, "/d")).map(f => f.rel).sort(), ["mips/tri.asm", "spec/a.spec.json", "tracfin/t.tracfin.json"]);
});

test("recherche par nom : un dossier trouvé ne fait pas venir son contenu, sauf si un mot est dans le nom", () => {
  const all = ["spec/ARCHI", "spec/ARCHI/TD/TD1.pdf", "spec/ARCHI/Cours/CM1.pdf", "spec/vieux archi.spec.json"].map(rel => ({ rel, path: rel, dir: !rel.includes(".") }));
  const found = (q: string) => byName(all, q).map(f => f.rel);
  assert.deepEqual(found("archi"), ["spec/ARCHI", "spec/vieux archi.spec.json"]);
  assert.deepEqual(found("archi td1"), ["spec/ARCHI/TD/TD1.pdf"]);
  assert.deepEqual(found("rien"), []);
});

test("nommer un pointer le montre lui, pas son contenu ; un autre mot y cherche", () => {
  const p = "spec/S1/ARCHI", inside = ["TD", "TD/TD3 archi.pdf", "TP/a/b/archi.asm"].map(n => ({ rel: `${p}/${n}`, path: n, dir: n === "TD", outside: true, behind: p }));
  const all = [{ rel: "spec/S1", path: "S1", dir: true, to: "D:\\ARCHI" }, { rel: p, path: "D:\\ARCHI", dir: true, outside: true, pointer: true }, ...inside];
  const found = (q: string) => byName(all, q).map(f => f.rel);
  assert.deepEqual(found("archi"), [p]);
  assert.deepEqual(found("arch"), [p], "dès les premières lettres");
  assert.deepEqual(found("s1"), ["spec/S1"]);
  assert.deepEqual(found("archi td3"), [`${p}/TD/TD3 archi.pdf`]);
  assert.deepEqual(found("td3"), [`${p}/TD/TD3 archi.pdf`]);
  assert.deepEqual(["archi", "s1", "td3"].map(q => pointersNamed(all, q).length), [1, 1, 0]);
  assert.ok(!onlyNamed(all[1]!, "archi"), "le pointer reste");
  assert.deepEqual(inside.map(trail), ["→ ARCHI", "→ ARCHI / TD", "→ ARCHI / … / b"]);
});

test("recherche dans le contenu : accents, un résultat par document, comptes et offres jamais lus, textes gardés", async () => {
  const c = new Contents(disk), files = Object.keys(TREE).filter(k => !k.includes("/."));
  assert.deepEqual(await c.search(files, "alea donnees"), [{ file: "/d/spec/a.spec.json", line: "Aléa de données" }]);
  const before = reads;
  assert.deepEqual((await c.search(files, "main")).map(h => h.file), ["/d/mips/tri.asm"]);
  assert.equal(reads, before, "déjà lus");
});

test("dossier du document ouvert : ses fichiers d'abord, dans l'ordre reçu, pas ceux de ses sous-dossiers", () => {
  const files = ["C:\\d\\mips\\a.asm", "C:\\d\\spec\\b.spec.json", "c:/D/Spec/a.spec.json", "C:\\d\\spec\\old\\c.spec.json"];
  assert.deepEqual(splitNear(files, "C:\\d\\spec\\x.spec.json"), { near: [files[1], files[2]], far: [files[0], files[3]] });
  assert.deepEqual(splitNear(files, ""), { near: [], far: files });
});

test("noms, résumés et types lisibles", () => {
  assert.equal(stem("C:\\x\\fiche 1.spec.json"), "fiche 1");
  assert.equal(stem("/x/a.asm"), "a");
  assert.equal(facts("a.spec.json", spec), "1 page, 1 objet");
  assert.equal(facts("a.asm", "a\nb\n"), "2 lignes");
  assert.equal(facts("a.spec.json", "x"), "contenu illisible");
  assert.equal(readable("x.jobs.json", "{}"), null);
});

test("différences : ce qui est commun est reconnu, et chaque côté se reconstitue", () => {
  const a = "a b c d e f".split(" "), b = "a x c d f g".split(" "), d = diffLines(a, b);
  assert.deepEqual(d.filter(l => l.kind !== "add").map(l => l.text), a);
  assert.deepEqual(d.filter(l => l.kind !== "del").map(l => l.text), b);
  assert.equal(d.filter(l => l.kind === "same").length, 4);
  assert.deepEqual(diffLines(["li r2, 1 ; x", "b"], ["   li  r2, 1   ; x", "c"]).map(l => l.kind), ["same", "del", "add"], "les espaces ne comptent pas");
  assert.deepEqual(diffLines([], ["z"]), [{ kind: "add", text: "z" }]);
});
