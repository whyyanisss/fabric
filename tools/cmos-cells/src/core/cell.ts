import { drc } from "./drc.ts";
import { extract, type Extraction } from "./extract.ts";
import { generateLayout, parseLayout } from "./layout.ts";
import { lvs, type Lvs } from "./lvs.ts";
import { netlist } from "./netlist.ts";
import { completeRules, defaultParams, validateParams, validateRules } from "./params.ts";
import { report, type Report } from "./report.ts";
import { circuit, emptySchematic, templateSchematic, validSchematic, type Circuit, type Schematic } from "./schematic.ts";
import { topology } from "./topology.ts";
import type { CellParams, DrcError, Layout, Rules, Topology } from "./types.ts";

/**
 * Fichier de cellule `*.cell.json` : le schéma en transistors, le layout, et les règles utilisées (copiées : le
 * fichier se rouvre à l'identique sur une autre machine). Le schéma fait foi pour la netlist ; le layout lui est
 * comparé (LVS).
 */
export interface CellFile {
  format: "cmos-cell";
  version: 2;
  /** Nom du sous-circuit. */
  name: string;
  /** Nœuds de bulk. */
  bulkN: string;
  bulkP: string;
  rules: Rules;
  schematic: Schematic;
  layout: Layout;
  /** Le layout a été modifié à la main depuis sa génération ou son placement. */
  edited: boolean;
  /** Présent tant que le schéma est celui d'un modèle (INV, NAND, NOR, TGATE), réglable par ses paramètres. */
  template?: CellParams;
}

export interface Generated {
  topology: Topology;
  layout: Layout;
  netlist: string;
  drc: DrcError[];
  report: Report;
}

export interface Analysis {
  circuit: Circuit;
  netlist: string;
  drc: DrcError[];
  extraction: Extraction;
  lvs: Lvs;
  report: Report;
}

export class ParamError extends Error {
  readonly errors: string[];
  constructor(errors: string[]) {
    super(errors.join("\n"));
    this.errors = errors;
  }
}

/** Génération complète d'un modèle (F1 à F5). Paramètres invalides → ParamError avec des messages explicites (T5). */
export function generate(params: CellParams, rules: Rules): Generated {
  const errs = validateParams(params, rules);
  if (errs.length) throw new ParamError(errs);
  const topo = topology(params);
  const layout = generateLayout(params, topo, rules);
  const errors = drc(layout, rules);
  return { topology: topo, layout, netlist: netlist(topo, rules), drc: errors, report: report(topo, layout, errors, rules) };
}

/** Tout ce qui découle d'un fichier de cellule : netlist du schéma, DRC et comparaison du layout. */
export function analyze(cell: CellFile): Analysis {
  const c = circuit(cell.schematic, { n: cell.bulkN, p: cell.bulkP });
  const named = { name: cell.name, ports: c.ports, transistors: c.transistors };
  const errors = drc(cell.layout, cell.rules), extraction = extract(cell.layout);
  const comparison = lvs(c, extraction, cell.layout);
  return { circuit: c, netlist: netlist(named, cell.rules), drc: errors, extraction, lvs: comparison, report: report(named, cell.layout, errors, cell.rules, comparison) };
}

/** Cellule partant d'un modèle : schéma dessiné et layout déjà routé. */
export function newCell(rules: Rules, params: CellParams = defaultParams(rules)): CellFile {
  const g = generate(params, rules);
  return {
    format: "cmos-cell", version: 2, name: g.topology.name, bulkN: params.bulkN.trim(), bulkP: params.bulkP.trim(),
    rules, schematic: templateSchematic(g.topology), layout: g.layout, edited: false, template: params
  };
}

export const emptyLayout = (cell: string, rules: Rules): Layout =>
  ({ format: "layout-lambda", version: 1, cell, lambda_um: rules.lambda_um, width: 0, height: 0, shapes: [], labels: [] });

/** Cellule vierge, à dessiner. */
export const blankCell = (rules: Rules, name = "CELL"): CellFile =>
  ({ format: "cmos-cell", version: 2, name, bulkN: "GND", bulkP: "VDD", rules, schematic: emptySchematic(), layout: emptyLayout(name, rules), edited: false });

export function parseCell(text: string): CellFile {
  let o: Omit<CellFile, "version"> & { version: number; params?: CellParams };
  try { o = JSON.parse(text); } catch (e) { throw new Error(`JSON invalide : ${(e as Error).message}`); }
  if (o?.format !== "cmos-cell" || (o.version !== 1 && o.version !== 2)) throw new Error("format « cmos-cell » attendu (version 1 ou 2)");
  const rules = completeRules(o.rules);
  const re = validateRules(rules);
  if (re.length) throw new Error(`règles invalides : ${re[0]}`);
  const layout = parseLayout(JSON.stringify(o.layout));
  const edited = !!o.edited;
  if (o.version === 1) {
    // Version 1 (sans schéma) : le schéma est reconstruit depuis les paramètres.
    const params = o.params!, topo = topology(params);
    return { format: "cmos-cell", version: 2, name: topo.name, bulkN: params.bulkN, bulkP: params.bulkP, rules, schematic: templateSchematic(topo), layout, edited, template: params };
  }
  if (!validSchematic(o.schematic)) throw new Error("schéma invalide");
  return {
    format: "cmos-cell", version: 2, name: String(o.name || "CELL"), bulkN: String(o.bulkN || "GND"), bulkP: String(o.bulkP || "VDD"),
    rules, schematic: o.schematic, layout, edited, ...(o.template ? { template: o.template } : {})
  };
}

export const serializeCell = (c: CellFile): string => JSON.stringify(c, null, 2) + "\n";
