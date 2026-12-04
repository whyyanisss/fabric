import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { createState, stateProps } from "../src/core/fsm/fsm.ts";
import { bestSide, relayoutStateOutputs } from "../src/core/fsm/outputs.ts";
import { checkMachine, machineOf, machineVerilog, outputTable, parseOutput, transitionTable, vIdent } from "../src/core/fsm/machine.ts";
import { createTransition, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { parseVerilog } from "../src/core/verilog/parse.ts";
import { FONTS } from "./fonts.ts";

function setup() {
  const d: SpecDocument = createDocument("FSM", "2026-11-28T10:00:00.000Z");
  const page = d.pages[0]!.id;
  const put = (o: SpecObject) => { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
  const state = (cx: number, cy: number, props: Record<string, unknown> = {}) => { const s = put(createState(d, page, cx, cy, FONTS)); s.props = { ...s.props, ...props }; return s; };
  const trans = (a: SpecObject, b: SpecObject, label?: string) => put(createTransition(d, newId("o"), page, a.id, b.id, label));
  return { d, page, state, trans };
}
const angDist = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

test("sorties automatiques : diagonale par défaut, côté libre sinon", () => {
  assert.equal(bestSide([]), 45);
  assert.equal(bestSide([0]), 180); // une flèche à droite : les sorties passent à gauche
  assert.ok([90, -90].includes(bestSide([0, 180]))); // au milieu d'une chaîne horizontale : dessus ou dessous
});

test("sorties automatiques : enregistrées dans l'état, loin des transitions, effacées si le côté est choisi", () => {
  const { d, state, trans } = setup();
  const s0 = state(40, 60), s1 = state(80, 60, { outputs: "busy\nload" }), s2 = state(120, 60);
  trans(s0, s1, "go"); trans(s1, s2, "done"); trans(s2, s0, "");
  relayoutConnectors(d);
  const a = stateProps(d.objects[s1.id]!).outAuto;
  assert.equal(typeof a, "number");
  assert.ok(angDist(a!, 0) >= 45 && angDist(a!, 180) >= 45, `côté ${a} trop près des flèches horizontales`);
  assert.equal(stateProps(d.objects[s0.id]!).outAuto, undefined); // pas de sorties : rien de calculé
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);
  // Un côté choisi à la main l'emporte et retire la valeur calculée.
  d.objects[s1.id]!.props = { ...d.objects[s1.id]!.props, outAt: 90 };
  assert.equal(relayoutStateOutputs(d), 1);
  assert.equal(stateProps(d.objects[s1.id]!).outAuto, undefined);
});

test("machine : ordre logique (initial puis largeur d'abord) et composante connexe", () => {
  const { d, state, trans } = setup();
  const a = state(100, 40), b = state(40, 40), c = state(70, 80);
  const other = state(160, 160); // sans transition : hors de la machine de a
  trans(a, c, "x"); trans(c, b, "y"); trans(b, a);
  const m = machineOf(d, [c.id]);
  assert.deepEqual(m.states.map(s => s.id), [a.id, c.id, b.id]);
  assert.equal(m.transitions.length, 3);
  assert.ok(!m.states.includes(other));
});

test("machine : vérification", () => {
  const { d, state, trans } = setup();
  const a = state(40, 40), b = state(80, 40), c = state(120, 40), lost = state(80, 90);
  b.props = { ...b.props, name: "S0" }; // nom en double avec a
  trans(a, b, "go"); trans(b, a); trans(b, c); trans(lost, a, "z"); // b : deux transitions sans condition
  const msgs = checkMachine(machineOf(d, [a.id])).map(i => i.msg).join(" | ");
  assert.match(msgs, /Nom en double : S0/);
  assert.match(msgs, /2 transitions sans condition/);
  assert.match(msgs, /Inaccessible : S3/);
  assert.match(msgs, /Sans issue : S2/);
  d.objects[a.id]!.props = { ...d.objects[a.id]!.props, initial: undefined };
  assert.match(checkMachine(machineOf(d, [a.id])).map(i => i.msg).join(), /Aucun état initial/);
});

test("machine : tableau des transitions (état fusionné, « sinon ») et tableau des sorties", () => {
  const { d, state, trans } = setup();
  const idle = state(40, 40, { name: "IDLE" }), run = state(90, 40, { name: "RUN", outputs: "busy\nsel = 2" });
  trans(idle, run, "start"); trans(run, idle, "stop / ack"); trans(run, run);
  const m = machineOf(d, [idle.id]);
  const t = transitionTable(m);
  const text = (r: number, c: number) => JSON.stringify(t.cells[r]![c]!.text).match(/"text":"([^"]*)"/)?.[1] ?? "";
  assert.equal(t.cells.length, 4);
  assert.deepEqual([text(1, 0), text(1, 1), text(1, 2)], ["IDLE", "start", "RUN"]);
  assert.deepEqual([text(2, 1), text(2, 3), text(3, 1)], ["stop", "ack", "sinon"]);
  assert.deepEqual(t.merges, [{ r: 2, c: 0, rs: 2, cs: 1 }]);
  const o = outputTable(m)!;
  const ot = (r: number, c: number) => JSON.stringify(o.cells[r]![c]!.text).match(/"text":"([^"]*)"/)?.[1] ?? "";
  assert.deepEqual([ot(0, 1), ot(0, 2)], ["busy", "sel"]);
  assert.deepEqual([ot(1, 1), ot(1, 2), ot(2, 1), ot(2, 2)], ["0", "0", "1", "2"]);
  assert.equal(outputTable(machineOf(d, [idle.id])) !== null, true);
  assert.deepEqual(parseOutput("cnt <= 3;"), { signal: "cnt", value: "3" });
});

