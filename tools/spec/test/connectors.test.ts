import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  copyObjects, createDocument, deleteObjects, duplicateObjects, moveObjects, newId, pasteObjects, validateDocument,
  type SpecDocument, type SpecObject
} from "../src/core/model/index.ts";
import { blockProps, portPlaces } from "../src/core/blocks/blocks.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import {
  connectorProps, connectorScene, createConnector, orthogonal, orthogonalVia, relayoutConnectors, resolveEnd, type End
} from "../src/core/connectors/connectors.ts";
import { objectItem } from "../src/core/scene/scene.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function setup(): { d: SpecDocument; page: string; add: (o: SpecObject) => SpecObject } {
  const d = createDocument("Fils", NOW);
  const page = d.pages[0]!.id;
  const add = (o: SpecObject) => { o.page = page; d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
  return { d, page, add };
}
const port = (o: SpecObject, name: string) => blockProps(o).ports.find(p => p.name === name)!.id;
const pts = (o: SpecObject): [number, number][] => connectorProps(o).points.map(([x, y]) => [x + o.x, y + o.y]);
function wire(d: SpecDocument, page: string, from: End, to: End, extra: Partial<Parameters<typeof createConnector>[5]> = {}): SpecObject {
  const c = createConnector(d, newId("o"), page, from, to, extra);
  d.objects[c.id] = c;
  d.pages[0]!.order.push(c.id);
  return c;
}
const orthogonalOnly = (p: [number, number][]) => p.every((q, i) => i === 0 || q[0] === p[i - 1]![0] || q[1] === p[i - 1]![1]);

test("deux ports face à face à la même hauteur : fil droit, sans coude", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("shl", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("shl", page, 70, 40, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "y") }, { obj: a.id, port: port(a, "a") });
  const p = pts(c);
  assert.equal(p.length, 2);
  assert.equal(p[0]![1], p[1]![1]);
  assert.deepEqual(validateDocument(d), []);
});

test("hauteurs différentes : fil orthogonal, départ et arrivée perpendiculaires aux ports, coudes sur la grille", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("add", page, 80, 70, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "q") }, { obj: a.id, port: port(a, "b") });
  const p = pts(c);
  assert.ok(orthogonalOnly(p), JSON.stringify(p));
  assert.ok(p[1]![0] > p[0]![0], "part vers la droite");
  assert.ok(p[p.length - 2]![0] < p[p.length - 1]![0], "arrive par la gauche");
  for (const q of p) for (const v of q) assert.ok(v % 2.5 === 0, `${v} sur la grille (ou à mi-pas, en face du port)`);
});

test("les fils suivent les blocs ; les propriétés ne sont remplacées que si le tracé change", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("shl", page, 70, 40, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "q") }, { obj: a.id, port: port(a, "a") });
  const before = c.props;
  assert.equal(relayoutConnectors(d), 0);
  assert.equal(c.props, before, "rien n'a bougé : même objet de propriétés");
  moveObjects(d, [a.id], 10, 20);
  assert.equal(relayoutConnectors(d), 1);
  const p = pts(c), end = resolveEnd(id => d.objects[id], connectorProps(c).to)!;
  assert.deepEqual(p.at(-1), [end.x, end.y]);
  assert.ok(orthogonalOnly(p));
});

test("supprimer un bloc supprime ses connexions ; dupliquer deux blocs duplique le fil qui les relie", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("shl", page, 70, 40, FONTS, { doc: d }));
  const b = add(createBlock("output", page, 120, 40, FONTS, { doc: d }));
  const c1 = wire(d, page, { obj: r.id, port: port(r, "q") }, { obj: a.id, port: port(a, "a") });
  wire(d, page, { obj: a.id, port: port(a, "y") }, { obj: b.id, port: port(b, "a") });
  // Copie de r et a : le fil r→a vient avec (interne), pas le fil a→b.
  const clip = copyObjects(d, [r.id, a.id]);
  assert.equal(clip.objects.filter(o => o.type === "connector").length, 1);
  const ids = duplicateObjects(d, [r.id, a.id], 0, 40);
  relayoutConnectors(d);
  const copy = ids.map(id => d.objects[id]!).find(o => o.type === "connector")!;
  const cp = connectorProps(copy);
  assert.ok("obj" in cp.from && ids.includes(cp.from.obj) && "obj" in cp.to && ids.includes(cp.to.obj), "relié aux copies");
  assert.deepEqual(pts(copy).map(([x, y]) => [x, y - 40]), pts(c1));
  assert.deepEqual(validateDocument(d), []);
  const n = deleteObjects(d, [a.id]);
  assert.equal(n, 3, "le bloc et ses deux fils");
  assert.deepEqual(validateDocument(d), []);
});

