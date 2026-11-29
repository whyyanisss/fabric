import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { constEval, literal, negate, parseVerilog } from "../src/core/verilog/parse.ts";
import { diffPorts, diffSummary, fsmObjects, isInSync, moduleBlock, moduleIoTable, moduleParamTable, syncedProps } from "../src/core/verilog/import.ts";
import { blockProps, portPlaces } from "../src/core/blocks/blocks.ts";
import { tableProps } from "../src/core/tables/tables.ts";
import { connectorProps, relayoutConnectors, createConnector } from "../src/core/connectors/connectors.ts";
import { createDocument, newId, validateDocument } from "../src/core/model/index.ts";
import { FONTS } from "./fonts.ts";

const SRC = readFileSync("test/verilog/uart_tx.v", "utf8");
const [uart, old] = parseVerilog(SRC);

test("littéraux et expressions constantes", () => {
  assert.equal(literal("8'hFF"), 255);
  assert.equal(literal("'b1010"), 10);
  assert.equal(literal("50_000_000"), 50_000_000);
  const env = new Map([["W", 8], ["N", 100]]);
  assert.equal(constEval("W-1", env), 7);
  assert.equal(constEval("$clog2(N)-1", env), 6);
  assert.equal(constEval("(W > 4) ? W*2 : 1", env), 16);
  assert.equal(constEval("2**W - 1", env), 255);
  assert.equal(constEval("X + 1", env), undefined, "paramètre inconnu");
});

test("module ANSI : paramètres, ports, largeurs calculées, descriptions, horloge", () => {
  assert.equal(uart!.name, "uart_tx");
  assert.deepEqual(uart!.params.filter(p => !p.local).map(p => [p.name, p.num]), [["CLK_HZ", 50_000_000], ["BAUD", 115200], ["W", 8]]);
  assert.equal(uart!.params.find(p => p.name === "DIV")!.num, 434);
  const by = Object.fromEntries(uart!.ports.map(p => [p.name, p]));
  assert.deepEqual(uart!.ports.map(p => p.name), ["clk", "rst_n", "data", "start", "tx", "busy", "phase"]);
  assert.equal(by.clk!.clock, true);
  assert.equal(by.data!.width, 8);
  assert.equal(by.data!.range, "[W-1:0]");
  assert.equal(by.phase!.width, 9, "$clog2(434) = 9");
  assert.equal(by.tx!.dir, "out");
  assert.equal(by.rst_n!.desc, "reset asynchrone actif bas");
  assert.equal(by.busy!.desc, undefined);
});

test("module ancien style : directions dans le corps, déclarations groupées", () => {
  assert.equal(old!.name, "old_style");
  assert.deepEqual(old!.ports.map(p => `${p.name}:${p.dir}:${p.width}`), ["a:in:4", "b:in:4", "y:out:5"]);
  assert.equal(old!.ports[1]!.desc, "opérandes");
});

test("machine à états : états du case, conditions, else et ?:, reset ; le case en commentaire est ignoré", () => {
  assert.equal(uart!.fsms.length, 1);
  const f = uart!.fsms[0]!;
  assert.equal(f.stateVar, "state");
  assert.equal(f.nextVar, "next");
  assert.deepEqual(f.states, ["IDLE", "START", "DATA", "STOP"]);
  assert.equal(f.reset, "IDLE");
  const t = f.transitions.map(x => `${x.from}→${x.to}:${x.cond}`);
  assert.ok(t.includes("IDLE→START:start"));
  assert.ok(t.includes("DATA→STOP:tick && bit_cnt == 3'd7"), t.join(" | "));
  assert.ok(t.includes("STOP→IDLE:tick"));
  assert.ok(t.includes("STOP→STOP:!tick"));
  assert.ok(!t.some(x => x.startsWith("IDLE→IDLE")), "maintien implicite non dessiné");
});

test("une seule instruction always : state <= X dans case(state) ; if / else if / else", () => {
  const [m] = parseVerilog(`module m(input clk, input rst, input a, input b);
    typedef enum logic [1:0] {S0, S1, S2} st_t;
    st_t st;
    always_ff @(posedge clk) begin
      if (rst) st <= S0;
      else unique case (st)
        S0: if (a) st <= S1; else if (b) st <= S2;
        S1, S2: begin st <= S0; end
      endcase
    end
  endmodule`);
  const f = m!.fsms[0]!;
  assert.deepEqual(f.states, ["S0", "S1", "S2"]);
  assert.equal(f.nextVar, "st");
  assert.equal(f.reset, "S0");
  const t = f.transitions.map(x => `${x.from}→${x.to}:${x.cond}`);
  assert.deepEqual(t.sort(), ["S0→S1:a", "S0→S2:!a && b", "S1→S0:", "S2→S0:"].sort());
});

