import { textScale } from "../text/styles.ts";
import type { Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import { ICON_THEME, type IconShape } from "./icons.ts";

/**
 * Arborescence de fichiers, dessinée comme l'explorateur d'un éditeur : un chevron devant chaque dossier, une icône,
 * un nom, des traits de guidage verticaux. Les nœuds sont rangés à plat, dans l'ordre d'affichage, chacun avec sa
 * profondeur ; un dossier replié cache tout ce qui est en dessous de lui.
 */

export interface TreeNode {
  name: string;
  /** 0 pour la racine ; au plus un de plus que le nœud précédent. */
  depth: number;
  folder: boolean;
  /** Dossier déplié (défaut) ou replié. */
  open?: boolean;
  /** Icône choisie à la main (identifiant de ICON_THEME.icons, version fermée) ; absente : déduite du nom, comme VS Code. */
  icon?: string;
}
export interface FileTreeProps {
  nodes: TreeNode[];
  theme?: "dark" | "light";
  /** Traits verticaux sous les dossiers dépliés (défaut : oui). */
  guides?: boolean;
  /** Hauteur d'une ligne (mm). */
  row?: number;
}
export const fileTreeProps = (o: { props: Record<string, unknown> }) => o.props as unknown as FileTreeProps;

export const MAX_NODES = 400, MAX_DEPTH = 12, MAX_NAME = 120;
export const DEFAULT_ROW = 5.4;

/* ---------- Icônes (Material Icon Theme) ---------- */

const T = ICON_THEME;
/** Icône d'un nœud : choix manuel, sinon par nom exact puis par extension (la plus longue d'abord), comme l'explorateur de VS Code. */
export function iconId(n: Pick<TreeNode, "name" | "folder" | "icon">, open = false): string {
  let id = n.icon && T.icons[n.icon] ? n.icon : "";
  const lower = n.name.toLowerCase();
  if (!id && n.folder) id = T.folderNames[lower] ?? T.folder;
  if (!id && !n.folder) {
    id = T.fileNames[lower] ?? "";
    for (let i = lower.indexOf("."); !id && i >= 0; i = lower.indexOf(".", i + 1)) id = T.fileExtensions[lower.slice(i + 1)] ?? "";
    id ||= T.file;
  }
  if (n.folder && open && T.icons[id + "-open"]) id += "-open";
  return id;
}
export const iconShape = (id: string): IconShape => T.icons[id] ?? T.icons[T.file]!;
export const isFolderIcon = (id: string) => id.startsWith("folder") && !id.endsWith("-open");
/** Icônes proposables (versions fermées) pour un dossier ou un fichier, triées par nom. */
export const iconChoices = (folder: boolean): string[] => Object.keys(T.icons).filter(id => folder ? isFolderIcon(id) : !id.startsWith("folder")).sort();
export const iconLabel = (id: string) => id.replace(/-open$/, "").replace(/^folder-?/, "") || "dossier";

/** Remet à l'échelle un tracé absolu de ICON_THEME : (x, y) ↦ (tx + k·x, ty + k·y). */
export function place(d: string, k: number, tx: number, ty: number): string {
  return d.replace(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/g, (_, c: string, rest: string) => {
    const v = rest.trim() ? rest.trim().split(" ").map(Number) : [];
    const o: number[] = [];
    for (let i = 0; i < v.length; i++) {
      if (c === "H") o.push(tx + k * v[i]!);
      else if (c === "V") o.push(ty + k * v[i]!);
      else if (c === "A") { const j = i % 7; o.push(j === 0 || j === 1 ? k * v[i]! : j === 5 ? tx + k * v[i]! : j === 6 ? ty + k * v[i]! : v[i]!); }
      else o.push(i % 2 === 0 ? tx + k * v[i]! : ty + k * v[i]!);
    }
    return c + o.map(f).join(" ");
  });
}

interface Palette { bg: string; ink: string; guide: string; chevron: string }
const THEMES: Record<"dark" | "light", Palette> = {
  dark: { bg: "#1E1E1E", ink: "#CCCCCC", guide: "#4A4A4A", chevron: "#C5C5C5" },
  light: { bg: "#FFFFFF", ink: "#1F2937", guide: "#CBD5E1", chevron: "#475569" }
};

/* ---------- Nœuds ---------- */

/** Profondeurs recadrées (au plus un de plus que le nœud précédent) ; un nœud qui a des enfants est un dossier. */
export function normalize(nodes: readonly TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  for (const n of nodes.slice(0, MAX_NODES)) {
    const depth = Math.max(0, Math.min(MAX_DEPTH, Math.round(n.depth) || 0, out.length ? out[out.length - 1]!.depth + 1 : 0));
    out.push({ ...n, name: String(n.name ?? "").slice(0, MAX_NAME), depth });
  }
  out.forEach((n, i) => { if (out[i + 1] && out[i + 1]!.depth > n.depth) n.folder = true; });
  return out;
}

/** Fin du sous-arbre qui commence en `i` : indice du premier nœud qui n'en fait plus partie. */
export const subtreeEnd = (nodes: readonly TreeNode[], i: number): number => {
  let j = i + 1;
  while (j < nodes.length && nodes[j]!.depth > nodes[i]!.depth) j++;
  return j;
};

/** Lignes affichées : tout ce qui se trouve sous un dossier replié est caché. */
export function visibleNodes(nodes: readonly TreeNode[]): { node: TreeNode; index: number }[] {
  const out: { node: TreeNode; index: number }[] = [];
  for (let i = 0; i < nodes.length; i++) {
    out.push({ node: nodes[i]!, index: i });
    if (nodes[i]!.folder && nodes[i]!.open === false) i = subtreeEnd(nodes, i) - 1;
  }
  return out;
}

/* ---------- Texte (collage) ---------- */

/**
 * Texte → nœuds. Accepte l'indentation (espaces ou tabulations), la sortie de `tree` (├── └── │) et celle de `ls -R`
 * mise en retrait. Un nom qui finit par « / » est un dossier, de même qu'un nom suivi de lignes plus enfoncées.
 */
export function parseTree(text: string): TreeNode[] {
  const rows: { name: string; width: number; folder: boolean }[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) continue;
    // Le préfixe est fait d'espaces, de barres verticales et de branches (├── └── |-- `--) ; sa largeur donne le niveau.
    const prefix = /^(?:[ \t│┃|]|[├└┣┗][─━]*|`--|\|--|\+--|\\--)*/.exec(raw)![0];
    const width = [...prefix].reduce((w, c) => w + (c === "\t" ? 4 : 1), 0);
    let name = raw.slice(prefix.length).trim();
    const folder = name.endsWith("/") && name.length > 1;
    if (folder) name = name.replace(/\/+$/, "");
    if (name) rows.push({ name, width, folder });
  }
  const nodes: TreeNode[] = [], stack: number[] = [];
  for (const r of rows) {
    while (stack.length && stack[stack.length - 1]! >= r.width) stack.pop();
    stack.push(r.width);
    nodes.push({ name: r.name, depth: stack.length - 1, folder: r.folder });
  }
  return normalize(nodes);
}

/** Nœuds → texte en retrait de deux espaces, dossiers terminés par « / » (de quoi rouvrir par parseTree). */
export const treeToText = (nodes: readonly TreeNode[]): string =>
  normalize(nodes).map(n => `${"  ".repeat(n.depth)}${n.name}${n.folder ? "/" : ""}`).join("\n");

export const SAMPLE_TREE: TreeNode[] = normalize([
  { name: "Cache", depth: 0, folder: true },
  { name: "build", depth: 1, folder: true, open: false },
  { name: "rtl", depth: 1, folder: true },
  { name: "cache.sv", depth: 2, folder: false },
  { name: "cache_pkg.sv", depth: 2, folder: false },
  { name: "scripts", depth: 1, folder: true },
  { name: "tb", depth: 1, folder: true },
  { name: "Makefile", depth: 1, folder: false }
]);

/* ---------- Dessin ---------- */

const f = (n: number) => +n.toFixed(3);
const width = (fonts: FontSet, key: FontKey, size: number, s: string) => (fonts[key].advance(s) / fonts[key].unitsPerEm) * size;
const FONT: FontKey = "sans-regular", PAD = 2.2;

const stroke = (d: string, w: number, color: string): ScenePath => ({ d, fill: null, fillOpacity: 1, stroke: color, width: w, dash: null, cap: "round", opacity: 1 });
const fill = (d: string, color: string): ScenePath => ({ d, fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });
const poly = (pts: [number, number][], close = true) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}${close ? "Z" : ""}`;

const sizes = (p: FileTreeProps) => {
  const row = Math.max(3, Math.min(14, p.row ?? DEFAULT_ROW));
  return { row, text: row * 0.56, icon: row * 0.82, indent: row * 0.78, chevron: row * 0.5 };
};

interface Layout { shown: { node: TreeNode; index: number }[]; w: number; h: number; row: number }
function layout(p: FileTreeProps, fonts: FontSet): Layout {
  const nodes = normalize(p.nodes ?? []), s = sizes(p), shown = visibleNodes(nodes);
  let w = 24;
  for (const { node } of shown) w = Math.max(w, PAD + node.depth * s.indent + s.chevron + s.icon + 2.2 + width(fonts, FONT, s.text * 1, node.name) + PAD * 1.5);
  return { shown, w: Math.ceil(w), h: f(Math.max(1, shown.length) * s.row + PAD), row: s.row };
}

/** Couleur des noms sur le fond choisi. */
export const treeInk = (o: { props: Record<string, unknown> }): string => THEMES[fileTreeProps(o).theme === "light" ? "light" : "dark"].ink;

/** Pour la saisie sur la page : indices des nœuds affichés, et une ligne (mm, repère de l'objet) : boîte du nom, débuts du chevron et de l'icône, corps, retrait. */
export const visibleRows = (p: FileTreeProps): number[] => visibleNodes(normalize(p.nodes ?? [])).map(v => v.index);
export function rowRect(o: { props: Record<string, unknown>; style: Record<string, unknown>; w: number }, r: number): { x: number; y: number; w: number; h: number; chevron: number; icon: number; text: number; indent: number } {
  const p = fileTreeProps(o), s = sizes(p), node = visibleNodes(normalize(p.nodes ?? []))[r]?.node;
  const left = PAD + (node?.depth ?? 0) * s.indent, x = left + s.chevron + s.icon + 2.2;
  const k = textScale(o);
  return { x: x * k, y: (PAD / 2 + r * s.row) * k, w: Math.max(10, o.w - x * k), h: s.row * k, chevron: left * k, icon: (left + s.chevron) * k, text: s.text * k, indent: s.indent * k };
}
export const rowAt = (o: { props: Record<string, unknown>; style: Record<string, unknown> }, y: number): number => Math.floor((y / textScale(o) - PAD / 2) / sizes(fileTreeProps(o)).row);

export function fitFileTree(o: SpecObject, fonts: FontSet): void {
  const l = layout(fileTreeProps(o), fonts), k = textScale(o);
  o.w = l.w * k; o.h = l.h * k;
}

export function createFileTree(page: Id, x: number, y: number, fonts: FontSet, nodes: TreeNode[] = SAMPLE_TREE): SpecObject {
  const props: FileTreeProps = { nodes: structuredClone(nodes), theme: "dark", guides: true };
  const o: SpecObject = { id: newId("o"), page, type: "filetree", x, y, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { ...props }, style: {} };
  fitFileTree(o, fonts);
  return o;
}

export function fileTreeScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  const p = fileTreeProps(o), pal = THEMES[p.theme === "light" ? "light" : "dark"], s = sizes(p), { shown, w, h } = layout(p, fonts);
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const rect = (x: number, y: number, ww: number, hh: number) => poly([[x, y], [x + ww, y], [x + ww, y + hh], [x, y + hh]]);
  paths.push(fill(rect(0, 0, w, h), pal.bg));
  const top = PAD / 2, rowY = (r: number) => top + r * s.row;
  const ascent = (fonts[FONT].ascent / fonts[FONT].unitsPerEm) * s.text * 0.36;

  // Traits de guidage : sous le chevron de chaque dossier déplié, jusqu'à son dernier enfant affiché.
  if (p.guides !== false) {
    let guides = "";
    shown.forEach(({ node, index }, r) => {
      if (!node.folder || node.open === false) return;
      const next = shown[r + 1];
      if (!next || next.node.depth <= node.depth) return;
      let last = r + 1;
      while (shown[last + 1] && shown[last + 1]!.node.depth > node.depth) last++;
      const x = PAD + node.depth * s.indent + s.chevron / 2;
      guides += `M${f(x)} ${f(rowY(r + 1) - s.row * 0.1)}L${f(x)} ${f(rowY(last + 1) - s.row * 0.1)}`;
      void index;
    });
    if (guides) paths.push(stroke(guides, 0.18, pal.guide));
  }

  shown.forEach(({ node }, r) => {
    const mid = rowY(r) + s.row / 2, x0 = PAD + node.depth * s.indent;
    let x = x0;
    if (node.folder) {
      const c = s.chevron * 0.5, cx = x0 + s.chevron / 2, k = c * 0.55;
      paths.push(stroke(node.open === false ? poly([[cx - k * 0.6, mid - k], [cx + k * 0.6, mid], [cx - k * 0.6, mid + k]], false) : poly([[cx - k, mid - k * 0.6], [cx, mid + k * 0.6], [cx + k, mid - k * 0.6]], false), 0.28, pal.chevron));
    }
    x += s.chevron;
    const i = s.icon, iy = mid - i / 2, shape = iconShape(iconId(node, node.open !== false)), k = i / shape.s;
    for (const [color, d, op] of shape.p) paths.push({ ...fill(place(d, k, x, iy), color), fillOpacity: op ?? 1 });
    x += i + 2.2;
    fragments.push({ text: node.name, font: FONT, size: s.text, color: pal.ink, x, y: mid + ascent });
  });
  return { paths, fragments, height: h };
}

export function validateFileTree(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (!Array.isArray(p.nodes) || p.nodes.length > MAX_NODES) e.push(`${path}.props.nodes : liste de ${MAX_NODES} nœuds au plus attendue`);
  else p.nodes.forEach((n, i) => {
    const q = n as Partial<TreeNode> | null;
    if (!q || typeof q.name !== "string" || q.name.length > MAX_NAME) e.push(`${path}.props.nodes[${i}].name : texte de ${MAX_NAME} caractères au plus attendu`);
    if (!q || !Number.isInteger(q.depth) || q.depth! < 0 || q.depth! > MAX_DEPTH) e.push(`${path}.props.nodes[${i}].depth : entier de 0 à ${MAX_DEPTH} attendu`);
    if (!q || typeof q.folder !== "boolean") e.push(`${path}.props.nodes[${i}].folder : booléen attendu`);
    if (q && q.open !== undefined && typeof q.open !== "boolean") e.push(`${path}.props.nodes[${i}].open : booléen attendu`);
    if (q && q.icon !== undefined && !T.icons[q.icon]) e.push(`${path}.props.nodes[${i}].icon : icône inconnue`);
  });
  if (p.theme !== undefined && p.theme !== "dark" && p.theme !== "light") e.push(`${path}.props.theme : dark ou light attendu`);
  if (p.guides !== undefined && typeof p.guides !== "boolean") e.push(`${path}.props.guides : booléen attendu`);
  if (p.row !== undefined && (typeof p.row !== "number" || p.row < 3 || p.row > 14)) e.push(`${path}.props.row : hauteur de 3 à 14 mm attendue`);
  return e;
}
