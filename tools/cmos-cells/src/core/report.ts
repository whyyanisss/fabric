import type { Lvs } from "./lvs.ts";
import { um } from "./netlist.ts";
import type { DrcError, Layout, Rules, Topology } from "./types.ts";

/** F6 / § 4.3 : rapport texte (transistors, W et L, surface, erreurs DRC, comparaison au schéma). */
export interface Report {
  cell: string;
  transistors: number;
  nmos: number;
  pmos: number;
  /** Encombrement des formes, en λ et λ². */
  width: number;
  height: number;
  area: number;
  drc: DrcError[];
  text: string;
}

/** Encombrement des formes (des retouches peuvent dépasser le cadre d'origine). */
export function bbox(l: Layout): { x: number; y: number; w: number; h: number } {
  if (!l.shapes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...l.shapes.map(s => s.x)), y = Math.min(...l.shapes.map(s => s.y));
  return { x, y, w: Math.max(...l.shapes.map(s => s.x + s.w)) - x, h: Math.max(...l.shapes.map(s => s.y + s.h)) - y };
}

export function report(t: Pick<Topology, "name" | "transistors">, layout: Layout, drcErrors: DrcError[], rules: Rules, lvs?: Lvs): Report {
  const nmos = t.transistors.filter(m => m.kind === "nmos").length;
  const box = bbox(layout), area = box.w * box.h;
  const comparison = !lvs ? [] : [
    "",
    lvs.match ? "LVS : le layout correspond au schéma" : `LVS : le layout ne correspond pas au schéma (${lvs.issues.length} point(s))`,
    ...lvs.issues.map(i => `  - ${i.message}`)
  ];
  const lines = [
    `Cellule ${t.name}`,
    `Règles : ${rules.name} (λ = ${rules.lambda_um} µm)`,
    "",
    `Transistors : ${t.transistors.length} (${nmos} NMOS, ${t.transistors.length - nmos} PMOS)`,
    ...t.transistors.map(m => `  ${m.name.padEnd(5)} ${m.kind.toUpperCase()}  D=${m.drain} G=${m.gate} S=${m.source} B=${m.bulk}  W=${m.w} λ (${um(m.w, rules)}m)  L=${m.l} λ (${um(m.l, rules)}m)`),
    "",
    `Dimensions : ${box.w} × ${box.h} λ — surface ${area} λ² (${+(area * rules.lambda_um ** 2).toFixed(4)} µm²)`,
    `Formes : ${layout.shapes.length}`,
    "",
    drcErrors.length ? `DRC : ${drcErrors.length} erreur(s)` : "DRC : aucune erreur",
    ...drcErrors.map(e => `  - ${e.message}`),
    ...comparison,
    ""
  ];
  return { cell: t.name, transistors: t.transistors.length, nmos, pmos: t.transistors.length - nmos, width: box.w, height: box.h, area, drc: drcErrors, text: lines.join("\n") };
}
