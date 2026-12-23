import type { SpecDocument, SpecObject } from "../model/types.ts";
import { embedsOf } from "../text/textobject.ts";
import { fromMarkdown, tableToMarkdown, toMarkdown } from "../text/markdown.ts";
import { CALLOUT_KINDS, plainText, type CalloutKind, type RtBlock, type RtCallout, type RtDoc } from "../text/richtext.ts";
import { gridSpan, tableProps } from "../tables/tables.ts";
import { contentPages } from "./docfields.ts";

/** Outils de cours sur un document : Markdown, fiche de révision. Purs, testés sous Node. */

const isText = (o: SpecObject): boolean => o.type === "text" && !o.hidden && !!(o.props.content as RtDoc | undefined)?.content;

/** Objets de texte et de tableau dans l'ordre de lecture : pages, puis haut en bas, puis gauche à droite. */
function reading(doc: SpecDocument): SpecObject[] {
  return contentPages(doc).flatMap(p => p.order.map(id => doc.objects[id]!).filter(o => o && !o.hidden && (o.type === "text" || o.type === "table"))
    .sort((a, b) => a.y - b.y || a.x - b.x));
}

function tableMd(o: SpecObject): string {
  const p = tableProps(o), [top, end] = gridSpan(p), rows = p.cells.map(r => r.map(c => plainText(c.text).replace(/\n/g, " ")));
  const around = (part: string[][], wrap: string) => part.map(r => r[0]!.trim()).filter(Boolean).map(t => `${wrap}${t}${wrap}`);
  return [...around(rows.slice(0, top), "**"), tableToMarkdown(rows.slice(top, end)), ...around(rows.slice(end), "*")].join("\n\n");
}

/** Tout le texte du document en Markdown, tableaux compris (ceux qui sont ancrés dans un texte y sont à leur place). */
export function documentMarkdown(doc: SpecDocument): string {
  const anchored = new Set(Object.values(doc.objects).flatMap(t => (t.type === "text" ? embedsOf(t).map(e => e.ref) : [])));
  const resolve = (ref: string) => { const t = doc.objects[ref]; return t?.type === "table" ? tableMd(t) : null; };
  const parts: string[] = [];
  for (const o of reading(doc)) {
    if (o.type === "text") { if (isText(o)) parts.push(toMarkdown(o.props.content as RtDoc, resolve).trimEnd()); }
    else if (!anchored.has(o.id)) parts.push(tableMd(o));
  }
  return parts.filter(Boolean).join("\n\n") + "\n";
}

/** Document de texte à partir de Markdown. */
export { fromMarkdown };

/** Genres repris par la fiche de révision : ce qu'il faut savoir par cœur. */
export const REVISION_KINDS: CalloutKind[] = ["key", "definition", "theorem", "property"];

/**
 * Fiche de révision : les blocs « À retenir », définitions, théorèmes et propriétés de tous les textes, dans l'ordre,
 * regroupés sous le titre de niveau 1 ou 2 qui les précède. Null s'il n'y en a aucun.
 */
export function revisionSheet(doc: SpecDocument, title = "Fiche de révision", kinds: CalloutKind[] = REVISION_KINDS): RtDoc | null {
  const out: RtBlock[] = [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: title }] }];
  let found = 0;
  for (const o of reading(doc)) {
    if (o.type !== "text" || !isText(o)) continue;
    let pending: RtBlock | null = null;
    for (const b of (o.props.content as RtDoc).content) {
      if (b.type === "heading" && b.attrs.level <= 2) pending = b;
      else if (b.type === "callout" && kinds.includes(b.attrs.kind)) {
        if (pending) { out.push({ ...pending, attrs: { ...pending.attrs, level: 2 } } as RtBlock); pending = null; }
        out.push({ ...(b as RtCallout) });
        found++;
      }
    }
  }
  return found ? { type: "doc", content: out } : null;
}

export { CALLOUT_KINDS };
