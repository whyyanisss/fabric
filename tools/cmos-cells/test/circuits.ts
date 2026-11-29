// Schémas d'essai décrits en texte, partagés par les tests.
import { emptySchematic, terminals, type DeviceKind, type Schematic } from "../src/core/schematic.ts";

/** Un transistor : [type, grille, borne haute, borne basse] ; les nœuds sont reliés par leurs noms. */
export function netSchematic(list: [DeviceKind, string, string, string][], inputs: string[], outputs: string[]): Schematic {
  const s = emptySchematic();
  let n = 0;
  const pin = (name: string, x: number, y: number) => {
    const kind = name === "VDD" ? "vdd" : name === "GND" ? "gnd" : "label";
    s.pins.push({ id: `p${++n}`, kind, name, x, y });
  };
  inputs.forEach((name, i) => s.pins.push({ id: `p${++n}`, kind: "input", name, x: -20, y: i * 4 }));
  outputs.forEach((name, i) => s.pins.push({ id: `p${++n}`, kind: "output", name, x: -30, y: i * 4 }));
  list.forEach(([kind, g, top, bottom], i) => {
    const d = { id: `d${i + 1}`, kind, name: `M${kind[0]!.toUpperCase()}${i + 1}`, x: i * 10, y: 20, rot: 0 as const, flip: false, w: kind === "pmos" ? 8 : 4, l: 2 };
    s.devices.push(d);
    const t = terminals(d);
    pin(g, t.g.x, t.g.y);
    pin(top, d.x + 1, d.y - 2);
    pin(bottom, d.x + 1, d.y + 2);
  });
  return s;
}

/** Y = /(A·B + C) */
export const AOI21 = netSchematic([
  ["pmos", "A", "VDD", "x"], ["pmos", "B", "VDD", "x"], ["pmos", "C", "x", "Y"],
  ["nmos", "A", "Y", "y"], ["nmos", "B", "y", "GND"], ["nmos", "C", "Y", "GND"]
], ["A", "B", "C"], ["Y"]);

/** Y = /((A+B)·(C+D)) */
export const OAI22 = netSchematic([
  ["pmos", "A", "VDD", "x"], ["pmos", "B", "x", "Y"], ["pmos", "C", "VDD", "z"], ["pmos", "D", "z", "Y"],
  ["nmos", "A", "Y", "n"], ["nmos", "B", "Y", "n"], ["nmos", "C", "n", "GND"], ["nmos", "D", "n", "GND"]
], ["A", "B", "C", "D"], ["Y"]);

/** XOR à 12 transistors (deux inverseurs d'entrée et une porte complexe). */
export const XOR = netSchematic([
  ["pmos", "A", "VDD", "An"], ["nmos", "A", "An", "GND"], ["pmos", "B", "VDD", "Bn"], ["nmos", "B", "Bn", "GND"],
  ["pmos", "A", "VDD", "p1"], ["pmos", "Bn", "p1", "Y"], ["pmos", "An", "VDD", "p2"], ["pmos", "B", "p2", "Y"],
  ["nmos", "A", "Y", "n1"], ["nmos", "B", "n1", "GND"], ["nmos", "An", "Y", "n2"], ["nmos", "Bn", "n2", "GND"]
], ["A", "B"], ["Y"]);

/** Multiplexeur 2 → 1 à portes de transmission. */
export const MUX2 = netSchematic([
  ["pmos", "S", "VDD", "Sn"], ["nmos", "S", "Sn", "GND"],
  ["nmos", "Sn", "A", "Y"], ["pmos", "S", "A", "Y"], ["nmos", "S", "B", "Y"], ["pmos", "Sn", "B", "Y"]
], ["A", "B", "S"], ["Y"]);

/** Bascule RS : deux NOR croisées. */
export const LATCH = netSchematic([
  ["pmos", "R", "VDD", "a"], ["pmos", "Qn", "a", "Q"], ["nmos", "R", "Q", "GND"], ["nmos", "Qn", "Q", "GND"],
  ["pmos", "S", "VDD", "b"], ["pmos", "Q", "b", "Qn"], ["nmos", "S", "Qn", "GND"], ["nmos", "Q", "Qn", "GND"]
], ["R", "S"], ["Q", "Qn"]);

/** Additionneur complet « miroir » : 28 transistors. */
export const ADDER = netSchematic([
  // Retenue complémentée.
  ["pmos", "A", "VDD", "x"], ["pmos", "B", "VDD", "x"], ["pmos", "C", "x", "Kn"],
  ["pmos", "B", "VDD", "y"], ["pmos", "A", "y", "Kn"],
  ["nmos", "C", "Kn", "u"], ["nmos", "A", "u", "GND"], ["nmos", "B", "u", "GND"],
  ["nmos", "A", "Kn", "v"], ["nmos", "B", "v", "GND"],
  // Somme complémentée.
  ["pmos", "A", "VDD", "s"], ["pmos", "B", "VDD", "s"], ["pmos", "C", "VDD", "s"], ["pmos", "Kn", "s", "Sn"],
  ["pmos", "A", "VDD", "q"], ["pmos", "B", "q", "r"], ["pmos", "C", "r", "Sn"],
  ["nmos", "Kn", "Sn", "t"], ["nmos", "A", "t", "GND"], ["nmos", "B", "t", "GND"], ["nmos", "C", "t", "GND"],
  ["nmos", "A", "Sn", "w"], ["nmos", "B", "w", "z"], ["nmos", "C", "z", "GND"],
  // Inverseurs de sortie.
  ["pmos", "Kn", "VDD", "K"], ["nmos", "Kn", "K", "GND"], ["pmos", "Sn", "VDD", "S"], ["nmos", "Sn", "S", "GND"]
], ["A", "B", "C"], ["S", "K"]);
