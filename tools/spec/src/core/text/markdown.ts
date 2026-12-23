import { CALLOUT_KINDS, type CalloutKind, type RtBlock, type RtDoc, type RtInline, type RtInnerBlock, type RtListItem, type RtMark, type RtMathRender, type RtText } from "./richtext.ts";
import { CALLOUT_STYLE } from "./styles.ts";

/**
 * Markdown ⇄ texte riche. Sous-ensemble : titres (# à ###), paragraphes, listes à puces et numérotées (imbriquées),
 * blocs de code ```lang, **gras**, *italique*, `code`, ~~barré~~, ==surligné==, $formule$, <u> <sup> <sub>, et les
 * blocs de cours en `:::genre titre` … `:::` (les citations `>` deviennent des remarques).
 */

/* ---------- Texte riche → Markdown ---------- */

const MARK_WRAP: Record<string, [string, string]> = {
  strong: ["**", "**"], em: ["*", "*"], code: ["`", "`"], strike: ["~~", "~~"], highlight: ["==", "=="],
  underline: ["<u>", "</u>"], sup: ["<sup>", "</sup>"], sub: ["<sub>", "</sub>"]
};
const ORDER = ["underline", "strike", "highlight", "sup", "sub", "strong", "em", "code"];

function inlines(c: RtInline[] | undefined): string {
  return (c ?? []).map(n => {
    if (n.type === "hard_break") return "  \n";
    if (n.type === "math") return `$${n.attrs.tex}$`;
    let s = n.text.replace(/\t/g, "\u2003"); // une tabulation en tête ferait un bloc de code
    // Des mots à l'aspect d'un titre : en gras, Markdown n'a pas de taille de texte.
    const marks = [...new Set((n.marks ?? []).map(m => (m.type === "title" && m.attrs?.level ? "strong" : m.type)))].filter(t => MARK_WRAP[t]).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    // Les espaces en bordure sortent de la marque (« ** gras** » ne s'écrit pas).
    const lead = /^\s*/.exec(s)![0], trail = /\s*$/.exec(s.slice(lead.length))![0], core = s.slice(lead.length, s.length - trail.length);
    if (!core) return s;
    s = core;
    for (const t of marks) s = `${MARK_WRAP[t]![0]}${s}${MARK_WRAP[t]![1]}`;
    const href = (n.marks ?? []).find(m => m.type === "link")?.attrs?.href;
    if (href) s = `[${s}](${href})`;
    return lead + s + trail;
  }).join("");
}

/** `resolve` : Markdown d'un objet ancré dans le texte (tableau…), null pour l'omettre. */
export function toMarkdown(doc: RtDoc, resolve?: (ref: string) => string | null): string {
  const out: string[] = [];
  const block = (b: RtBlock, indent: string): string[] => {
    switch (b.type) {
      case "paragraph": return [indent + inlines(b.content)];
      case "heading": return [`${"#".repeat(b.attrs.level)} ${inlines(b.content)}`];
      case "code_block": return ["```" + (b.attrs?.language ?? ""), ...(b.content ?? []).map(t => t.text).join("").split("\n"), "```"];
      case "bullet_list":
      case "ordered_list":
        return b.content.flatMap((li, i) => item(li, indent, b.type === "ordered_list" ? `${(b.attrs?.order ?? 1) + i}. ` : "- "));
      case "callout": return [`::: ${b.attrs.kind}${b.attrs.title ? ` ${b.attrs.title}` : ""}`, ...b.content.flatMap((x, i) => [...(i ? [""] : []), ...block(x, "")]), ":::"];
      case "rule": return ["---"];
      case "embed": { const m = resolve?.(b.attrs.ref); return m ? m.split("\n") : []; }
    }
  };
  const item = (li: RtListItem, indent: string, marker0: string): string[] => {
    const marker = typeof li.attrs?.checked === "boolean" ? `${marker0}[${li.attrs.checked ? "x" : " "}] ` : marker0;
    const pad = indent + " ".repeat(marker.length);
    return li.content.flatMap((b, i) => {
      const lines = block(b, "");
      return b.type === "bullet_list" || b.type === "ordered_list"
        ? lines.map(l => pad + l)
        : lines.map((l, j) => (i === 0 && j === 0 ? indent + marker + l : pad + l));
    });
  };
  doc.content.forEach(b => {
    const lines = block(b, "");
    if (lines.length) out.push(lines.join("\n"));
  });
  return out.join("\n\n") + "\n";
}

