import { MAX_DEPTH, MAX_NAME, MAX_NODES, normalize, parseTree, subtreeEnd, type TreeNode } from "./filetree.ts";

/**
 * Opérations de l'arborescence écrite sur la page. Chacune part des nœuds et d'une ligne, et rend les nouveaux nœuds
 * avec la ligne où placer le curseur ; `null` : rien à faire. Une ligne emporte toujours tout ce qu'elle contient.
 */
export interface Edited { nodes: TreeNode[]; at: number }

const copy = (nodes: readonly TreeNode[]): TreeNode[] => nodes.map(n => ({ ...n }));
const done = (list: TreeNode[], at: number): Edited => ({ nodes: normalize(list), at });
const file = (depth: number, name = ""): TreeNode => ({ name, depth, folder: false });
const isOpen = (n: TreeNode) => n.folder && n.open !== false;
/** Fait de la ligne un dossier déplié. */
const asFolder = (n: TreeNode) => { if (!n.folder) delete n.icon; n.folder = true; delete n.open; };

export const hasKids = (nodes: readonly TreeNode[], i: number): boolean => subtreeEnd(nodes, i) > i + 1;

/** Indice du dossier qui contient la ligne, ou -1. */
export function parentOf(nodes: readonly TreeNode[], i: number): number {
  let j = i - 1;
  while (j >= 0 && nodes[j]!.depth >= nodes[i]!.depth) j--;
  return j;
}
/** Ligne précédente du même dossier, ou -1. */
function previousSibling(nodes: readonly TreeNode[], i: number): number {
  let j = i - 1;
  while (j >= 0 && nodes[j]!.depth > nodes[i]!.depth) j--;
  return j >= 0 && nodes[j]!.depth === nodes[i]!.depth ? j : -1;
}
const deepest = (nodes: readonly TreeNode[], i: number) => Math.max(...nodes.slice(i, subtreeEnd(nodes, i)).map(n => n.depth));

/** Nouvelle ligne : dans le dossier s'il est déplié, sinon juste après la ligne et son contenu. */
export function addBelow(nodes: readonly TreeNode[], i: number, folder = false): Edited | null {
  if (nodes.length >= MAX_NODES) return null;
  const list = copy(nodes), n = list[i];
  if (!n) return done([...list, { ...file(0), folder }], list.length);
  const inside = isOpen(n) && n.depth < MAX_DEPTH, at = inside ? i + 1 : subtreeEnd(list, i);
  list.splice(at, 0, { ...file(inside ? n.depth + 1 : n.depth), folder });
  return done(list, at);
}

/** Nouvelle ligne au-dessus, au même niveau. */
export function addAbove(nodes: readonly TreeNode[], i: number): Edited | null {
  if (nodes.length >= MAX_NODES) return null;
  const list = copy(nodes);
  list.splice(i, 0, file(list[i]!.depth));
  return done(list, i);
}

/** Un fichier avec extension (« main.c ») ne devient pas un dossier par mégarde. */
const looksLikeFile = (n: TreeNode): boolean => !n.folder && /[^.]\.[^.\s]+$/.test(n.name);

/** Range la ligne dans le dossier juste au-dessus d'elle. */
export function indent(nodes: readonly TreeNode[], i: number): Edited | null {
  const j = previousSibling(nodes, i), end = subtreeEnd(nodes, i);
  if (j < 0 || looksLikeFile(nodes[j]!) || deepest(nodes, i) >= MAX_DEPTH) return null;
  const list = copy(nodes);
  asFolder(list[j]!);
  for (let k = i; k < end; k++) list[k]!.depth++;
  return done(list, i);
}

/** Sort la ligne de son dossier : elle se place juste après lui (les lignes suivantes, elles, y restent). */
export function outdent(nodes: readonly TreeNode[], i: number): Edited | null {
  const parent = parentOf(nodes, i);
  return parent < 0 ? null : moveTo(nodes, i, subtreeEnd(nodes, parent), nodes[parent]!.depth);
}

/** Monte ou descend d'un cran parmi ses voisines ; au bout du dossier, la ligne en sort. */
export function shift(nodes: readonly TreeNode[], i: number, dir: -1 | 1): Edited | null {
  const { depth } = nodes[i]!, end = subtreeEnd(nodes, i), parent = parentOf(nodes, i);
  if (dir < 0) {
    const j = previousSibling(nodes, i);
    return j >= 0 ? moveTo(nodes, i, j, depth) : parent >= 0 ? moveTo(nodes, i, parent, depth - 1) : null;
  }
  if (nodes[end]?.depth === depth) return moveTo(nodes, i, subtreeEnd(nodes, end), depth);
  return parent >= 0 ? moveTo(nodes, i, end, depth - 1) : null;
}

/** Niveaux possibles pour la ligne `i` posée avant l'indice `at` ; `null` : dans elle-même. */
export function depthRange(nodes: readonly TreeNode[], i: number, at: number): [number, number] | null {
  const end = subtreeEnd(nodes, i);
  if (at > i && at < end) return null;
  // La ligne ne compte ni comme voisine du dessus, ni comme voisine du dessous.
  const next = nodes[at === i ? end : at], prev = nodes[at === end || at === i ? i - 1 : at - 1];
  if (!prev) return [0, 0];
  const min = Math.min(next?.depth ?? 0, prev.depth + 1);
  return [min, Math.max(min, prev.folder ? prev.depth + 1 : prev.depth)];
}

