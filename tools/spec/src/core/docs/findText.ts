import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import type { RtInline, RtText } from "../text/richtext.ts";
import { flowBreakList, isFlow } from "../text/textobject.ts";
import { contentPages } from "./docfields.ts";

/**
 * Rechercher et remplacer dans TOUT ce qui s'écrit dans un document : textes, tableaux, étiquettes de formes et de fils,
 * noms de blocs et de ports, états, code, chronogrammes, champs de bits… Un seul parcours sert à trouver et à remplacer :
 * ce qui est trouvé est exactement ce qui sera remplacé.
 */

export interface FindOptions {
  /** Respecter la casse et les accents. */
  matchCase?: boolean;
  /** Mots entiers seulement. */
  word?: boolean;
}

export interface Match {
  /** Page (indice parmi les pages de contenu) et objet qui portent le texte. */
  page: number;
  obj: Id;
  /** Rang dans l'objet : désigne l'occurrence à remplacer. */
  n: number;
  /** Où, dans l'objet : « port », « case »… Vide : son texte principal. */
  where: string;
  /** Ligne du texte autour de l'occurrence, découpée. */
  before: string;
  hit: string;
  after: string;
  /** Case du tableau. */
  cell?: { r: number; c: number };
  /** Faux : montré, mais pas remplaçable (objet verrouillé, source d'une formule). */
  replaceable: boolean;
}

interface Range { from: number; to: number }
interface Slot { where: string; cell?: { r: number; c: number }; block?: number; fixed?: boolean }
/** Reçoit chaque texte de l'objet ; renvoie les morceaux à remplacer. */
type Visit = (text: string, slot: Slot) => (Range & { text: string })[];

/** Pliage caractère par caractère : la longueur ne change pas, les positions restent celles du texte d'origine. */
const fold = (s: string): string => Array.from({ length: s.length }, (_, i) => {
  const c = s[i]!, f = c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return f.length === 1 ? f : c;
}).join("");
const WORD = /[\p{L}\p{N}_]/u;

/** Occurrences de `query` dans `text`, sans recouvrement. */
export function findRanges(text: string, query: string, o: FindOptions = {}): Range[] {
  if (!query) return [];
  const t = o.matchCase ? text : fold(text), q = o.matchCase ? query : fold(query), out: Range[] = [];
  for (let i = t.indexOf(q); i >= 0;) {
    const end = i + q.length;
    const cut = o.word && ((WORD.test(q[0]!) && WORD.test(t[i - 1] ?? " ")) || (WORD.test(q.at(-1)!) && WORD.test(t[end] ?? " ")));
    if (!cut) out.push({ from: i, to: end });
    i = t.indexOf(q, cut ? i + 1 : end);
  }
  return out;
}

const splice = (s: string, edits: (Range & { text: string })[]): string =>
  [...edits].sort((a, b) => b.from - a.from).reduce((t, e) => t.slice(0, e.from) + e.text + t.slice(e.to), s);

/** Textes d'un paragraphe : une occurrence peut être à cheval sur du gras ; le remplacement prend l'aspect de son début. */
function inline(nodes: RtInline[], visit: Visit, slot: Slot): RtInline[] {
  const whole = nodes.map(n => (n.type === "text" ? n.text : n.type === "hard_break" ? "\n" : "\uFFFC")).join("");
  const edits = visit(whole, slot);
  if (!edits.length) return nodes;
  let at = 0;
  return nodes.flatMap((n): RtInline[] => {
    const len = n.type === "text" ? n.text.length : 1, start = at;
    at += len;
    if (n.type !== "text") return [n];
    const mine = edits.filter(e => e.from < start + len && e.to > start)
      .map(e => ({ from: Math.max(0, e.from - start), to: Math.min(len, e.to - start), text: e.from >= start ? e.text : "" }));
    const text = splice(n.text, mine);
    return text ? [{ ...n, text } as RtText] : []; // un texte vide n'est pas valide
  });
}

type Node = { type: string; content?: Node[]; attrs?: Record<string, unknown> };
function rich(node: Node, visit: Visit, slot: Slot, top = true): Node {
  if (!node.content) {
    // Titre propre d'un bloc de cours sans contenu : rien d'autre à lire.
    return node;
  }
  const isInline = node.content.some(c => c.type === "text" || c.type === "hard_break" || c.type === "math");
  if (isInline) {
    const content = inline(node.content as unknown as RtInline[], visit, slot) as unknown as Node[];
    if (content === node.content as unknown) return node;
    const { content: _c, ...rest } = node;
    return content.length ? { ...rest, content } : rest;
  }
  let attrs = node.attrs;
  if (node.type === "callout" && typeof attrs?.title === "string") {
    const title = splice(attrs.title, visit(attrs.title, slot));
    if (title !== attrs.title) attrs = { ...attrs, title };
  }
  const content = node.content.map((c, i) => rich(c, visit, top ? { ...slot, block: i } : slot, false));
  return attrs === node.attrs && content.every((c, i) => c === node.content![i]) ? node : { ...node, ...(attrs ? { attrs } : {}), content };
}

