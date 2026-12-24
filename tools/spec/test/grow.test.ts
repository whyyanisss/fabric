import assert from "node:assert/strict";
import test from "node:test";
import { blockProps, portPlaces } from "../src/core/blocks/blocks.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { connectorProps } from "../src/core/connectors/connectors.ts";
import { grow, link, neighbour } from "../src/core/connectors/grow.ts";
import { createState } from "../src/core/fsm/fsm.ts";
import { parsePhrase } from "../src/core/library/phrase.ts";
import { createDocument, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { FONTS } from "./fonts.ts";

const make = () => { const d = createDocument("t"); return { d, page: d.pages[0]!.id }; };
const put = (d: SpecDocument, o: SpecObject) => { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
const wires = (d: SpecDocument) => Object.values(d.objects).filter(o => o.type === "connector").map(o => connectorProps(o));
const valid = (d: SpecDocument) => assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);

test("→ pose la suite en face du port, fil droit", () => {
  const { d, page } = make(), a = put(d, createBlock("add", page, 20, 40, FONTS, { doc: d })), b = createBlock("reg", page, 0, 0, FONTS, { doc: d });
  assert.ok(grow(d, a, "right", b));
  const w = wires(d)[0]!;
  assert.ok("port" in w.from && w.from.obj === a.id && "port" in w.to && w.to.obj === b.id);
  assert.equal(new Set(w.points.map(p => p[1])).size, 1);
  assert.ok(b.x > a.x + a.w);
  valid(d);
});

test("→ deux fois : la même sortie nourrit deux blocs, sans chevauchement", () => {
  const { d, page } = make(), a = put(d, createBlock("reg", page, 20, 40, FONTS, { doc: d }));
  const b = createBlock("add", page, 0, 0, FONTS, { doc: d }), c = createBlock("add", page, 0, 0, FONTS, { doc: d });
  assert.ok(grow(d, a, "right", b)); assert.ok(grow(d, a, "right", c));
  assert.ok(c.y >= b.y + b.h);
  assert.equal(wires(d).length, 2);
  assert.deepEqual(wires(d)[0]!.from, wires(d)[1]!.from);
});

test("← nourrit une entrée libre ; ↓ fait une branche depuis la même source", () => {
  const { d, page } = make(), a = put(d, createBlock("add", page, 80, 40, FONTS, { doc: d }));
  const p = createBlock("reg", page, 0, 0, FONTS, { doc: d }), q = createBlock("reg", page, 0, 0, FONTS, { doc: d }), r = createBlock("reg", page, 0, 0, FONTS, { doc: d });
  assert.ok(grow(d, a, "left", p)); assert.ok(grow(d, a, "left", q));
  const into = wires(d).map(w => "port" in w.to && w.to.port);
  assert.equal(new Set(into).size, 2);
  assert.ok(grow(d, a, "down", r));
  const w = wires(d).at(-1)!;
  assert.ok("obj" in w.from && w.from.obj === p.id && "obj" in w.to && w.to.obj === r.id);
  valid(d);
});

test("états : quatre directions, retour vers un état existant, voisin", () => {
  const { d, page } = make(), a = put(d, createState(d, page, 60, 100, FONTS));
  for (const dir of ["right", "down", "up", "left"] as const) assert.ok(grow(d, a, dir, createState(d, page, 0, 0, FONTS)), dir);
  const right = neighbour(d, a, "right")!;
  assert.ok(right.x > a.x);
  link(d, right, a, "fin");
  assert.equal(wires(d).at(-1)!.label, "fin");
  assert.equal(neighbour(d, right, "left")!.id, a.id);
  valid(d);
});

test("transition : contourne l'état posé au milieu ; un bus va sur les données", () => {
  const { d, page } = make(), a = put(d, createState(d, page, 30, 60, FONTS)), b = createState(d, page, 0, 0, FONTS), c = createState(d, page, 0, 0, FONTS);
  grow(d, a, "right", b); grow(d, b, "right", c);
  assert.ok(connectorProps(link(d, c, a)).bend! > 5);
  const m = run("reg 32 > rom"), w = wires(m.d)[0]!, rom = m.d.objects["obj" in w.to ? w.to.obj : ""]!;
  assert.equal(blockProps(rom).ports.find(p => "port" in w.to && p.id === w.to.port)!.name, "addr");
});

test("bord de la page : rien ne change", () => {
  const { d, page } = make(), a = put(d, createBlock("reg", page, 195, 40, FONTS, { doc: d })), n = d.pages[0]!.order.length;
  assert.equal(grow(d, a, "right", createBlock("reg", page, 0, 0, FONTS, { doc: d })), false);
  assert.equal(d.pages[0]!.order.length, n);
  assert.equal(blockProps(a).ports.length, 2);
});

const run = (text: string) => { const { d, page } = make(), ph = parsePhrase(text); assert.ok(ph, text); const ids = ph.put(d, page, 25, 40, FONTS); valid(d); return { d, ids, ph, one: d.objects[ids[0]!]! }; };

test("phrases : blocs", () => {
  const mux = blockProps(run("mux 4 32").one);
  assert.deepEqual(mux.ports.map(p => `${p.name}:${p.width}`), ["d0:32", "d1:32", "d2:32", "d3:32", "y:32", "sel:2"]);
  assert.equal(portPlaces(run("mux 8").one).length, 10);
  const pc = blockProps(run("reg 32 pc").one);
  assert.equal(pc.title, "pc"); assert.equal(pc.ports[0]!.width, 32);
  assert.equal(blockProps(run("xor 3").one).gate, "xor");
  assert.equal(parsePhrase("mux"), null);
  assert.equal(parsePhrase("texte de cours"), null);
});

test("phrases : tableau, registre, chronogramme", () => {
  const t = run("tableau 4x3 Nom, Rôle, Bits").one.props as { cells: unknown[][] };
  assert.equal(t.cells.length, 4); assert.equal(t.cells[0]!.length, 3); assert.ok(JSON.stringify(t.cells[0]).includes("Rôle"));
  const f = (run("registre 32 opcode:6 rs:5 rt:5").one.props as { fields: { name: string; msb: number; lsb: number }[] }).fields;
  assert.deepEqual(f.map(x => `${x.name}[${x.msb}:${x.lsb}]`), ["opcode[31:26]", "rs[25:21]", "rt[20:16]", "[15:0]"]);
  assert.equal(parsePhrase("registre 8 a:6 b:5"), null);
  const c = (run("chrono 12 clk rst_n req data").one.props as { signals: { name: string; wave: string }[] }).signals;
  assert.deepEqual(c.map(x => x.wave.length), [12, 12, 12, 12]);
  assert.ok(c[0]!.wave.startsWith("p"));
});

test("phrases : suites reliées", () => {
  const { d, ids } = run("pc > imem > reg 32 > alu");
  assert.equal(wires(d).length, 3); assert.equal(ids.length, 7);
  const m = run("fsm IDLE RUN DONE");
  assert.deepEqual(m.ids.map(i => m.d.objects[i]!).filter(o => o.type === "state").map(o => o.props.name), ["IDLE", "RUN", "DONE"]);
  assert.equal(wires(m.d).length, 2);
});
