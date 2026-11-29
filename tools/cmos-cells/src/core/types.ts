/**
 * Types du générateur de cellules CMOS. Cœur en TypeScript pur : ni DOM, ni Node, ni Tauri (testé sous Node).
 *
 * Repère du layout : unités λ, origine en haut à gauche, x vers la droite, y vers le BAS (rail VDD en haut).
 */

export type CellType = "INV" | "NAND" | "NOR" | "TGATE";
export const CELL_TYPES: CellType[] = ["INV", "NAND", "NOR", "TGATE"];

export type Layer = "nwell" | "pdiff" | "ndiff" | "poly" | "contact" | "metal1" | "via1" | "metal2";
export const LAYERS: Layer[] = ["nwell", "pdiff", "ndiff", "poly", "contact", "metal1", "via1", "metal2"];

/** Paramètres d'entrée (cahier des charges § 3). W et L en λ ; la netlist les convertit en µm. */
export interface CellParams {
  type: CellType;
  /** Nombre d'entrées (NAND, NOR : 2 à 4 ; ignoré pour INV et TGATE). */
  inputs: number;
  wn: number;
  wp: number;
  l: number;
  /** Compensation série : W × N pour les transistors d'une pile. */
  seriesCompensation: boolean;
  /** Nom du sous-circuit ; vide → généré (INV, NAND2, …). */
  name: string;
  /** Nœuds de bulk. */
  bulkN: string;
  bulkP: string;
}

export interface Rules {
  format: "cmos-rules";
  version: 1;
  name: string;
  lambda_um: number;
  models: { nmos: string; pmos: string };
  layers: Record<Layer, { width: number; spacing: number }>;
  transistor: {
    minW: number;
    minL: number;
    polyExtension: number;
    contactToGate: number;
    diffOverContact: number;
    polyOverContact: number;
    metalOverContact: number;
    wellOverDiff: number;
  };
  cell: { railWidth: number; edgeMargin: number; railToDiff: number };
}

export interface Transistor {
  name: string;
  kind: "nmos" | "pmos";
  drain: string;
  gate: string;
  source: string;
  bulk: string;
  /** λ */
  w: number;
  l: number;
}

/** Une rangée de transistors sur une même diffusion : `nodes[i]` – grille `gates[i]` – `nodes[i+1]`. */
export interface Row {
  kind: "nmos" | "pmos";
  nodes: string[];
  gates: string[];
  w: number;
}

export interface Topology {
  name: string;
  inputs: string[];
  output: string;
  /** Ports du .subckt dans l'ordre : entrées, sortie, VDD, GND, puis bulks supplémentaires. */
  ports: string[];
  p: Row;
  n: Row;
  transistors: Transistor[];
}

export interface Shape {
  id: string;
  layer: Layer;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Équipotentielle prévue par le générateur (information, non vérifiée après retouche). */
  net?: string;
  /** Formes qui se sélectionnent et se déplacent ensemble (un transistor placé, un plot de port). */
  group?: string;
}

export interface Label {
  text: string;
  x: number;
  y: number;
  /** Port de la cellule (entrée, sortie, alimentation). */
  port: boolean;
  /** Suit les formes de ce groupe. */
  group?: string;
}

/** Format de sortie `layout-lambda` version 1 (cahier des charges § 4). */
export interface Layout {
  format: "layout-lambda";
  version: 1;
  cell: string;
  lambda_um: number;
  width: number;
  height: number;
  shapes: Shape[];
  labels: Label[];
  /** Transistors placés depuis le schéma (aide au diagnostic de la comparaison schéma / layout). */
  devices?: PlacedDevice[];
}

export interface PlacedDevice {
  /** Id du transistor dans le schéma ; ses formes portent ce `group`. */
  id: string;
  /** Terminal du schéma posé à gauche de la grille. */
  left: "d" | "s";
}

export interface DrcError {
  rule: "width" | "spacing";
  layer: Layer;
  message: string;
  /** Formes en cause. */
  shapes: string[];
  /** Zone à signaler (λ). */
  x: number;
  y: number;
  w: number;
  h: number;
}
