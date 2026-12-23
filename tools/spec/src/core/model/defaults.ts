import type { SpecObject } from "./types.ts";

/**
 * Styles par défaut (« modèle de style ») : on règle un objet à son goût, puis « Définir comme style par défaut » ;
 * les objets du même genre créés ensuite le reprennent. Seul l'aspect est retenu (style et réglages de présentation),
 * jamais le contenu (texte, cellules, ports, champs…).
 */

export interface DefaultStyle { style: Record<string, unknown>; props: Record<string, unknown> }
export type Defaults = Record<string, DefaultStyle>;

/** Réglages de présentation retenus, par genre d'objet (le reste des propriétés est du contenu). */
const KEEP: Record<string, string[]> = {
  table: ["borders", "rules", "zebra", "headerRows", "split"],
  bitfield: ["look", "zoom", "bitW", "indices", "widths", "lane"],
  connector: ["route", "heads", "corners", "noJumps"],
  transition: ["heads"],
  code: ["language", "lineNumbers", "size"],
  timing: ["cycleW", "grid", "numbers"],
  filetree: ["theme", "guides", "row"],
  asmpipe: ["depth", "ways", "dependencies", "taken", "delaySlot", "arrows", "stats", "cell"],
  block: ["variant", "hidePortNames"],
  analog: [],
  state: [],
  text: [],
  math: []
};

/** Genre d'un objet pour les styles par défaut (une forme : son type, rectangle, ellipse…), ou null. */
export function defaultKey(o: SpecObject): string | null {
  if (o.type === "block" && (o.props as { symbol?: unknown }).symbol) return "analog"; // composants de schéma : leur propre style
  if (o.type === "shape") return `shape:${String((o.props as { shape?: string }).shape ?? "rect")}`;
  if (o.type === "connector") return (o.props as { from?: { angle?: unknown } }).from && "angle" in ((o.props as { from: object }).from) ? "transition" : "connector";
  return o.type in KEEP ? o.type : null;
}

/** Libellé du genre (messages). */
export function defaultLabel(key: string): string {
  const L: Record<string, string> = { table: "tableaux", bitfield: "barres de bits", connector: "connexions", transition: "transitions", code: "blocs de code", timing: "chronogrammes", asmpipe: "pipelines assembleur", filetree: "arborescences", block: "blocs", analog: "composants analogiques", state: "états", text: "zones de texte", math: "formules" };
  return key.startsWith("shape:") ? "formes de ce type" : L[key] ?? key;
}

const titles = (o: SpecObject): number => (o.props as { titleRows?: number }).titleRows ?? 0;

/** Aspect d'un objet, à enregistrer comme style par défaut de son genre. */
export function captureDefault(o: SpecObject): DefaultStyle | null {
  const key = defaultKey(o);
  if (!key) return null;
  const keep = key.startsWith("shape:") ? ["heads"] : KEEP[key] ?? [];
  const props: Record<string, unknown> = {};
  for (const k of keep) if (o.props[k] !== undefined) props[k] = structuredClone(o.props[k]);
  if (o.type === "table" && typeof props.headerRows === "number") props.headerRows -= titles(o); // le titre est du contenu
  return { style: structuredClone(o.style ?? {}), props };
}

/**
 * Pinceau de style : applique l'aspect copié d'un objet à un autre. Le style passe toujours (couleurs, traits…) ; les
 * réglages de présentation seulement entre objets du même genre. Renvoie true si l'objet a changé.
 */
export function pasteStyle(o: SpecObject, from: { key: string; value: DefaultStyle }): boolean {
  const before = JSON.stringify([o.style, o.props]);
  o.style = { ...o.style, ...structuredClone(from.value.style) };
  if (defaultKey(o) === from.key) applyDefault(o, { [from.key]: from.value });
  return JSON.stringify([o.style, o.props]) !== before;
}

/** Applique le style par défaut de son genre à un objet qu'on vient de créer (modifié en place, puis renvoyé). */
export function applyDefault(o: SpecObject, defaults: Defaults): SpecObject {
  const key = defaultKey(o), d = key ? defaults[key] : undefined;
  if (!d) return o;
  o.style = { ...o.style, ...structuredClone(d.style) };
  const props = { ...o.props, ...structuredClone(d.props) };
  // Un tableau plus court que l'en-tête retenu garde au moins une ligne de corps.
  if (o.type === "table" && typeof props.headerRows === "number" && Array.isArray(props.cells)) {
    const n = titles(o);
    props.headerRows = n + Math.min(d.props.headerRows === undefined ? props.headerRows - n : props.headerRows, Math.max(0, props.cells.length - n - ((props.noteRows as number | undefined) ?? 0) - 1));
  }
  o.props = props;
  return o;
}
