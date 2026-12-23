import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map<string, string>();
Object.assign(globalThis, {
  BroadcastChannel: class { postMessage() {} addEventListener() {} close() {} }, // le vrai garderait le test ouvert
  Prism: { manual: true }, location: { pathname: "/", search: "" }, history: { replaceState() {} }, addEventListener() {}, dispatchEvent: () => true,
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
});
const { platform } = await import("../../../sdk/platform/index.ts");
platform.dialogs.save = async () => "/b.spec.json";
const { SpecHost } = await import("../src/desktop/host.ts");
Object.assign(globalThis, { document: { title: "", hidden: false, addEventListener() {} } });

test("enregistrer sous : ce qui est tapé pendant l'écriture est gardé, dans le nouveau fichier", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] }); // la surveillance du fichier garderait le test ouvert
  const disk: Record<string, string> = { "/a.spec.json": "0" };
  let release = () => {}, writes = 0;
  t.mock.method(platform.fs, "writeText", async (path: string, text: string) => {
    if (!writes++) await new Promise<void>(done => { release = done; });
    disk[path] = text;
  });
  t.mock.method(platform.fs, "readText", async (path: string) => { if (!(path in disk)) throw new Error("absent"); return disk[path]!; });
  platform.fs.listDir = async () => []; // la bibliothèque de composants est relue ensuite : ici, il n'y en a pas
  t.mock.method(platform.fs, "mtimes", async (paths: string[]) => paths.map(() => 1));
  t.mock.method(platform.window, "setTitle", async () => {});
  const host = new SpecHost("/a.spec.json", "0");
  host.receive({ type: "edit", text: "1" } as never);
  const moved = host.saveAs();
  await new Promise(r => setTimeout(r, 20));
  host.receive({ type: "edit", text: "2" } as never);
  release();
  await moved;
  assert.equal(host.name, "b.spec.json");
  assert.equal(host.dirty, true, "« 2 » reste à enregistrer");
  assert.equal(await host.confirmClose(), true);
  await new Promise(r => setTimeout(r, 20)); // la bibliothèque a fini de lire
  assert.deepEqual(disk, { "/a.spec.json": "0", "/b.spec.json": "2" });
});
