/**
 * Modèle de données SPEC, format version 2.
 *
 * Toutes les longueurs sont en millimètres, dans le repère local de la page (origine en haut à gauche).
 * Ce module est PUR : aucune dépendance au DOM ni à VS Code.
 */

export const FORMAT = "spec";
export const CURRENT_VERSION = 2;

export type Id = string;

/** Marges d'une page en mm : haut, droite, bas, gauche (ordre CSS). */
export type Margins = [number, number, number, number];

export type PageSizeName = "A3" | "A4" | "A5" | "Letter" | "custom";
export type Orientation = "portrait" | "landscape";
/** `master` : page modèle (en-tête, pied, cartouche) dessinée sous les pages qui l'utilisent, jamais exportée seule. */
export type PageKind = "page" | "board" | "master";

export interface Size {
  w: number;
  h: number;
}

export interface PageSetup {
  size: PageSizeName;
  orientation: Orientation;
  margins: Margins;
  /** Dimensions du format personnalisé (présent seulement si `size` vaut "custom"). */
  customSize?: Size;
}

export interface GridSettings {
  /** Pas principal en mm. */
  size: number;
  /** Nombre de subdivisions d'un pas (magnétisme fin). */
  subdivisions: number;
  snap: boolean;
  visible: boolean;
}

export interface Settings {
  units: "mm";
  grid: GridSettings;
  defaultPage: PageSetup;
}

export interface Meta {
  title: string;
  author: string;
  /**
   * Polices du document (J12) : famille du texte (`sans`) et du code (`mono`). Absentes : Google Sans et IBM Plex Mono (embarquées).
   * Une famille introuvable sur la machine est remplacée par la police embarquée, sans modifier le document.
   */
  fonts?: { sans?: string; mono?: string; extra?: string[] };
  /** Champs personnalisés du document (`{{projet}}`, `{{version}}`…) : nom → valeur. */
  fields?: Record<string, string>;
  /** Dates ISO 8601. */
  created: string;
  modified: string;
}

export interface Page {
  id: Id;
  name: string;
  /** `page` : feuille de dimensions fixes ; `board` : planche sans limite pour les grands schémas. */
  kind: PageKind;
  /** Format nommé (pour l'interface) ; `size` fait foi. */
  format: PageSizeName;
  orientation: Orientation;
  size: Size;
  margins: Margins;
  /** Ids des objets de la page, du plus bas au plus haut (ordre d'empilement). */
  order: Id[];
  /** Page modèle appliquée (J11). */
  master?: Id;
  /** Page de suite d'un tableau (J12) : id du tableau dont elle porte la suite, en haut de sa zone utile. */
  continues?: Id;
}

/**
 * Objet graphique générique. Les types concrets (text, shape, block, fsm.state, connector, table…) arriveront
 * avec leurs jalons ; ils ne feront qu'ajouter des clés dans `props` et `style`.
 */
export interface SpecObject {
  id: Id;
  page: Id;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Rotation en degrés, sens horaire, autour du centre. */
  rot: number;
  locked: boolean;
  hidden: boolean;
  group: Id | null;
  props: Record<string, unknown>;
  style: Record<string, unknown>;
}

export interface Group {
  id: Id;
  members: Id[];
  locked: boolean;
}

export interface Asset {
  id: Id;
  mime: string;
  /** Chemin relatif au document (dossier `<nom>.assets/`). */
  path: string;
}

export interface SpecDocument {
  format: typeof FORMAT;
  version: typeof CURRENT_VERSION;
  meta: Meta;
  settings: Settings;
  /** Styles nommés (texte, couleurs de catégorie) — rempli au jalon J4/J5. */
  styles: Record<string, unknown>;
  /** Définitions de composants embarquées (copie autonome), indexées par `id@version` — jalon J9. */
  components: Record<string, unknown>;
  pages: Page[];
  objects: Record<Id, SpecObject>;
  groups: Record<Id, Group>;
  assets: Record<Id, Asset>;
}
