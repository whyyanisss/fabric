import { drc } from "./drc.ts";
import { generateLayout, parseLayout } from "./layout.ts";
import { netlist } from "./netlist.ts";
import { defaultParams, validateParams, validateRules } from "./params.ts";
import { report, type Report } from "./report.ts";
import { topology } from "./topology.ts";
import type { CellParams, DrcError, Layout, Rules, Topology } from "./types.ts";

/**
 * Fichier de cellule `*.cell.json` : paramètres, règles utilisées (copiées : le fichier se rouvre à l'identique sur
 * une autre machine) et layout courant, éventuellement retouché à la main (F7).
 */
export interface CellFile {
  format: "cmos-cell";
  version: 1;
  params: CellParams;
  rules: Rules;
  layout: Layout;
  /** Le layout a été modifié depuis la dernière génération. */
  edited: boolean;
}

export interface Generated {
  topology: Topology;
  layout: Layout;
  netlist: string;
  drc: DrcError[];
  report: Report;
}

export class ParamError extends Error {
  readonly errors: string[];
  constructor(errors: string[]) {
    super(errors.join("\n"));
    this.errors = errors;
  }
}

/** Génération complète (F1 à F5). Paramètres invalides → ParamError avec des messages explicites (T5). */
export function generate(params: CellParams, rules: Rules): Generated {
  const errs = validateParams(params, rules);
  if (errs.length) throw new ParamError(errs);
  const topo = topology(params);
  const layout = generateLayout(params, topo, rules);
  const errors = drc(layout, rules);
  return { topology: topo, layout, netlist: netlist(topo, rules), drc: errors, report: report(topo, layout, errors, rules) };
}

/** Vues dérivées d'un fichier de cellule (layout éventuellement retouché). */
export function analyze(cell: CellFile): Omit<Generated, "layout"> {
  const topo = topology(cell.params);
  const errors = drc(cell.layout, cell.rules);
  return { topology: topo, netlist: netlist(topo, cell.rules), drc: errors, report: report(topo, cell.layout, errors, cell.rules, cell.edited) };
}

export function newCell(rules: Rules, params: CellParams = defaultParams(rules)): CellFile {
  return { format: "cmos-cell", version: 1, params, rules, layout: generate(params, rules).layout, edited: false };
}

export function parseCell(text: string): CellFile {
  let o: CellFile;
  try { o = JSON.parse(text) as CellFile; } catch (e) { throw new Error(`JSON invalide : ${(e as Error).message}`); }
  if (o?.format !== "cmos-cell" || o.version !== 1) throw new Error("format « cmos-cell » version 1 attendu");
  const re = validateRules(o.rules);
  if (re.length) throw new Error(`règles invalides : ${re[0]}`);
  const layout = parseLayout(JSON.stringify(o.layout));
  return { ...o, layout, edited: !!o.edited };
}

export const serializeCell = (c: CellFile): string => JSON.stringify(c, null, 2) + "\n";