/** Parcourt les textes d'un objet ; renvoie ses propriétés modifiées (les mêmes si rien n'est remplacé). */
function visitObject(o: SpecObject, visit: Visit): Record<string, unknown> {
  const p = o.props;
  const str = (v: unknown, slot: Slot) => (typeof v === "string" && v ? splice(v, visit(v, slot)) : v);
  /** Remplace les clés qui ont changé, sans en créer. */
  const keys = <T extends object>(x: T, list: [keyof T & string, string][]): T => {
    let y = x;
    for (const [k, where] of list) { const v = x[k], n = str(v, { where }); if (n !== v) y = { ...y, [k]: n }; }
    return y;
  };
  const items = <T extends object>(k: string, list: [keyof T & string, string][], more?: (x: T) => T): Record<string, unknown> => {
    const l = p[k] as T[] | undefined;
    if (!Array.isArray(l)) return p;
    const n = l.map(x => { const y = keys(x, list); return more ? more(y) : y; });
    return n.every((x, i) => x === l[i]) ? p : { ...p, [k]: n };
  };
  const doc = (k: string) => {
    const c = p[k] as Node | undefined;
    if (!c?.content) return p;
    const n = rich(c, visit, { where: "" });
    return n === c ? p : { ...p, [k]: n };
  };
  switch (o.type) {
    case "text": return doc("content");
    case "shape": return doc("label");
    case "table": {
      const cells = p.cells as { text: Node }[][];
      let changed = false;
      const next = cells.map((row, r) => row.map((cell, c) => {
        const t = rich(cell.text, visit, { where: "case", cell: { r, c } });
        if (t === cell.text) return cell;
        changed = true;
        return { ...cell, text: t };
      }));
      return changed ? { ...p, cells: next } : p;
    }
    case "block": {
      const q = keys(p, [["title", ""], ["subtitle", "sous-titre"]]), ports = q.ports as { name: string }[];
      const np = ports.map(x => { const n = str(x.name, { where: "port" }) as string; return n === x.name ? x : { ...x, name: n }; });
      return np.every((x, i) => x === ports[i]) ? q : { ...q, ports: np };
    }
    case "connector": return keys(p, [["label", "étiquette"]]);
    case "state": return keys(p, [["name", ""], ["outputs", "sorties"]]);
    case "caption": return keys(p, [["text", "légende"]]);
    case "code": case "asmpipe": return keys(p, [["source", ""]]);
    case "math": if (typeof p.tex === "string") visit(p.tex, { where: "formule", fixed: true }); return p;
    case "timing": return items<{ name: string; data?: string[] }>("signals", [["name", "signal"]], s => {
      if (!Array.isArray(s.data)) return s;
      const data = s.data.map(v => str(v, { where: "valeur" }) as string);
      return data.every((v, i) => v === s.data![i]) ? s : { ...s, data };
    });
    case "bitfield": return items<{ name: string }>("fields", [["name", "champ"]]);
    case "filetree": return items<{ name: string }>("nodes", [["name", ""]]);
    case "plot": return keys(items<{ label?: string }>("curves", [["label", "légende"]]), [["title", "titre"], ["xlabel", "axe"], ["ylabel", "axe"]]);
    default: return p;
  }
}

const around = (text: string, r: Range): Pick<Match, "before" | "hit" | "after"> => {
  const a = text.lastIndexOf("\n", r.from - 1) + 1, e = text.indexOf("\n", r.to), clean = (s: string) => s.replace(/\uFFFC/g, "…");
  const line = clean(text.slice(a, r.from)).trimStart();
  return { before: line.length > 28 ? `…${line.slice(-27)}` : line, hit: clean(text.slice(r.from, r.to)), after: clean(text.slice(r.to, e < 0 ? undefined : e)).slice(0, 80) };
};

/** Toutes les occurrences, dans l'ordre de lecture (pages, puis haut en bas, puis gauche à droite). Au plus `max`. */
export function findInDocument(doc: SpecDocument, query: string, opts: FindOptions = {}, max = 500): Match[] {
  const out: Match[] = [];
  if (!query.trim()) return out;
  contentPages(doc).forEach((p, page) => {
    const objs = p.order.map(id => doc.objects[id]!).filter(o => o && !o.hidden).sort((a, b) => a.y - b.y || a.x - b.x);
    for (const o of objs) {
      if (out.length >= max) return;
      const breaks = isFlow(o) ? flowBreakList(o) : [];
      let n = 0;
      visitObject(o, (text, slot) => {
        for (const r of findRanges(text, query, opts)) {
          const part = slot.block === undefined ? 0 : breaks.filter(b => b[1] <= slot.block!).length;
          out.push({ page: page + part, obj: o.id, n: n++, where: slot.where, ...around(text, r), ...(slot.cell ? { cell: slot.cell } : {}), replaceable: !o.locked && !slot.fixed });
        }
        return [];
      });
    }
  });
  return out.slice(0, max);
}

/**
 * Remplace les occurrences (toutes, ou celles que `only` désigne). Les objets verrouillés et les formules ne changent pas.
 * Renvoie le nombre de remplacements et les objets touchés, dont la taille est à recalculer.
 */
export function replaceInDocument(doc: SpecDocument, query: string, by: string, opts: FindOptions = {}, only?: { obj: Id; n: number }): { count: number; ids: Id[] } {
  const ids: Id[] = [];
  let count = 0;
  if (!query.trim()) return { count, ids };
  const pages = new Set(contentPages(doc).map(p => p.id));
  for (const o of Object.values(doc.objects)) {
    if (o.locked || o.hidden || !pages.has(o.page) || (only && only.obj !== o.id)) continue;
    let n = 0;
    const props = visitObject(o, (text, slot) => findRanges(text, query, opts).filter(() => {
      const k = n++, take = !slot.fixed && (!only || only.n === k);
      if (take) count++;
      return take;
    }).map(r => ({ ...r, text: by })));
    if (props !== o.props) { o.props = props; ids.push(o.id); }
  }
  return { count, ids };
}
