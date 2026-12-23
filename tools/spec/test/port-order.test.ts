import assert from "node:assert/strict";
import { test } from "node:test";
import type { Port, Side } from "../src/core/blocks/blocks.ts";
import { dragSide, movePort, orderedPorts } from "../src/core/blocks/portOrder.ts";

const P = (id: string, side: Side = "left", t?: number): Port => ({ id, name: id, dir: "in", width: 1, side, ...(t === undefined ? {} : { t }) });
const show = (ports: Port[] | null) => ports && orderedPorts(ports).map(p => `${p.id}:${p.side}`).join(" ");

test("ports : la liste suit le dessin, côté par côté", () => {
  assert.equal(show([P("q", "right"), P("a"), P("b", "left", 0.1)]), "b:left a:left q:right");
});

test("ports : déplacer sur son côté ne touche pas aux autres côtés ni au tableau d'origine", () => {
  const ports = [P("a"), P("q", "right"), P("b"), P("c")], before = JSON.stringify(ports);
  const next = movePort(ports, "c", 0)!;
  assert.deepEqual(next.map(p => p.id), ["c", "q", "a", "b"]);
  assert.ok(next.every(p => p.t === undefined), "reste réparti automatiquement");
  assert.equal(JSON.stringify(ports), before);
  assert.equal(movePort(ports, "a", 0), null);
});

test("ports : places choisies à la main, échangées sans bouger", () => {
  const next = movePort([P("a", "left", 0.2), P("b", "left", 0.3), P("c", "left", 0.9)], "c", 0)!;
  assert.deepEqual(orderedPorts(next).map(p => [p.id, p.t]), [["c", 0.2], ["a", 0.3], ["b", 0.9]]);
});

test("ports : un déplacement dans la liste ne change jamais de côté", () => {
  const ports = [P("a"), P("b"), P("q", "right"), P("r", "right")];
  assert.equal(show(movePort(ports, "a", 9)), "b:left a:left q:right r:right");
  assert.equal(show(movePort(ports, "r", -3)), "a:left b:left r:right q:right");
  assert.equal(movePort([P("a"), P("q", "right")], "q", 0), null);
});

test("ports : glissé sur le dessin, il ne quitte son côté que si on l'emmène franchement", () => {
  const gate = { w: 10, h: 10 };
  assert.equal(dragSide(gate, "left", 3, 0.5), "left", "près du coin haut");
  assert.equal(dragSide(gate, "left", -2, -4), "left", "au-delà du coin");
  assert.equal(dragSide(gate, "left", 9, 5), "right");
  assert.equal(dragSide({ w: 40, h: 40 }, "left", 20, 1), "top");
});
