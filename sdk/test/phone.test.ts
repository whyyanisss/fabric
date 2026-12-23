import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { NetworkInterfaceInfo } from "node:os";
import { lanAddress, phoneCommands, photoMime, qrPath } from "../../scripts/phone.ts";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const ip = (address: string, internal = false) => [{ address, family: "IPv4", internal } as NetworkInterfaceInfo];
/** Sessions ouvertes par un test : arrêtées à la fin même s'il échoue, sinon leur serveur retient le processus. */
const cleanup: (() => void)[] = [];
afterEach(() => { for (const f of cleanup.splice(0)) f(); });
function start(o = {}) {
  const c = phoneCommands({ host: "127.0.0.1", pollMs: 50, lingerMs: 60, ...o });
  return { ...c, phone_start: async () => { const s = await c.phone_start(); cleanup.push(() => c.phone_stop(s)); return s; } };
}

test("adresse : le partage de l'iPhone d'abord, jamais une carte virtuelle", () => {
  assert.equal(lanAddress({ "vEthernet (WSL)": ip("172.20.192.1"), Ethernet: ip("192.168.1.4"), "Wi-Fi": ip("172.20.10.8") }), "172.20.10.8");
  assert.equal(lanAddress({ "vEthernet (WSL)": ip("172.20.192.1"), lo: ip("127.0.0.1", true) }), null);
});

test("type lu dans les octets", () => {
  assert.equal(photoMime(JPEG), "image/jpeg");
  assert.equal(photoMime(Buffer.from("<svg onload=…>")), null);
  assert.ok(qrPath("http://172.20.10.8:50000/abc").d.startsWith("M"));
});

test("une photo envoyée est remise une seule fois", async () => {
  const c = start(), { id, url } = await c.phone_start();
  assert.equal((await fetch(url)).status, 200);
  const waiting = c.phone_next({ id });
  assert.equal((await fetch(url, { method: "POST", body: JPEG })).status, 204);
  assert.deepEqual(await waiting, { open: true, photos: [{ mime: "image/jpeg", data: JPEG.toString("base64") }] });
  assert.deepEqual(await c.phone_next({ id }), { open: true, photos: [] });
  c.phone_stop({ id });
});

test("mauvaise adresse, contenu étranger et photo trop lourde sont refusés", async () => {
  const c = start(), { id, url } = await c.phone_start();
  assert.equal((await fetch(new URL("/", url))).status, 404);
  assert.equal((await fetch(`${url}x`, { method: "POST", body: JPEG })).status, 404);
  assert.equal((await fetch(url, { method: "POST", body: "<svg/>" })).status, 415);
  const big = await fetch(url, { method: "POST", body: Buffer.alloc(26 * 1024 * 1024) }).then(r => r.status, () => 413);
  assert.equal(big, 413);
  assert.deepEqual((await c.phone_next({ id })).photos, []);
  c.phone_stop({ id });
});

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
/** Attend que l'adresse réponde `status` (0 : plus personne), sans compter sur la vitesse de la machine. */
async function until(url: string, status: number): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if ((await fetch(url, { method: "HEAD" }).then(r => r.status, () => 0)) === status) return;
    await wait(20);
  }
  assert.fail(`${url} : ${status} attendu`);
}

test("arrêt dans SPEC : le téléphone lit « terminé », puis l'adresse ne répond plus", async () => {
  const c = start({ pollMs: 5000, lingerMs: 500 }), { id, url } = await c.phone_start();
  const waiting = c.phone_next({ id });
  c.phone_stop({ id });
  assert.equal((await waiting).open, false);
  assert.equal((await fetch(url, { method: "HEAD" })).status, 410);
  await until(url, 0);
});

test("arrêt depuis le téléphone : les dernières photos arrivent, puis tout se ferme", async () => {
  const c = start({ lingerMs: 500 }), { id, url } = await c.phone_start();
  await fetch(url, { method: "POST", body: JPEG });
  assert.equal((await fetch(`${url}/stop`)).status, 404, "seul un POST arrête");
  assert.equal((await fetch(`${url}/stop`, { method: "POST" })).status, 204);
  assert.equal((await fetch(url, { method: "POST", body: JPEG })).status, 410);
  const r = await c.phone_next({ id });
  assert.deepEqual([r.open, r.photos.length], [false, 1]);
});

test("rien d'autre n'arrête : ni l'attente, ni un second QR code", async () => {
  const c = start({ idleMs: 150, pollMs: 700 }), a = await c.phone_start(), b = await c.phone_start();
  const both = [c.phone_next({ id: a.id }), c.phone_next({ id: b.id })];
  await wait(400); // plus long que idleMs, demande en cours
  for (const r of await Promise.all(both)) assert.equal(r.open, true);
  c.phone_stop({ id: a.id });
  assert.equal((await c.phone_next({ id: b.id })).open, true);
});

test("page de SPEC fermée : sa demande coupée arrête la session", async () => {
  const c = start({ pollMs: 5000, lingerMs: 2000 }), { id, url } = await c.phone_start();
  let arrived = () => {};
  const asking = new Promise<void>(done => { arrived = done; });
  const fabric = createServer(async (_req, res) => { arrived(); const r = await c.phone_next({ id }, res); res.end(JSON.stringify(r)); });
  cleanup.push(() => { fabric.close(); fabric.closeAllConnections(); });
  await new Promise<void>(done => fabric.listen(0, "127.0.0.1", done));
  const page = new AbortController(), asked = fetch(`http://127.0.0.1:${(fabric.address() as { port: number }).port}`, { signal: page.signal }).catch(() => {});
  await asking;
  assert.equal((await fetch(url)).status, 200);
  page.abort();
  await asked;
  await until(url, 410);
});