test("coller un fil sans sa cible : l'extrémité devient un point libre à sa position", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("shl", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("shl", page, 70, 40, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "y") }, { obj: a.id, port: port(a, "a") });
  const clip = copyObjects(d, [c.id]);
  const [nid] = pasteObjects(d, clip, page, 0, 10);
  relayoutConnectors(d);
  const n = d.objects[nid!]!, np = connectorProps(n);
  assert.ok("x" in np.from && "x" in np.to);
  assert.deepEqual(pts(n), pts(c).map(([x, y]) => [x, y + 10]));
  assert.deepEqual(validateDocument(d), []);
});

test("port supprimé : l'extrémité se détache en point libre, le document reste valide", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("shl", page, 70, 40, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "q") }, { obj: a.id, port: port(a, "a") });
  const last = pts(c).at(-1);
  a.props = { ...a.props, ports: blockProps(a).ports.filter(p => p.name !== "a") };
  relayoutConnectors(d);
  const to = connectorProps(c).to;
  assert.ok("x" in to);
  assert.deepEqual([to.x, to.y], last);
  assert.deepEqual(validateDocument(d), []);
});

test("coudes fixés : le fil passe par eux et reste orthogonal", () => {
  const p = orthogonalVia({ x: 0, y: 0, nx: 1, ny: 0 }, { x: 60, y: 30, nx: -1, ny: 0 }, [{ x: 20, y: -10 }, { x: 40, y: 10 }]);
  const q = p.map(v => [v.x, v.y] as [number, number]);
  assert.ok(orthogonalOnly(q), JSON.stringify(q));
  // Les points de passage sont sur le tracé (coudes, ou milieu d'un tronçon si le coude serait inutile).
  const on = (px: number, py: number) => q.some(([x, y], i) => i > 0 && px >= Math.min(x, q[i - 1]![0]) && px <= Math.max(x, q[i - 1]![0]) && py >= Math.min(y, q[i - 1]![1]) && py <= Math.max(y, q[i - 1]![1]));
  assert.ok(on(20, -10) && on(40, 10), JSON.stringify(q));
  assert.ok(q.length <= 6, "pas de décrochements inutiles");
});

test("ancre sur une forme tournée de 90° : point et direction tournés avec elle", () => {
  const { d, page, add } = setup();
  const s = add({ id: newId("o"), page, type: "shape", x: 50, y: 50, w: 40, h: 20, rot: 90, locked: false, hidden: false, group: null, props: { shape: "rect" }, style: {} });
  const e = resolveEnd(id => d.objects[id], { obj: s.id, anchor: { side: "right", t: 0.5 } })!;
  // Bord droit (90, 60) tourné de 90° autour du centre (70, 60) → (70, 80), normale vers le bas.
  assert.ok(Math.abs(e.x - 70) < 1e-9 && Math.abs(e.y - 80) < 1e-9, JSON.stringify(e));
  assert.ok(Math.abs(e.nx) < 1e-9 && Math.abs(e.ny - 1) < 1e-9);
});

test("courbe : quatre points, tangente au port de départ", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "q") }, { x: 100, y: 100 }, { route: "curved" });
  const p = pts(c);
  assert.equal(p.length, 4);
  assert.equal(p[1]![1], p[0]![1], "tangente horizontale au départ");
  assert.ok(p[1]![0] > p[0]![0]);
});

test("scène : fil en premier (zone de clic), pointe, notation de bus, étiquette sur fond blanc", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("shl", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("shl", page, 90, 60, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "y") }, { obj: a.id, port: port(a, "a") });
  c.props = { ...c.props, label: "data[7:0]" };
  const s = connectorScene(c, FONTS);
  assert.ok(s.paths[0]!.d.startsWith("M") && s.paths[0]!.fill === null, "le fil d'abord");
  assert.ok(s.paths.some(p => p.fill === "#1F2937"), "pointe pleine");
  assert.ok(s.paths.some(p => p.fill === "#FFFFFF"), "fond de l'étiquette");
  assert.deepEqual(s.fragments.map(f => f.text).sort(), ["8", "data[7:0]"]);
  const it = objectItem(c, FONTS)!;
  assert.equal(it.kind, "connector");
  assert.equal(it.linear, true);
  // Les points des ports compacts sont sur la grille : le fil aussi.
  for (const pl of portPlaces(r)) assert.equal((r.y + pl.y) % 5, 0);
});

test("validation des connexions", () => {
  const { d, page, add } = setup();
  const r = add(createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "q") }, { x: 80, y: 80 });
  const bad = (patch: Record<string, unknown>, re: RegExp) => {
    const save = c.props;
    c.props = { ...c.props, ...patch };
    const errs = validateDocument(d);
    c.props = save;
    assert.ok(errs.some(e => re.test(e)), JSON.stringify(errs));
  };
  bad({ from: { obj: "o_absent", port: "x" } }, /inexistant/);
  bad({ to: { x: "a", y: 0 } }, /point/);
  bad({ route: "zigzag" }, /route/);
  bad({ heads: { start: "none" } }, /heads/);
  bad({ labelT: 2 }, /labelT/);
  bad({ points: [[0]] }, /points/);
  bad({ to: { obj: r.id, anchor: { side: "middle", t: 0.5 } } }, /anchor/);
});

