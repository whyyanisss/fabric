import { um } from "./netlist.ts";
import type { DrcError, Layout, Rules, Topology } from "./types.ts";

/** F6 / § 4.3 : rapport texte (transistors, W et L, surface, erreurs DRC). */
export interface Report {
  cell: string;
  transistors: number;
  nmos: number;
  pmos: number;
  /** λ² */
  area: number;
  drc: DrcError[];
  text: string;
}

export function report(t: Topology, layout: Layout, drcErrors: DrcError[], rules: Rules, edited = false): Report {
  const nmos = t.transistors.filter(m => m.kind === "nmos").length;
  const area = layout.width * layout.height;
  const lines = [
    `Cellule ${t.name}`,
    `Règles : ${rules.name} (λ = ${rules.lambda_um} µm)`,
    "",
    `Transistors : ${t.transistors.length} (${nmos} NMOS, ${t.transistors.length - nmos} PMOS)`,
    ...t.transistors.map(m => `  ${m.name.padEnd(5)} ${m.kind.toUpperCase()}  D=${m.drain} G=${m.gate} S=${m.source} B=${m.bulk}  W=${m.w} λ (${um(m.w, rules)}m)  L=${m.l} λ (${um(m.l, rules)}m)`),
    "",
    `Dimensions : ${layout.width} × ${layout.height} λ — surface ${area} λ² (${+(area * rules.lambda_um ** 2).toFixed(4)} µm²)`,
    `Formes : ${layout.shapes.length}${edited ? " (layout retouché à la main : la netlist décrit les paramètres, pas les formes)" : ""}`,
    "",
    drcErrors.length ? `DRC : ${drcErrors.length} erreur(s)` : "DRC : aucune erreur",
    ...drcErrors.map(e => `  - ${e.message}`),
    ""
  ];
  return { cell: t.name, transistors: t.transistors.length, nmos, pmos: t.transistors.length - nmos, area, drc: drcErrors, text: lines.join("\n") };
}