test("machine : le Verilog généré se relit (états, reset, transitions)", () => {
  const { d, state, trans } = setup();
  const idle = state(40, 40, { name: "IDLE" }), run = state(90, 40, { name: "RUN", outputs: "busy\nsel = 2" }), done = state(65, 80, { name: "done 1" });
  trans(idle, run, "start & ready"); trans(run, done, "cnt == 3 / ack"); trans(done, idle);
  const src = machineVerilog(machineOf(d, [idle.id]), "fsm_ctrl");
  const [mod] = parseVerilog(src);
  assert.ok(mod, src);
  assert.equal(mod!.name, "fsm_ctrl");
  const ports = Object.fromEntries(mod!.ports.map(p => [p.name, `${p.dir}${p.width}`]));
  assert.deepEqual(ports, { clk: "in1", rst_n: "in1", start: "in1", ready: "in1", cnt: "in2", busy: "out1", sel: "out2", ack: "out1" });
  const f = mod!.fsms[0]!;
  assert.deepEqual(f.states, ["IDLE", "RUN", "done_1"]);
  assert.equal(f.reset, "IDLE");
  assert.deepEqual(f.transitions.map(t => `${t.from}>${t.to}`).sort(), ["IDLE>RUN", "RUN>done_1", "done_1>IDLE"]);
  assert.equal(vIdent("1st"), "S_1st");
  assert.equal(vIdent("case"), "case_st");
});

test("transition à condition : barre en travers de la flèche, condition à côté ; action seule : pas de barre", async () => {
  const { connectorScene } = await import("../src/core/connectors/connectors.ts");
  const { d, state, trans } = setup();
  const a = state(40, 40), b = state(90, 40);
  const withCond = trans(a, b, "go / ack"), actionOnly = trans(b, a, " / ack");
  relayoutConnectors(d);
  const sc = connectorScene(d.objects[withCond.id]!, FONTS), so = connectorScene(d.objects[actionOnly.id]!, FONTS);
  const ticks = (x: ReturnType<typeof connectorScene>) => x.paths.filter(p => /^M[-\d.]+ [-\d.]+L[-\d.]+ [-\d.]+$/.test(p.d) && p.fill === null).length;
  assert.equal(ticks(sc), 1);
  assert.equal(sc.fragments[0]!.text, "go / ack");
  assert.equal(ticks(so), 0);
});
