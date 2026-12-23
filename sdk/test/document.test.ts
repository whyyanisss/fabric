import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

// Le document n'a besoin de la page que pour son titre.
const store = new Map<string, string>();
Object.assign(globalThis, {
  document: { title: "" }, location: { pathname: "/" }, history: { replaceState() {} },
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
});
const { platform } = await import("../platform/index.ts");
platform.dialogs.save = async () => "/copie.x";
const { DocumentSession } = await import("../document.ts");

/** Un disque lent : chaque écriture ou lecture attend qu'on la termine, dans l'ordre qu'on veut. */
function slowDisk(t: TestContext, content: string) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const disk = { content, at: 1, writes: [] as { path: string; text: string; end: (error?: Error) => void }[], reads: [] as (() => void)[], slowReads: false };
  t.mock.method(platform.fs, "writeText", (path: string, text: string) => new Promise<void>((done, fail) => {
    disk.writes.push({ path, text, end: error => { if (error) { fail(error); return; } disk.content = text; disk.at++; done(); } });
  }));
  t.mock.method(platform.fs, "readText", () => {
    const text = disk.content;
    return disk.slowReads ? new Promise<string>(done => disk.reads.push(() => done(text))) : Promise.resolve(text);
  });
  t.mock.method(platform.fs, "mtimes", async () => [disk.at]);
  t.mock.method(platform.window, "setTitle", async () => {});
  return disk;
}
const settle = () => new Promise(r => setImmediate(r));
const session = (text: string) => new DocumentSession({ tool: "x", suffix: ".x", label: "x", create: async () => null } as unknown as ConstructorParameters<typeof DocumentSession>[0], "/x.x", text);

test("deux enregistrements rapprochés : un seul à la fois, le dernier texte gagne", async t => {
  const disk = slowDisk(t, "0"), doc = session("0");
  doc.setText("1");
  const first = doc.save();
  doc.setText("2");
  const second = doc.save();
  doc.setText("3");
  const third = doc.save();
  await settle();
  assert.deepEqual(disk.writes.map(w => w.text), ["1"], "le deuxième attend la fin du premier");
  disk.writes[0]!.end();
  await settle();
  assert.deepEqual(disk.writes.map(w => w.text), ["1", "3"], "le texte intermédiaire n'est pas écrit pour rien");
  disk.writes[1]!.end();
  assert.deepEqual(await Promise.all([first, second, third]), [true, true, true]);
  assert.equal(disk.content, "3");
  assert.equal(doc.dirty, false);
});

test("la surveillance du fichier ne remet pas une version dépassée", async t => {
  const disk = slowDisk(t, "0"), doc = session("0"), reloaded: string[] = [];
  doc.onReload(text => reloaded.push(text));
  await settle();
  doc.setText("1");
  void doc.save();
  await settle();
  disk.writes[0]!.end();
  await settle();
  // Le passage suivant voit la nouvelle date et commence à lire « 1 »…
  disk.slowReads = true;
  t.mock.timers.tick(1500);
  await settle();
  assert.equal(disk.reads.length, 1);
  // …mais « 2 » est enregistré avant la fin de cette lecture.
  doc.setText("2");
  void doc.save();
  await settle();
  disk.writes[1]!.end();
  await settle();
  disk.reads[0]!();
  await settle();
  assert.deepEqual(reloaded, []);
  assert.equal(doc.text, "2");
});

test("une vraie modification extérieure est rechargée", async t => {
  const disk = slowDisk(t, "0"), doc = session("0"), reloaded: string[] = [];
  doc.onReload(text => reloaded.push(text));
  await settle();
  disk.content = "ailleurs";
  disk.at++;
  t.mock.timers.tick(1500);
  await settle();
  assert.deepEqual(reloaded, ["ailleurs"]);
  assert.equal(doc.dirty, false);
});

test("enregistrer sous : ce qui est tapé pendant l'écriture reste à enregistrer", async t => {
  const disk = slowDisk(t, "0"), doc = session("0");
  doc.setText("1");
  const saved = doc.saveAs();
  await settle();
  doc.setText("2");
  disk.writes[0]!.end();
  assert.equal(await saved, true);
  assert.equal(doc.file, "/copie.x");
  assert.equal(disk.content, "1");
  assert.equal(doc.dirty, true);
});

test("enregistrer sous, puis un enregistrement pendant l'écriture : il va dans le nouveau fichier", async t => {
  const disk = slowDisk(t, "0"), doc = session("0");
  doc.setText("1");
  const moved = doc.saveAs();
  await settle();
  doc.setText("2");
  const saved = doc.save();
  await settle();
  assert.equal(disk.writes.length, 1, "un seul à la fois");
  disk.writes[0]!.end();
  await settle();
  disk.writes[1]!.end();
  assert.deepEqual(await Promise.all([moved, saved]), [true, true]);
  assert.deepEqual(disk.writes.map(w => [w.path, w.text]), [["/copie.x", "1"], ["/copie.x", "2"]]);
  assert.equal(doc.dirty, false);
});

test("« Recharger » prend le disque tel qu'il est au moment du clic", async t => {
  // Juste assez de page pour afficher le message.
  const buttons: { textContent: string; onclick?: () => void }[] = [];
  const make = (tag: string) => {
    const e = { textContent: "", style: {}, isConnected: true, classList: { add() {} }, setAttribute() {}, remove() {},
      append(...all: unknown[]) { for (const c of all) if (typeof c === "string") e.textContent = c; } };
    if (tag === "button") buttons.push(e);
    return e;
  };
  Object.assign(document, { createElement: make, head: make("head"), body: make("body") });
  const disk = slowDisk(t, "0"), doc = session("0");
  await settle();
  doc.setText("à moi");
  disk.content = "ailleurs 1";
  disk.at++;
  t.mock.timers.tick(1500);
  await settle();
  const reload = buttons.filter(b => b.textContent.startsWith("Recharger"));
  assert.equal(reload.length, 1);
  disk.content = "ailleurs 2";
  reload[0]!.onclick!();
  await settle();
  assert.equal(doc.text, "ailleurs 2");
  assert.equal(doc.dirty, false);
});

test("enregistrement automatique : après la pause, sans écraser une version venue d'ailleurs", async t => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
  const disk = { content: "0", at: 1 }, writes: string[] = [];
  t.mock.method(platform.fs, "writeText", async (_: string, text: string) => { writes.push(text); disk.content = text; disk.at++; });
  t.mock.method(platform.fs, "readText", async () => disk.content);
  t.mock.method(platform.fs, "mtimes", async () => [disk.at]);
  t.mock.method(platform.window, "setTitle", async () => {});
  const doc = new DocumentSession({ tool: "x", suffix: ".x", label: "x", autosave: true, create: async () => null }, "/x.x", "0");
  const kept: string[] = [], reloaded: string[] = [];
  doc.onSaved = (_, text) => kept.push(text);
  doc.onReload(text => reloaded.push(text));
  doc.setText("1");
  t.mock.timers.tick(900);
  await settle();
  assert.deepEqual(writes, [], "la pause n'est pas finie");
  t.mock.timers.tick(200);
  await settle();
  assert.deepEqual([writes, kept, doc.dirty], [["1"], ["1"], false]);
  // Le même fichier, changé ailleurs pendant qu'on tape.
  disk.content = "ailleurs";
  doc.setText("2");
  t.mock.method(doc as unknown as { onDiskChange(): Promise<void> }, "onDiskChange", async () => {});
  t.mock.timers.tick(1100);
  await settle();
  assert.equal(disk.content, "ailleurs");
  assert.equal(doc.dirty, true);
});