/** Tableau → Markdown (GFM) : première ligne en en-tête. */
export function tableToMarkdown(rows: string[][]): string {
  if (!rows.length) return "";
  const cols = Math.max(...rows.map(r => r.length)), cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const line = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => cell(r[i] ?? "")).join(" | ")} |`;
  return [line(rows[0]!), `| ${Array(cols).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

/* ---------- Markdown → texte riche ---------- */

const INLINE = /\*\*(.+?)\*\*|\*(?![\s*])(.+?)(?<![\s*])\*|`([^`]+)`|~~(.+?)~~|==(.+?)==|\$([^$\s](?:[^$]*[^$\s])?)\$|<u>(.+?)<\/u>|<sup>(.+?)<\/sup>|<sub>(.+?)<\/sub>|\[([^\]]+)\]\(([^)\s]+)\)/g;
const KIND_OF: [number, RtMark["type"]][] = [[1, "strong"], [2, "em"], [3, "code"], [4, "strike"], [5, "highlight"], [7, "underline"], [8, "sup"], [9, "sub"]];

function parseInline(s: string, marks: RtMark[], typeset?: (tex: string) => RtMathRender | null): RtInline[] {
  const out: RtInline[] = [], re = new RegExp(INLINE.source, "g");
  const text = (t: string, m: RtMark[]) => { if (t) out.push({ type: "text", text: t, ...(m.length ? { marks: m } : {}) } as RtText); };
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    text(s.slice(last, m.index), marks);
    last = m.index + m[0].length;
    if (m[10] !== undefined) { out.push(...parseInline(m[10]!, [...marks, { type: "link", attrs: { href: m[11]! } }], typeset)); continue; }
    if (m[6] !== undefined) {
      const render = typeset?.(m[6]);
      out.push({ type: "math", attrs: { tex: m[6], ...(render ? { render } : {}) }, ...(marks.length ? { marks } : {}) });
      continue;
    }
    const [i, type] = KIND_OF.find(([k]) => m![k] !== undefined)!;
    if (type === "code") text(m[i]!, [...marks, { type }]);
    else out.push(...parseInline(m[i]!, [...marks, { type }], typeset));
  }
  text(s.slice(last), marks);
  return out;
}

const para = (s: string, typeset?: (tex: string) => RtMathRender | null): RtInnerBlock => {
  const content = parseInline(s, [], typeset);
  return { type: "paragraph", ...(content.length ? { content } : {}) };
};

const kindOf = (s: string): CalloutKind | null => (CALLOUT_KINDS as readonly string[]).includes(s) ? (s as CalloutKind) : null;

/**
 * Markdown → texte riche. `typeset` : compose les formules `$…$` (sans lui, elles restent affichées comme leur code).
 * Ne lève jamais d'erreur : ce qui n'est pas reconnu devient du texte.
 */
export function fromMarkdown(md: string, typeset?: (tex: string) => RtMathRender | null): RtDoc {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: RtBlock[] = [];
  let i = 0;

  /** Blocs d'une suite de lignes (sans les blocs de cours, qui ne s'imbriquent pas). */
  const parse = (ls: string[], top: boolean): RtBlock[] => {
    const res: RtBlock[] = [];
    let k = 0;
    const indentOf = (l: string) => /^ */.exec(l)![0].length;
    while (k < ls.length) {
      const l = ls[k]!;
      if (!l.trim()) { k++; continue; }
      const fence = /^```\s*(\S*)\s*$/.exec(l);
      if (fence) {
        const body: string[] = [];
        for (k++; k < ls.length && !/^```\s*$/.test(ls[k]!); k++) body.push(ls[k]!);
        k++;
        res.push({ type: "code_block", ...(fence[1] ? { attrs: { language: fence[1] } } : {}), ...(body.length ? { content: [{ type: "text", text: body.join("\n") }] } : {}) });
        continue;
      }
      const box = top ? /^:::\s*(\S+)\s*(.*)$/.exec(l) : null;
      if (box && kindOf(box[1]!)) {
        const body: string[] = [];
        for (k++; k < ls.length && !/^:::\s*$/.test(ls[k]!); k++) body.push(ls[k]!);
        k++;
        const inner = parse(body, false).filter((b): b is RtInnerBlock => b.type !== "callout" && b.type !== "embed");
        res.push({ type: "callout", attrs: { kind: kindOf(box[1]!)!, ...(box[2]!.trim() ? { title: box[2]!.trim() } : {}) }, content: inner.length ? inner : [para("")] });
        continue;
      }
      const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
      if (h) { res.push({ type: "heading", attrs: { level: Math.min(4, h[1]!.length) as 1 | 2 | 3 | 4 }, content: parseInline(h[2]!, [], typeset) }); k++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { res.push({ type: "rule" }); k++; continue; }
      const quote = /^>\s?(.*)$/.exec(l);
      if (quote && top) {
        const body: string[] = [];
        for (; k < ls.length && /^>/.test(ls[k]!); k++) body.push(ls[k]!.replace(/^>\s?/, ""));
        const inner = parse(body, false).filter((b): b is RtInnerBlock => b.type !== "callout" && b.type !== "embed");
        res.push({ type: "callout", attrs: { kind: "remark" }, content: inner.length ? inner : [para("")] });
        continue;
      }
      const li = /^(\s*)([-*+]|\d{1,3}\.)\s+(.*)$/.exec(l);
      if (li) {
        const base = li[1]!.length, ordered = /\d/.test(li[2]!), items: RtListItem[] = [];
        while (k < ls.length) {
          const m = /^(\s*)([-*+]|\d{1,3}\.)\s+(.*)$/.exec(ls[k]!);
          if (!m || m[1]!.length !== base || /\d/.test(m[2]!) !== ordered) break;
          const sub: string[] = [];
          k++;
          while (k < ls.length && ls[k]!.trim() && indentOf(ls[k]!) > base) sub.push(ls[k++]!);
          const nested = sub.length ? parse(sub.map(s => s.slice(Math.min(indentOf(s), base + 2))), false) : [];
          const box = /^\[([ xX])\]\s+(.*)$/.exec(m[3]!);
          items.push({ type: "list_item", ...(box ? { attrs: { checked: box[1] !== " " } } : {}), content: [para(box ? box[2]! : m[3]!, typeset), ...nested.filter((b): b is RtInnerBlock => b.type !== "callout" && b.type !== "embed")] });
        }
        res.push(ordered ? { type: "ordered_list", ...(/^\d+/.exec(li[2]!)![0] !== "1" ? { attrs: { order: Number(/^\d+/.exec(li[2]!)![0]) } } : {}), content: items } : { type: "bullet_list", content: items });
        continue;
      }
      // Paragraphe : lignes jusqu'à une ligne vide ou un autre bloc ; une fin de ligne à deux espaces est un saut forcé.
      const para_: string[] = [];
      while (k < ls.length && ls[k]!.trim() && !/^(```|#{1,6}\s|>|\s*([-*+]|\d{1,3}\.)\s|:::)/.test(ls[k]!)) para_.push(ls[k++]!);
      if (!para_.length) { para_.push(ls[k++]!); }
      const nodes: RtInline[] = [];
      para_.forEach((p, j) => {
        const hard = / {2,}$/.test(p) && j < para_.length - 1;
        nodes.push(...parseInline(p.trim(), [], typeset));
        if (j < para_.length - 1) nodes.push(hard ? { type: "hard_break" } : { type: "text", text: " " });
      });
      res.push({ type: "paragraph", ...(nodes.length ? { content: nodes } : {}) });
    }
    return res;
  };

  void i;
  blocks.push(...parse(lines, true));
  return { type: "doc", content: blocks.length ? blocks : [{ type: "paragraph" }] };
}

/** Nom affiché d'un genre de bloc de cours (liste des Fiches de révision, menus). */
export const calloutLabel = (k: CalloutKind): string => CALLOUT_STYLE[k].label;
