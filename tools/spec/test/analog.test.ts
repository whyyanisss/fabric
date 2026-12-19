import { test } from "node:test";
import assert from "node:assert/strict";
import { ANALOG_SYMBOLS, analogPlaces, flipAnalog, setSymbol, symbolVariants, turnAnalog, type AnalogKind } from "../src/core/blocks/analog.ts";
import { BLOCK_PRESETS } from "../src/core/blocks/catalog.ts";
import type { SpecObject } from "../src/core/model/types.ts";

const component = (kind: AnalogKind) => {
  // Borne carrée, tension de sortie, VEE : variantes d'une entrée du catalogue (symbole choisi dans le panneau).
  const base = BLOCK_PRESETS.find(p => p.id === kind) ?? BLOCK_PRESETS.find(p => p.id === symbolVariants(kind)!.find(v => BLOCK_PRESETS.some(q => q.id === v.id))!.id)!;
  const pr = base, s = ANALOG_SYMBOLS[base.id as AnalogKind];
  const o = { type: "block", w: s.w, h: s.h, style: {}, props: { ...structuredClone(pr.props), ports: pr.props.ports.map((p, i) => ({ id: `p${i}`, ...p })) } } as unknown as SpecObject;
  if (base.id !== kind) setSymbol(o, kind);
  return o;
};
const places = (o: SpecObject) => analogPlaces(o).map(p => [p.port.name, p.x, p.y]);

test("chaque symbole a son entrée au catalogue, et ses bornes sur le bord et sur la grille à toute orientation", () => {
  for (const kind of Object.keys(ANALOG_SYMBOLS) as AnalogKind[]) {
    const o = component(kind);
    for (let i = 0; i < 4; i++) {
      for (const p of analogPlaces(o)) {
        assert.ok(p.x % 5 === 0 && p.y % 5 === 0, `${kind} : borne hors grille`);
        assert.ok(p.nx ? p.x === (p.nx < 0 ? 0 : o.w) : p.y === (p.ny < 0 ? 0 : o.h), `${kind} : borne hors du bord`);
        assert.equal(p.port.side, p.nx < 0 ? "left" : p.nx > 0 ? "right" : p.ny < 0 ? "top" : "bottom");
      }
      turnAnalog(o);
    }
  }
});

test("quart de tour : la boîte pivote, quatre quarts reviennent au départ", () => {
  const o = component("resistor"), before = places(o);
  turnAnalog(o);
  assert.deepEqual([o.w, o.h, places(o)], [10, 10, [["1", 5, 0], ["2", 5, 10]]]);
  for (let i = 0; i < 3; i++) turnAnalog(o);
  assert.deepEqual([o.w, o.h, places(o)], [10, 10, before]);
});

test("inverser : les entrées d'un amplificateur s'échangent, les autres symboles passent en miroir", () => {
  const amp = component("opamp");
  flipAnalog(amp);
  assert.deepEqual(places(amp).slice(0, 2), [["-", 0, 15], ["+", 0, 5]]);
  assert.deepEqual(places(amp)[3], ["VCC", 10, 0]);
  const q = component("npn"), before = places(q);
  flipAnalog(q);
  assert.deepEqual(places(q)[0], ["B", 10, 5]);
  assert.equal((q.props as unknown as { ports: { side: string }[] }).ports[0]!.side, "right");
  flipAnalog(q);
  assert.deepEqual(places(q), before);
});

test("alimentations masquées : ni VCC ni VSS à câbler", () => {
  const amp = component("opamp");
  amp.props.hideSupply = true;
  assert.deepEqual(places(amp).map(p => p[0]), ["-", "+", "s"]);
});