test("PDF : fils et étiquettes exportés, étiquette en texte réel", async () => {
  const { d, page, add } = setup();
  const r = add(createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const a = add(createBlock("add", page, 90, 60, FONTS, { doc: d }));
  const c = wire(d, page, { obj: r.id, port: port(r, "q") }, { obj: a.id, port: port(a, "a") });
  c.props = { ...c.props, label: "somme_partielle" };
  const bytes = await exportPdf(d, FONT_BYTES, { date: new Date(NOW) });
  assert.ok(bytes.length < 80_000);
  if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) return;
  const dir = mkdtempSync(join(tmpdir(), "spec-wires-"));
  try {
    const file = join(dir, "w.pdf");
    writeFileSync(file, bytes);
    const txt = execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
    for (const w of ["somme_partielle", "r1", "+"]) assert.ok(txt.includes(w), `« ${w} » extrait du PDF`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("routage : le fil contourne un bloc posé entre ses deux extrémités", () => {
  const { d, page, add } = setup();
  const i = add(createBlock("input", page, 30, 40, FONTS, { doc: d }));
  const r = add(createBlock("reg", page, 60, 35, FONTS, { doc: d })); // obstacle sur le chemin direct
  const a = add(createBlock("add", page, 95, 45, FONTS, { doc: d }));
  const c = wire(d, page, { obj: i.id, port: port(i, "y") }, { obj: a.id, port: port(a, "b") });
  const p = pts(c);
  assert.ok(orthogonalOnly(p));
  const inside = (x: number, y: number) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
  for (let k = 1; k < p.length; k++) {
    const [x0, y0] = p[k - 1]!, [x1, y1] = p[k]!;
    for (let t = 0; t <= 1; t += 0.05) assert.ok(!inside(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t), `traverse r1 : ${JSON.stringify(p)}`);
  }
});

test("routage : pas de coude arrière ni de tronçon minuscule entre deux ports très proches", () => {
  const R = { nx: 1, ny: 0 }, L = { nx: -1, ny: 0 };
  for (const gap of [3, 6, 8]) {
    const p = orthogonal({ x: 0, y: 0, ...R }, { x: gap, y: 10, ...L });
    assert.equal(p.length, 4, `écart ${gap}`);
    assert.ok(p[1]!.x > 0 && p[1]!.x < gap, `le coude est entre les ports (écart ${gap}) : ${JSON.stringify(p)}`);
  }
});

test("routage : un fil direct ne traverse pas un bloc posé entre ses deux ports", () => {
  const p = orthogonal({ x: 0, y: 0, nx: 1, ny: 0 }, { x: 60, y: 0, nx: -1, ny: 0 }, [{ x: 20, y: -10, w: 20, h: 20 }]);
  assert.ok(p.length > 2);
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!;
    assert.ok(Math.max(a.x, b.x) <= 20 || Math.min(a.x, b.x) >= 40 || Math.max(a.y, b.y) <= -10 || Math.min(a.y, b.y) >= 10, JSON.stringify(p));
  }
});

test("routage par points de passage : un bloc déplacé ne laisse pas de décrochement", () => {
  const p = orthogonalVia({ x: 0, y: 0, nx: 1, ny: 0 }, { x: 40, y: 25, nx: -1, ny: 0 }, [{ x: 20, y: 0 }, { x: 20, y: 20 }]);
  assert.equal(p.length, 4, JSON.stringify(p));
});

test("routage stable : les coudes restent en place tant que le tracé reste valable", () => {
  const a = { x: 0, y: 0, nx: 1, ny: 0 }, b = { x: 60, y: 30, nx: -1, ny: 0 };
  const first = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 60, y: 30 }];
  const moved = { ...b, x: 75, y: 40 };
  const next = orthogonal(a, moved, [], first);
  assert.deepEqual(next, [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 40 }, { x: 75, y: 40 }], "le coude reste à 30");
  assert.deepEqual(orthogonal(a, moved, [], next), next, "recalculer ne change rien");
  // Les deux bouts déplacés ensemble : tout le tracé suit.
  assert.deepEqual(orthogonal({ ...a, x: 10, y: 5 }, { ...moved, x: 85, y: 45 }, [], next).map(p => p.x), [10, 40, 40, 85]);
  // Un bloc posé sur le coude : le fil le contourne ; une arrivée passée derrière le coude : tracé neuf.
  const wall = { x: 25, y: 10, w: 10, h: 20 };
  assert.notDeepEqual(orthogonal(a, moved, [wall], next), next);
  assert.notEqual(orthogonal(a, { ...moved, x: 20 }, [], next)[1]!.x, 30);
});