test("négation lisible", () => {
  assert.equal(negate("start"), "!start");
  assert.equal(negate("!rst_n"), "rst_n");
  assert.equal(negate("cnt == 7"), "cnt != 7");
  assert.equal(negate("a && b"), "!(a && b)");
});

test("import : bloc (entrées à gauche, horloge, largeurs), tableau des E/S, paramètres, FSM ; document valide", () => {
  const d = createDocument("Import");
  const page = d.pages[0]!.id;
  const b = moduleBlock(uart!, page, 20, 20, FONTS, { file: "rtl/uart_tx.v", module: "uart_tx" });
  const p = blockProps(b);
  assert.equal(p.title, "uart_tx");
  assert.equal(p.ports.filter(x => x.side === "left").length, 4);
  assert.equal(p.ports.find(x => x.name === "clk")!.clock, true);
  assert.equal(p.ports.find(x => x.name === "data")!.width, 8);
  const io = moduleIoTable(uart!, page, 15, 80, FONTS);
  assert.equal(tableProps(io).cells.length, 8, "en-tête + 7 ports");
  const pt = moduleParamTable(uart!, page, 15, 150, FONTS)!;
  assert.equal(tableProps(pt).cells.length, 4, "CLK_HZ, BAUD, W (pas les localparam ni les états)");
  const fsm = fsmObjects(d, uart!.fsms[0]!, page, 100, 220, FONTS);
  const states = fsm.filter(o => o.type === "state"), trans = fsm.filter(o => o.type === "connector");
  assert.equal(states.length, 4);
  assert.equal(trans.length, uart!.fsms[0]!.transitions.length);
  assert.equal((states[0]!.props as { initial?: boolean; name: string }).name, "IDLE");
  for (const o of [b, io, pt, ...fsm]) { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); }
  assert.deepEqual(validateDocument(d), []);
});

test("resynchronisation : port ajouté, retiré, élargi ; les fils des ports gardés restent attachés", () => {
  const d = createDocument("Sync");
  const page = d.pages[0]!.id;
  const b = moduleBlock(uart!, page, 60, 20, FONTS, { file: "uart_tx.v", module: "uart_tx" });
  const src = moduleBlock(old!, page, 0, 20, FONTS);
  d.objects[b.id] = b; d.objects[src.id] = src; d.pages[0]!.order.push(b.id, src.id);
  const dataId = blockProps(b).ports.find(x => x.name === "data")!.id, busyId = blockProps(b).ports.find(x => x.name === "busy")!.id;
  const w1 = createConnector(d, newId("o"), page, { obj: src.id, port: blockProps(src).ports.find(x => x.name === "y")!.id }, { obj: b.id, port: dataId });
  const w2 = createConnector(d, newId("o"), page, { obj: b.id, port: busyId }, { x: 150, y: 30 });
  d.objects[w1.id] = w1; d.objects[w2.id] = w2; d.pages[0]!.order.push(w1.id, w2.id);
  assert.ok(isInSync(diffPorts(b, uart!)));
  const [v2] = parseVerilog(SRC.replace("input  wire [W-1:0] data", "input  wire [15:0] data").replace("  output wire         busy,\n", "").replace("input  wire         start,", "input  wire         start,\n  input  wire         parity_en,"));
  const diff = diffPorts(b, v2!);
  assert.deepEqual(diff.added.map(p => p.name), ["parity_en"]);
  assert.deepEqual(diff.removed.map(p => p.name), ["busy"]);
  assert.deepEqual(diff.changed.map(c => c.what), ["8 → 16 bits"]);
  assert.equal(diffSummary(diff), "+1 −1 ~1");
  b.props = syncedProps(b, v2!);
  relayoutConnectors(d);
  assert.equal(blockProps(b).ports.find(x => x.name === "data")!.id, dataId, "même identifiant");
  assert.ok("port" in connectorProps(d.objects[w1.id]!).to, "fil toujours attaché à data");
  assert.ok(!("obj" in connectorProps(d.objects[w2.id]!).from), "fil de busy libéré");
  assert.ok(isInSync(diffPorts(b, v2!)));
  assert.ok(portPlaces(b).length === 7);
  assert.deepEqual(validateDocument(d), []);
});
