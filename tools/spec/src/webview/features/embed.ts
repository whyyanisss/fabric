import { blankTable, createTable } from "../../core/tables/tables.ts";
import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import type { Phrase } from "../../core/library/phrase.ts";
import { union } from "../../core/geometry/geometry.ts";
import { boundsOf, groupObjects } from "../../core/model/objectOps.ts";
import { SCHEMA, layoutTextFull, embedsOf, isFlow } from "../../core/text/textobject.ts";
import type { RtBlock, RtDoc } from "../../core/text/richtext.ts";
import { edit, flash, fonts, sel, sync } from "../app/context.ts";
import type { MenuItem } from "../dialogs/menu.ts";
import { withDefaults } from "./defaults.ts";
import { editingId, editor, takeSlashSpot } from "./text.ts";

/**
 * Objets ancrés dans un texte : un repère `embed` dans le texte réserve la place de l'objet, qui reste un objet
 * ordinaire (modifiable, sélectionnable). Le recalcul du document le place à l'emplacement du repère, sur la bonne
 * page : il suit le texte quand on écrit avant lui. Tout objet de la page peut l'être, sauf les fils et les textes.
 */

/** Objets ancrables et leur nom dans l'éditeur. */
const KINDS: Record<string, string> = {
  table: "Tableau", image: "Image", code: "Code", math: "Formule", caption: "Légende", shape: "Forme", block: "Bloc",
  timing: "Chronogramme", bitfield: "Champs de bits", asmpipe: "Pipeline", filetree: "Arborescence", plot: "Graphique"
};

const contentOf = (t: SpecObject): RtDoc => t.props.content as RtDoc;
const withContent = (t: SpecObject, blocks: RtBlock[]): void => { t.props = { ...t.props, content: { type: "doc", content: blocks.length ? blocks : [{ type: "paragraph" }] } }; };
const anchoredIn = (doc: SpecDocument, ref: string): SpecObject[] => Object.values(doc.objects).filter(t => t.type === "text" && embedsOf(t).some(e => e.ref === ref));

/** Retire les repères de `ref` de tous les textes ; renvoie ceux qui en avaient un. */
function release(doc: SpecDocument, ref: string): void {
  for (const t of anchoredIn(doc, ref)) withContent(t, contentOf(t).content.filter(b => !(b.type === "embed" && b.attrs.ref === ref)));
}

/** Texte de la page le plus proche de l'objet : celui qui le contient verticalement, sinon le plus près. */
function nearestText(doc: SpecDocument, o: SpecObject): SpecObject | undefined {
  const page = doc.pages.find(p => p.id === o.page);
  const texts = (page?.order ?? []).map(id => doc.objects[id]).filter((t): t is SpecObject => !!t && t.type === "text" && !t.hidden && !t.locked && t.rot === 0);
  const dist = (t: SpecObject) => (o.y >= t.y && o.y <= t.y + t.h ? 0 : Math.min(Math.abs(o.y - t.y), Math.abs(o.y - (t.y + t.h))));
  return texts.sort((a, b) => dist(a) - dist(b) || Number(isFlow(b)) - Number(isFlow(a)))[0];
}

/** Ancre `o` dans `t`, après le bloc qui couvre son ordonnée. */
function anchor(doc: SpecDocument, t: SpecObject, o: SpecObject): void {
  release(doc, o.id);
  const lines = layoutTextFull(t, fonts!).lines;
  const last = lines.filter(l => !l.ref && t.y + l.top <= o.y + 1e-6).at(-1);
  const blocks = [...contentOf(t).content], at = last ? Math.min(blocks.length, last.block + 1) : 0;
  const dx = Math.round(Math.max(0, Math.min(t.w, o.x - t.x)) * 100) / 100;
  blocks.splice(at, 0, { type: "embed", attrs: { ref: o.id, h: o.h, dx, kind: KINDS[o.type] ?? "" } });
  withContent(t, blocks);
}

/** Ancre les objets sélectionnés dans le texte de leur page. */
/** Ancre un objet de la page dans un texte (hors éditeur) : repère à la suite du bloc qui couvre l'objet. */
export function anchorObjectInText(objId: string, textId: string): void {
  edit(d => { const t = d.objects[textId], o = d.objects[objId]; if (t && o && t.type === "text") anchor(d, t, o); });
}

export function anchorSelection(): void {
  const doc = sync.doc;
  if (!doc || !fonts || !sync.editable) return;
  const objs = sel.selectedObjects().filter(o => KINDS[o.type]).sort((a, b) => a.y - b.y);
  if (!objs.length) { flash("Sélectionnez un objet (tableau, image, code, formule, schéma…) à ancrer dans le texte."); return; }
  if (objs.some(o => o.page !== objs[0]!.page || o.rot || o.locked)) { flash("Objets d'une même page, ni tournés ni verrouillés."); return; }
  if (!nearestText(doc, objs[0]!)) { flash("Aucun texte sur cette page : posez d'abord un texte (T)."); return; }
  edit(d => {
    for (const s of objs) {
      const o = d.objects[s.id]!, t = nearestText(d, o);
      if (t) anchor(d, t, o);
    }
  });
  flash(objs.length > 1 ? `${objs.length} objets ancrés dans le texte.` : "Objet ancré : il suit le texte (Détacher du texte pour le libérer).");
}

