import type { SpecObject } from "../../core/model/types.ts";
import { newId } from "../../core/model/ids.ts";
import { documentMarkdown, fromMarkdown, revisionSheet } from "../../core/docs/notes.ts";
import { INLINE_MATH_PT, type RtDoc } from "../../core/text/richtext.ts";
import { layoutTextObject } from "../../core/scene/scene.ts";
import { insertPage, setupOf } from "../../core/model/pageOps.ts";
import { currentPage, edit, flash, fonts, sel, sync, workspace } from "../app/context.ts";
import { inlineTypeset } from "../services/mathLoader.ts";

/** Outils de cours : Markdown (copier / coller), fiche de révision. */

const typeset = (tex: string) => { const t = inlineTypeset(); return t ? t(tex, false, INLINE_MATH_PT) : null; };

/** Ajoute un texte (qui continue sur les pages suivantes) sous le contenu de la page donnée, ou en haut d'une page neuve. */
function addFlowText(content: RtDoc, pageId: string | null): string | null {
  if (!fonts) return null;
  const id = newId("o");
  edit(d => {
    const pg = pageId ? d.pages.find(p => p.id === pageId)! : insertPage(d, d.pages.length, currentPage() ? setupOf(currentPage()!) : undefined);
    const [mt, mr, , ml] = pg.margins;
    const bottom = pageId ? Math.max(mt, ...pg.order.map(oid => d.objects[oid]).filter(o => !!o).map(o => o!.y + o!.h + 4)) : mt;
    const o: SpecObject = { id, page: pg.id, type: "text", x: ml, y: bottom, w: Math.max(20, pg.size.w - ml - mr), h: 0, rot: 0, locked: false, hidden: false, group: null, props: { content, flow: true }, style: {} };
    o.h = layoutTextObject(o, fonts!).height;
    d.objects[id] = o;
    pg.order.push(id);
  });
  sel.select([id]);
  const o = sync.doc?.objects[id];
  if (o) requestAnimationFrame(() => workspace.scrollToPage(o.page));
  return id;
}

export async function copyMarkdown(): Promise<void> {
  if (!sync.doc) return;
  const md = documentMarkdown(sync.doc);
  try { await navigator.clipboard.writeText(md); flash("Document copié en Markdown."); }
  catch { flash("Le navigateur refuse l'accès au presse-papiers."); }
}

export async function pasteMarkdown(): Promise<void> {
  if (!sync.editable) return;
  let text = "";
  try { text = await navigator.clipboard.readText(); } catch { flash("Le navigateur refuse l'accès au presse-papiers."); return; }
  if (!text.trim()) { flash("Le presse-papiers est vide."); return; }
  const page = currentPage();
  if (addFlowText(fromMarkdown(text, typeset), page?.id ?? null)) flash(inlineTypeset() ? "Markdown collé." : "Markdown collé (les formules s'afficheront après leur premier chargement : retapez-les au besoin).");
}

export function makeRevisionSheet(): void {
  if (!sync.doc || !sync.editable) return;
  const sheet = revisionSheet(sync.doc);
  if (!sheet) { flash("Aucun bloc « À retenir », définition, théorème ou propriété à reprendre."); return; }
  if (addFlowText(sheet, null)) flash("Fiche de révision ajoutée en fin de document.");
}