/** Déplace la ligne et son contenu avant l'indice `at` (compté avant le déplacement), au niveau `depth`. */
export function moveTo(nodes: readonly TreeNode[], i: number, at: number, depth: number): Edited | null {
  const range = depthRange(nodes, i, at), end = subtreeEnd(nodes, i);
  if (!range) return null;
  const by = Math.max(range[0], Math.min(range[1], depth)) - nodes[i]!.depth;
  if (((at === i || at === end) && by === 0) || deepest(nodes, i) + by > MAX_DEPTH) return null;
  const list = copy(nodes), moved = list.splice(i, end - i), to = at > i ? at - moved.length : at;
  for (const n of moved) n.depth += by;
  list.splice(to, 0, ...moved);
  const parent = parentOf(list, to);
  if (parent >= 0) asFolder(list[parent]!); // posée dans un dossier replié : il s'ouvre
  return done(list, to);
}

/** Supprime la ligne et son contenu ; le curseur va à la ligne du dessus. */
export function remove(nodes: readonly TreeNode[], i: number): Edited {
  const list = copy(nodes);
  list.splice(i, subtreeEnd(list, i) - i);
  return done(list, Math.max(0, i - 1));
}

export function toggleOpen(nodes: readonly TreeNode[], i: number): Edited {
  const list = copy(nodes), n = list[i]!;
  if (n.open === false) delete n.open; else n.open = false;
  return done(list, i);
}

/** Dossier vide ↔ fichier. */
export function toggleKind(nodes: readonly TreeNode[], i: number): Edited | null {
  if (hasKids(nodes, i)) return null;
  const list = copy(nodes), n = list[i]!;
  n.folder = !n.folder;
  delete n.icon; delete n.open;
  return done(list, i);
}

export function setIcon(nodes: readonly TreeNode[], i: number, icon: string): Edited {
  const list = copy(nodes);
  if (icon) list[i]!.icon = icon; else delete list[i]!.icon;
  return done(list, i);
}

/** Nom tapé. Un « / » crée le dossier et passe dedans : `rtl/cache.sv` donne un dossier et son fichier. */
export function rename(nodes: readonly TreeNode[], i: number, value: string): Edited {
  const list = copy(nodes), parts = value.replace(/^[/\\]+/, "").split(/[/\\]+/);
  list[i]!.name = parts[0]!.slice(0, MAX_NAME);
  let at = i;
  for (const name of parts.slice(1)) {
    if (list.length >= MAX_NODES || list[at]!.depth >= MAX_DEPTH) break;
    asFolder(list[at]!);
    list.splice(at + 1, 0, file(list[at]!.depth + 1, name.slice(0, MAX_NAME)));
    at++;
  }
  return done(list, at);
}

interface Dir { name: string; folder: boolean; kids: Map<string, Dir> }

/** Liste de chemins (`git ls-files`, `find`) → nœuds ; `null` si le texte n'en est pas une. */
export function parsePaths(text: string): TreeNode[] | null {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.some(l => /^[\s│├└|`+]/.test(l)) || !lines.some(l => /[^/\\][/\\][^/\\]/.test(l))) return null;
  const root: Dir = { name: "", folder: true, kids: new Map() };
  for (const l of lines) {
    let d = root;
    const path = l.trim(), parts = path.split(/[/\\]+/).filter(p => p && p !== ".");
    parts.forEach((name, k) => {
      let kid = d.kids.get(name);
      if (!kid) d.kids.set(name, kid = { name, folder: false, kids: new Map() });
      if (k < parts.length - 1 || /[/\\]$/.test(path)) kid.folder = true;
      d = kid;
    });
  }
  const out: TreeNode[] = [];
  const walk = (d: Dir, depth: number) => { for (const k of d.kids.values()) { out.push({ name: k.name, depth, folder: k.folder }); walk(k, depth + 1); } };
  walk(root, 0);
  return normalize(out);
}

/** Arborescence collée : à la place de la ligne si elle est vide, sinon dans le dossier déplié ou après la ligne. */
export function paste(nodes: readonly TreeNode[], i: number, text: string): Edited | null {
  const added = parsePaths(text) ?? parseTree(text);
  if (!added.length) return null;
  const list = copy(nodes), n = list[i], empty = !!n && !n.name.trim() && !hasKids(list, i);
  const inside = !!n && !empty && isOpen(n), base = n ? n.depth + (inside ? 1 : 0) : 0;
  const at = !n ? list.length : empty ? i : inside ? i + 1 : subtreeEnd(list, i);
  list.splice(at, empty ? 1 : 0, ...added.map(a => ({ ...a, depth: a.depth + base })));
  return done(list, at);
}

/** Lignes laissées sans nom retirées (fin de la saisie) ; un dossier sans nom qui contient quelque chose reste. */
export function tidy(nodes: readonly TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!, kids = !!out[0] && out[0].depth > n.depth;
    if (n.name.trim() || kids) out.unshift({ ...n, name: n.name.trim() || "dossier" });
  }
  return normalize(out);
}
