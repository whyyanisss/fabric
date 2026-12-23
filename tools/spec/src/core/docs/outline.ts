import type { SpecDocument } from "../model/types.ts";
import type { headings } from "./docfields.ts";

/**
 * Lignes du plan du document. Deux choses distinctes :
 *  - replier un titre (`collapsed`) raccourcit seulement la liste ;
 *  - masquer sa section (attribut `folded` du titre) la retire de la page et de l'export.
 */

export interface OutlineRow {
  key: string; obj: string; block: number; level: number; text: string; page: number;
  /** Le titre en a d'autres sous lui, et ils sont repliés dans la liste. */
  children: boolean; collapsed: boolean;
  /** Sa section est masquée ; elle peut l'être (elle a un contenu dans son texte). */
  hides: boolean; hideable: boolean;
  /** Le titre est lui-même dans une section masquée. */
  hidden: boolean;
}

interface Block { type: string; attrs?: { level?: number } }

export function outlineRows(doc: SpecDocument, hs: ReturnType<typeof headings>, collapsed: ReadonlySet<string>): OutlineRow[] {
  const out: OutlineRow[] = [];
  let shut: number | null = null; // niveau du titre replié qui cache les lignes en cours
  // Masquage : il ne dépasse pas la zone de texte de son titre.
  const off = new Map<string, number>();
  hs.forEach((h, i) => {
    const key = `${h.obj}:${h.block}`, next = hs[i + 1];
    const by = off.get(h.obj), hidden = by !== undefined && h.level > by;
    if (!hidden) { if (h.folded) off.set(h.obj, h.level); else off.delete(h.obj); }
    if (shut !== null && h.level > shut) return;
    const children = !!next && next.level > h.level, isShut = children && collapsed.has(key);
    shut = isShut ? h.level : null;
    const after = (doc.objects[h.obj]?.props.content as { content?: Block[] } | undefined)?.content?.[h.block + 1];
    const hideable = !!after && !(after.type === "heading" && (after.attrs?.level ?? 1) <= h.level);
    out.push({ key, obj: h.obj, block: h.block, level: h.level, text: h.text, page: h.page, children, collapsed: isShut, hides: h.folded, hideable, hidden });
  });
  return out;
}
