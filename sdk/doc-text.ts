import { fold } from "./text.ts";

/**
 * Le texte lisible d'un document, quel que soit son outil : pour y chercher (lanceur, Ctrl+K) et pour comparer deux
 * versions (versions-view.ts). Pur : la lecture des fichiers est faite par l'appelant.
 */

/** Lignes de texte d'un document (zones de texte, cellules de tableau, titres de blocs…), dans l'ordre du fichier. */
export function textsOf(json: string): string[] {
  let doc: unknown;
  try { doc = JSON.parse(json); } catch { return []; }
  const out: string[] = [];
  /** Un nœud de paragraphe ou de titre : on recolle ses morceaux de texte. */
  const block = (n: Record<string, unknown>): string | null => {
    if (!Array.isArray(n.content)) return null;
    const parts: string[] = [];
    for (const c of n.content as Record<string, unknown>[]) {
      if (c?.type === "text" && typeof c.text === "string") parts.push(c.text);
      else if (c?.type === "math" && typeof (c.attrs as { tex?: unknown } | undefined)?.tex === "string") parts.push(`$${(c.attrs as { tex: string }).tex}$`);
      else if (c?.type === "hard_break") parts.push(" ");
      else return null;
    }
    return parts.join("");
  };
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const n = v as Record<string, unknown>;
    if ((n.type === "paragraph" || n.type === "heading" || n.type === "code_block") && Array.isArray(n.content)) {
      const t = block(n);
      if (t) out.push(t);
      return;
    }
    if (typeof n.title === "string" && n.title) out.push(n.title);
    for (const k of Object.keys(n)) if (k !== "assets") walk(n[k]);
  };
  walk(doc);
  return out;
}

interface CellText { name?: string; schematic?: { devices?: { name: string; kind: string; w: number; l: number }[]; pins?: { name: string; kind: string }[] } }

/** Lignes d'une cellule CMOS : son nom, ses transistors et ses ports. */
function cellLines(json: string): string[] {
  let c: CellText;
  try { c = JSON.parse(json) as CellText; } catch { return []; }
  return [
    ...(c.name ? [`Cellule ${c.name}`] : []),
    ...(c.schematic?.devices ?? []).map(d => `${d.name} ${d.kind} ${d.w}/${d.l}`),
    ...(c.schematic?.pins ?? []).map(p => `${p.kind} ${p.name}`)
  ];
}

/** Lignes lisibles d'un document ; null si ce type de fichier n'en a pas. */
export function readable(file: string, text: string): string[] | null {
  const f = file.toLowerCase();
  if (f.endsWith(".spec.json")) return textsOf(text);
  if (f.endsWith(".cell.json")) return cellLines(text);
  if (/\.(asm|s|v|sv|vh|svh|txt|md|cir|spice)$/.test(f)) return text.split(/\r?\n/).map(l => l.trimEnd());
  return null;
}

/** Ce que contient un document, en quelques mots (« 3 pages, 42 objets »). */
export function facts(file: string, text: string): string {
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
  const f = file.toLowerCase();
  try {
    if (f.endsWith(".spec.json")) {
      const d = JSON.parse(text) as { pages?: unknown[]; objects?: object };
      return `${n(d.pages?.length ?? 0, "page")}, ${n(Object.keys(d.objects ?? {}).length, "objet")}`;
    }
    if (f.endsWith(".cell.json")) {
      const c = JSON.parse(text) as { schematic?: { devices?: unknown[]; wires?: unknown[] }; layout?: { shapes?: unknown[] } };
      return `${n(c.schematic?.devices?.length ?? 0, "transistor")}, ${n(c.schematic?.wires?.length ?? 0, "fil")}, ${n(c.layout?.shapes?.length ?? 0, "forme")}`;
    }
  } catch { return "contenu illisible"; }
  return n(text.trim() ? text.trimEnd().split("\n").length : 0, "ligne");
}

export interface DiffLine { kind: "same" | "add" | "del"; text: string }

/** Différence ligne à ligne de `a` vers `b` (plus longue sous-suite commune, après retrait du début et de la fin communs). */
export function diffLines(a: string[], b: string[]): DiffLine[] {
  // Un simple réalignement des colonnes n'est pas un changement : les espaces ne comptent pas.
  const bare = (l: string) => l.trim().replace(/\s+/g, " "), p = a.map(bare), q = b.map(bare);
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && p[head] === q[head]) head++;
  while (tail < a.length - head && tail < b.length - head && p[a.length - 1 - tail] === q[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail), u = p.slice(head), v = q.slice(head);
  const same = (l: string[]): DiffLine[] => l.map(text => ({ kind: "same", text }));
  const middle: DiffLine[] = [];
  if (x.length * y.length > 4_000_000) {
    // Trop long pour être comparé finement : tout l'ancien, puis tout le nouveau.
    middle.push(...x.map(text => ({ kind: "del" as const, text })), ...y.map(text => ({ kind: "add" as const, text })));
  } else {
    const w = y.length + 1, len = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--)
      len[i * w + j] = u[i] === v[j] ? len[(i + 1) * w + j + 1]! + 1 : Math.max(len[(i + 1) * w + j]!, len[i * w + j + 1]!);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && u[i] === v[j]) { middle.push({ kind: "same", text: x[i]! }); i++; j++; }
      else if (i < x.length && (j >= y.length || len[(i + 1) * w + j]! >= len[i * w + j + 1]!)) middle.push({ kind: "del", text: x[i++]! });
      else middle.push({ kind: "add", text: y[j++]! });
    }
  }
  return [...same(a.slice(0, head)), ...middle, ...same(tail ? a.slice(-tail) : [])];
}

/** Les lignes qui contiennent tous les mots cherchés (sans accents ni casse), au plus `max`. */
export const findIn = (json: string, query: string, max = 3): string[] => findLines(textsOf(json), query, max);

export function findLines(lines: string[], query: string, max = 3): string[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: string[] = [];
  for (const t of lines) {
    const f = fold(t);
    if (words.every(w => f.includes(w)) && out.push(t.trim()) >= max) break;
  }
  return out;
}
