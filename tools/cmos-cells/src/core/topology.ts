import { cellName, inputCount } from "./params.ts";
import type { CellParams, Row, Topology, Transistor } from "./types.ts";

/**
 * F1 (topologie) et F3 (dimensionnement). Chaque type de cellule est décrit par ses deux rangées de diffusion :
 * nœuds traversés de gauche à droite et grilles entre eux. Les colonnes de grilles sont les mêmes dans les deux
 * rangées (une grille en polysilicium commune par entrée), ce qui fixe le placement (layout.ts).
 *
 *   INV      P : VDD |A| Y              N : GND |A| Y
 *   NAND N   P : VDD |A| Y |B| VDD …    N : GND |A| n1 |B| … Y        (PMOS //, NMOS en série)
 *   NOR N    P : VDD |A| p1 |B| … Y     N : GND |A| Y |B| GND …       (PMOS en série, NMOS //)
 *   TGATE    P : A |CMD_bar| Y          N : A |CMD| Y                 (NMOS // PMOS entre A et Y)
 */

export const INPUT_NAMES = ["A", "B", "C", "D"];

/** Nœuds d'une rangée en parallèle : rail, sortie, rail, sortie… (N + 1 nœuds). */
const parallel = (rail: string, out: string, n: number) => Array.from({ length: n + 1 }, (_, i) => (i % 2 ? out : rail));
/** Nœuds d'une pile en série : rail, internes…, sortie. */
const series = (rail: string, prefix: string, out: string, n: number) =>
  [rail, ...Array.from({ length: n - 1 }, (_, i) => `${prefix}${i + 1}`), out];

/** Nœud interne d'une pile (sans contact, non relié au reste de la cellule). */
export const isInternal = (net: string): boolean => /^[np]\d+$/.test(net);

export function topology(p: CellParams): Topology {
  const n = inputCount(p);
  const comp = (w: number, stack: number) => (p.seriesCompensation ? w * stack : w);
  let inputs: string[], P: Row, N: Row;
  switch (p.type) {
    case "INV":
      inputs = ["A"];
      P = { kind: "pmos", nodes: ["VDD", "Y"], gates: ["A"], w: p.wp };
      N = { kind: "nmos", nodes: ["GND", "Y"], gates: ["A"], w: p.wn };
      break;
    case "NAND":
      inputs = INPUT_NAMES.slice(0, n);
      P = { kind: "pmos", nodes: parallel("VDD", "Y", n), gates: inputs, w: p.wp };
      N = { kind: "nmos", nodes: series("GND", "n", "Y", n), gates: inputs, w: comp(p.wn, n) };
      break;
    case "NOR":
      inputs = INPUT_NAMES.slice(0, n);
      P = { kind: "pmos", nodes: series("VDD", "p", "Y", n), gates: inputs, w: comp(p.wp, n) };
      N = { kind: "nmos", nodes: parallel("GND", "Y", n), gates: inputs, w: p.wn };
      break;
    case "TGATE":
      inputs = ["A", "CMD", "CMD_bar"];
      P = { kind: "pmos", nodes: ["A", "Y"], gates: ["CMD_bar"], w: p.wp };
      N = { kind: "nmos", nodes: ["A", "Y"], gates: ["CMD"], w: p.wn };
      break;
  }
  const bulkN = p.bulkN.trim(), bulkP = p.bulkP.trim();
  const ports = [...inputs, "Y", "VDD", "GND"];
  // Un bulk relié à un nœud qui n'existe pas dans la cellule devient un port (sinon il serait flottant).
  for (const b of [bulkN, bulkP]) if (!ports.includes(b)) ports.push(b);

  const transistors: Transistor[] = [];
  for (const row of [N, P]) {
    const rail = row.kind === "nmos" ? "GND" : "VDD";
    row.gates.forEach((g, i) => {
      let source = row.nodes[i]!, drain = row.nodes[i + 1]!;
      if (drain === rail) [source, drain] = [drain, source]; // la source côté rail
      transistors.push({
        name: `M${row.kind === "nmos" ? "N" : "P"}${i + 1}`,
        kind: row.kind, drain, gate: g, source,
        bulk: row.kind === "nmos" ? bulkN : bulkP,
        w: row.w, l: p.l
      });
    });
  }
  return { name: cellName(p), inputs, output: "Y", ports, p: P, n: N, transistors };
}
