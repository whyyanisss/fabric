import type { Id, SpecDocument, SpecObject } from "../../core/model/types.ts";
import { type Box, type Guide, type GuideSet, type Handle } from "../../core/geometry/geometry.ts";
import { type Point } from "../../core/shapes/shapes.ts";
import type { FontSet } from "../../core/text/fonts.ts";
import type { ObjectCache } from "./objectCache.ts";
import type { Workspace } from "./workspace.ts";
import { type ComponentDef } from "../../core/library/library.ts";
import { type Attach } from "./wires.ts";


/** Types et constantes des gestes sur le canevas (partagés par l'interaction, la création et le calque). */

/** "select", "text", "connector", "state", "shape:<préréglage>", "block:<modèle>" ou "table:<modèle | LxC>". */
export type Tool = string;

export type TimingEdit = { op: "set"; ch: string; label?: string } | { op: "continue" } | { op: "cycles"; k: number } | { op: "addSignal" } | { op: "removeSignals" } | { op: "rename"; name: string };

export interface InteractContext {
  /** Composition des formules (MathJax chargé à la demande). */
  math(): Promise<(o: SpecObject) => void>;
  /** Modifie un chronogramme (J16) : plage de cycles choisie, signaux, cycles. */
  timingEdit(id: Id, e: TimingEdit): void;
  /** « + » d'un côté d'un bloc sélectionné : un port de plus, à nommer aussitôt. */
  addPort(id: Id, side: "left" | "right" | "top" | "bottom"): void;
  /** Après un déplacement d'objets (même étape d'annulation) : leurs ports reliés s'alignent sur leurs fils. */
  afterMove(d: SpecDocument, ids: Id[]): void;
  /** Fil créé : le port d'arrivée vient en face du départ (fil droit, sans coudes pour rien). */
  afterWire(d: SpecDocument, id: Id): void;
  /** Style par défaut de son genre appliqué à un objet qu'on crée (renvoie l'objet). */
  withDefaults(o: SpecObject): SpecObject;
  /** Champs de bits : nommer sur place les bits a..b (petit champ de saisie posé sur la case). */
  editBitfield(id: Id, a: number, b: number, seed?: string): void;
  doc(): SpecDocument | null;
  fonts(): FontSet | null;
  editable(): boolean;
  workspace: Workspace;
  objects: ObjectCache;
  /** Action distincte sur le document (une étape d'annulation). */
  edit(fn: (d: SpecDocument) => void): boolean;
  openEditor(id: string, isNew?: boolean): void;
  flash(msg: string): void;
  /** Définition d'un composant (« id@version ») : bibliothèques, sinon copie du document. */
  component(key: string): ComponentDef | null;
  /** La sélection ou l'outil a changé (panneau Propriétés, barre d'outils). */
  changed(): void;
}

export const DRAG_THRESHOLD = 3; // px
export const SNAP_PX = 6; // distance d'attraction à l'écran
export const HANDLE_PX = 8;
export const ROT_OFFSET_PX = 22;
export const SVG_NS = "http://www.w3.org/2000/svg";

export type HandleId = Handle | "rot" | "p1" | "p2" | "cfrom" | "cto" | "bend" | "lab" | "c1" | "c2" | `wp:${number}` | `mid:${number}` | "addrow" | "addcol" | "taddcyc" | "taddsig" | "bfadd" | `bfe:${number}` | `addport:${string}` | `seg:${number}` | `col:${number}`;
export type Pt = { x: number; y: number };

export type Gesture =
  | { kind: "tsel"; pageId: Id; id: Id }
  /** Glisser sur les bits de champs de bits sélectionnés : plage de bits. */
  | { kind: "bsel"; pageId: Id; id: Id; moved: boolean }
  /** Frontière entre deux champs (bits k et k-1) déplacée vers n. */
  | { kind: "bfedge"; pageId: Id; id: Id; k: number; n: number }
  /** Glisser dans un tableau sélectionné : plage de cases. */
  | { kind: "csel"; pageId: Id; id: Id }
  | { kind: "label"; pageId: Id; id: Id }
  /** Coude d'un tracé libre : déplacé (insert = false) ou ajouté au milieu d'un segment (insert = true). */
  | { kind: "wp"; pageId: Id; id: Id; index: number; insert: boolean; wps: [number, number][] | null }
  /** Poignée d'une courbe (0 : côté départ, 1 : côté arrivée). */
  | { kind: "ctrl"; pageId: Id; id: Id; which: 0 | 1; ctrl: [[number, number], [number, number]] | null }
  | { kind: "pending"; pageId: Id; x0: number; y0: number; cx0: number; cy0: number; hitId: Id | null; toggle: boolean; alt: boolean; inSel: boolean; shift: boolean }
  | { kind: "move"; pageId: Id; ids: Id[]; copy: boolean; start: Box; cx0: number; cy0: number; p0: Point; guides: GuideSet; dx: number; dy: number; gx: Guide[]; gy: Guide[]; target: Id | null }
  | { kind: "resize"; pageId: Id; id: Id; handle: Handle; start: Box; rot: number; cx0: number; cy0: number; guides: GuideSet; box: Box }
  | { kind: "rotate"; pageId: Id; id: Id; start: number; rot: number }
  | { kind: "endpoint"; pageId: Id; id: Id; which: "p1" | "p2"; fixed: Point; guides: GuideSet; obj: SpecObject }
  /** Coin d'une sélection multiple : facteur k autour du coin opposé, objets agrandis en aperçu. */
  | { kind: "gscale"; pageId: Id; anchor: Point; corner: Point; k: number; next: Map<Id, SpecObject> }
  | { kind: "marquee"; pageId: Id; x0: number; y0: number; x1: number; y1: number; add: boolean; base: Id[] }
  | { kind: "create"; pageId: Id; tool: Tool; x0: number; y0: number; x1: number; y1: number; moved: boolean; shift: boolean }
  /** Tracé d'un fil depuis un port, un bord ou un point libre. */
  | { kind: "wire"; pageId: Id; from: Attach; to: Attach | null; cx0: number; cy0: number; moved: boolean }
  /** Alt+glisser un port : il coulisse le long de son côté (v : position choisie, null tant qu'il n'a pas bougé). */
  | { kind: "portmove"; pageId: Id; id: Id; port: string; v: number | null; side: "left" | "right" | "top" | "bottom" | null }
  /** Ré-accrochage d'une extrémité d'une connexion. */
  | { kind: "rewire"; pageId: Id; id: Id; which: "from" | "to"; to: Attach | null }
  /** Déplacement d'un segment intérieur d'un fil orthogonal. */
  | { kind: "segment"; pageId: Id; id: Id; index: number; cx0: number; cy0: number; pts: Pt[]; d: number }
  /** Courbure d'une transition (arc) ou angle d'une boucle. */
  | { kind: "bend"; pageId: Id; id: Id; value: number | null }
  /** Largeur d'une colonne de tableau (glisser sa bordure droite ; Maj : la voisine compense). */
  | { kind: "colw"; pageId: Id; id: Id; i: number; cx0: number; start: number[]; cols: number[] };

