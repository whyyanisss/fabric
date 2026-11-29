import type { ShapeKind } from "../../core/shapes/shapes.ts";

/**
 * Outils de création de formes : une forme de base + des réglages de départ. L'icône est un petit SVG 18×14 dessiné
 * avec la couleur du texte du bouton (aucune image externe).
 */
export interface ShapePreset {
  id: string;
  label: string;
  kind: ShapeKind;
  key?: string;
  props?: Record<string, unknown>;
  style?: Record<string, unknown>;
  /** Proportions imposées à la création (cercle, carré). */
  square?: boolean;
  /** Ouvrir l'édition de l'étiquette dès la création. */
  editLabel?: boolean;
  icon: string;
}

const svg = (inner: string) => `<svg viewBox="0 0 18 14" width="18" height="14" fill="none" stroke="currentColor" stroke-width="1.3">${inner}</svg>`;

export const SHAPE_PRESETS: ShapePreset[] = [
  { id: "rect", label: "Rectangle", kind: "rect", key: "r", icon: svg(`<rect x="2" y="2" width="14" height="10"/>`) },
  { id: "rounded", label: "Rectangle arrondi", kind: "rect", style: { radius: 2 }, icon: svg(`<rect x="2" y="2" width="14" height="10" rx="3"/>`) },
  { id: "ellipse", label: "Ellipse", kind: "ellipse", key: "o", icon: svg(`<ellipse cx="9" cy="7" rx="7" ry="5"/>`) },
  { id: "circle", label: "Cercle", kind: "ellipse", square: true, icon: svg(`<circle cx="9" cy="7" r="5.5"/>`) },
  { id: "diamond", label: "Losange", kind: "diamond", icon: svg(`<path d="M9 1.5L16 7L9 12.5L2 7Z"/>`) },
  { id: "line", label: "Trait", kind: "line", key: "l", props: { heads: { start: "none", end: "none" } }, icon: svg(`<path d="M2 12L16 2"/>`) },
  { id: "arrow", label: "Flèche", kind: "line", key: "a", props: { heads: { start: "none", end: "arrow" } }, icon: svg(`<path d="M2 12L14 3.5"/><path d="M16 2L10.5 3.2L14.8 7.2Z" fill="currentColor" stroke="none"/>`) },
  { id: "double", label: "Double flèche", kind: "line", props: { heads: { start: "arrow", end: "arrow" } }, icon: svg(`<path d="M4 10.6L14 3.4"/><path d="M16 2L10.5 3.2L14.8 7.2Z M2 12L7.5 10.8L3.2 6.8Z" fill="currentColor" stroke="none"/>`) },
  { id: "separator", label: "Séparateur", kind: "separator", icon: svg(`<path d="M1 7H17" stroke-dasharray="0"/>`) },
  { id: "zone", label: "Zone colorée", kind: "zone", icon: svg(`<rect x="2" y="2" width="14" height="10" fill="currentColor" fill-opacity=".18" stroke-dasharray="2 1.5"/>`) },
  { id: "container", label: "Conteneur titré", kind: "container", editLabel: true, icon: svg(`<rect x="2" y="2" width="14" height="10"/><rect x="2" y="2" width="14" height="3" fill="currentColor"/>`) },
  { id: "note", label: "Note (annotation)", kind: "note", key: "n", editLabel: true, icon: svg(`<path d="M2 2H13L16 5V12H2Z"/><path d="M13 2V5H16"/>`) }
];

export const presetById = (id: string) => SHAPE_PRESETS.find(p => p.id === id);
export const presetByKey = (k: string) => SHAPE_PRESETS.find(p => p.key === k);