/** Détache les objets sélectionnés : ils restent où ils sont, le texte reprend leur place. */
export function detachSelection(): void {
  const doc = sync.doc;
  if (!doc || !sync.editable) return;
  const objs = sel.selectedObjects().filter(o => anchoredIn(doc, o.id).length);
  if (!objs.length) { flash("Aucun objet ancré dans la sélection."); return; }
  edit(d => { for (const o of objs) release(d, o.id); });
  flash(objs.length > 1 ? `${objs.length} objets détachés du texte.` : "Objet détaché du texte.");
}

/** Entrées du menu contextuel d'un objet : ancrer / détacher (liste vide, ou terminée par un séparateur). */
export function anchorMenuItems(ro: boolean): (MenuItem | "-")[] {
  const doc = sync.doc, objs = sel.selectedObjects();
  if (!doc) return [];
  const items: (MenuItem | "-")[] = [];
  if (objs.some(o => KINDS[o.type] && !anchoredIn(doc, o.id).length)) items.push({ label: "Ancrer dans le texte", disabled: ro, run: anchorSelection });
  if (objs.some(o => anchoredIn(doc, o.id).length)) items.push({ label: "Détacher du texte", disabled: ro, run: detachSelection });
  return items.length ? [...items, "-"] : [];
}

/**
 * Insérer ▸ Tableau dans le texte : un tableau neuf ancré dans le texte.
 * Texte en cours d'édition : repère après le bloc du curseur. Sinon (un texte sélectionné) : repère en fin de texte.
 */
export function insertTableInText(): void {
  const doc = sync.doc;
  if (!doc || !fonts || !sync.editable) return;
  const bare = takeSlashSpot();
  if (bare) {
    const o = withDefaults(createTable(bare.page, bare.x, bare.y, { ...blankTable(3, 3, bare.w), headerRows: 1 }, fonts));
    edit(d => { d.objects[o.id] = o; d.pages.find(p => p.id === o.page)!.order.push(o.id); });
    sel.select([o.id]);
    return;
  }
  const id = editingId ?? (sel.ids.length === 1 ? sel.ids[0]! : null);
  const t = id ? doc.objects[id] : undefined;
  if (!t || t.type !== "text" || t.locked) { flash("Sélectionnez un texte (ou modifiez-le) pour y ancrer un tableau."); return; }
  const tbl = withDefaults(createTable(t.page, t.x, t.y, { ...blankTable(3, 3, Math.min(t.w, 150)), headerRows: 1 }, fonts));
  if (editor && editingId === t.id) {
    put(d => { d.objects[tbl.id] = tbl; d.pages.find(p => p.id === t.page)?.order.push(tbl.id); });
    editor.insertEmbed(tbl.id, tbl.h, "Tableau");
  } else edit(d => {
    d.objects[tbl.id] = tbl;
    d.pages.find(p => p.id === t.page)?.order.push(tbl.id);
    const x = d.objects[t.id]!;
    withContent(x, [...contentOf(x).content, { type: "embed", attrs: { ref: tbl.id, h: tbl.h, dx: 0, kind: "Tableau" } }]);
  });
  flash("Tableau ancré : double-clic dessus pour le remplir, Échap pour voir le texte reprendre sa place.");
}

/** Pose des objets pendant qu'on écrit : l'éditeur reste ouvert (`edit` le fermerait). */
const put = (fn: (d: SpecDocument) => void) => { sync.update(fn, true); };

/** « / » suivi d'une phrase : ce qu'elle décrit est ancré après le paragraphe du curseur ; un schéma y reste d'un bloc. */
export function insertPhraseInText(p: Phrase): void {
  const bare = takeSlashSpot();
  if (bare) {
    let ids: string[] = [];
    edit(d => { ids = p.put(d, bare.page, bare.x, bare.y, fonts!); for (const i of ids) withDefaults(d.objects[i]!); });
    sel.select(ids);
    return;
  }
  const id = editingId, t = id ? sync.doc?.objects[id] : undefined;
  if (!t || !editor || !fonts || t.type !== "text") return;
  let ref = "", h = 0, kind = "";
  put(d => {
    // Composé sur une page vide : rien autour ne le déforme, le texte fait ensuite sa place.
    const blank = structuredClone(d), page = blank.pages.find(q => q.id === t.page)!;
    page.order = [];
    const ids = p.put(blank, t.page, t.x, page.margins[0], fonts!);
    for (const i of ids) d.objects[i] = blank.objects[i]!;
    d.pages.find(q => q.id === t.page)!.order.push(...page.order);
    const objs = ids.map(i => d.objects[i]!), solid = objs.filter(o => o.type !== "connector");
    for (const o of solid) withDefaults(o);
    if (!solid.length) return;
    ref = solid[0]!.id;
    kind = solid.length > 1 ? SCHEMA : KINDS[solid[0]!.type] ?? "";
    if (solid.length > 1) groupObjects(d, ids);
    h = solid.length > 1 ? union(solid.map(boundsOf))!.h : solid[0]!.h;
  });
  if (!ref) return;
  editor.insertEmbed(ref, Math.round(h * 1e4) / 1e4, kind);
  editor.save(); // l'objet prend sa place tout de suite
}
