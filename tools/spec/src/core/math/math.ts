import type { SpecObject } from "../model/types.ts";
import type { ScenePath } from "../shapes/shapes.ts";

/**
 * Formules (jalon J10) : TeX → MathJax (sortie SVG, glyphes en tracés, sans police) → chemins M/L/C/Z absolus en mm.
 *
 * Le résultat est ENREGISTRÉ dans l'objet (`props.render`) au moment de la saisie : l'écran, le PDF, l'export SVG et
 * le PNG le dessinent sans MathJax, et un document s'ouvre à l'identique partout (comme le tracé des fils en J6).
 */

export interface MathRender {
  /** Taille de la boîte (mm). */
  w: number;
  h: number;
  /** Ligne de base depuis le haut (mm) : alignement avec le texte voisin. */
  baseline: number;
  /** Tous les glyphes et filets, en un chemin (repère de l'objet). */
  d: string;
}

export interface MathProps {
  tex: string;
  /** Formule centrée en bloc (\displaystyle) ou en ligne (\textstyle). */
  display: boolean;
  /** Corps en points (taille du texte courant par défaut). */
  size?: number;
  render?: MathRender;
  /** Erreur de syntaxe TeX (la formule précédente reste affichée). */
  error?: string;
}

export const DEFAULT_MATH_SIZE = 10.5;
export const mathProps = (o: { props: Record<string, unknown> }): MathProps => o.props as unknown as MathProps;

export function mathScene(o: SpecObject): ScenePath[] {
  const r = mathProps(o).render;
  if (!r?.d) return [];
  const color = typeof o.style.color === "string" ? o.style.color : "#111827";
  return [{ d: r.d, fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 }];
}

export function validateMath(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (typeof p.tex !== "string") e.push(`${path}.props.tex : texte TeX attendu`);
  if (typeof p.display !== "boolean") e.push(`${path}.props.display : booléen attendu`);
  if (p.size !== undefined && (typeof p.size !== "number" || p.size < 4 || p.size > 72)) e.push(`${path}.props.size : corps de 4 à 72 pt attendu`);
  const r = p.render as Record<string, unknown> | undefined;
  if (r !== undefined && (typeof r !== "object" || typeof r.d !== "string" || !/^[MLCZ0-9 .\-e]*$/.test(r.d as string))) e.push(`${path}.props.render : chemin M/L/C/Z attendu`);
  return e;
}
