import type { RtDoc } from "../../core/text/index.ts";
import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import { newId } from "../../core/model/ids.ts";
import { layoutTextObject } from "../../core/scene/scene.ts";
import { FIELDS } from "../panels/docPanel.ts";
import type { MenuItem } from "../dialogs/menu.ts";
import { currentPage, edit, flash, fonts, pointer, sel, sync } from "../app/context.ts";
import { editor } from "./text.ts";

/**
 * Champs (`{{page}}`, `{{auteur}}`…) : on peut toujours en insérer un.
 * - texte en cours d'édition : au curseur ;
 * - une zone de texte sélectionnée : à la fin de son dernier paragraphe ;
 * - sinon : nouvelle zone de texte sous la souris (ou à l'endroit du clic droit), en haut de la page à défaut.
 * Les champs personnalisés du document (meta.fields) s'ajoutent aux champs intégrés.
 */

/** Champs disponibles : intégrés, puis ceux du document. */
export function allFields(doc: SpecDocument | null): [string, string][] {
  const custom = Object.keys(doc?.meta.fields ?? {}).map((k): [string, string] => [k, `« ${k} »`]);
  return [...FIELDS, ...custom];
}

const para = (text: string): RtDoc => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

export function insertFieldAnywhere(key: string, at?: { pageId: string; x: number; y: number } | null): void {
  const token = `{{${key}}}`;
  if (editor) {
    const v = editor.view;
    v.focus();
    v.dispatch(v.state.tr.insertText(token));
    return;
  }
  if (!sync.editable || !sync.doc || !fonts) return;
  const one = sel.ids.length === 1 ? sync.doc.objects[sel.ids[0]!] : undefined;
  if (one?.type === "text" && !one.locked && !at) {
    edit(d => {
      const o = d.objects[one.id]!, content = structuredClone((o.props as { content: RtDoc }).content) as RtDoc;
      const blocks = (content.content ?? []) as { type: string; content?: { type: string; text?: string }[] }[];
      const last = [...blocks].reverse().find(b => b.type === "paragraph" || b.type === "heading");
      if (last) { last.content = [...(last.content ?? []), { type: "text", text: last.content?.length ? ` ${token}` : token }]; }
      else blocks.push({ type: "paragraph", content: [{ type: "text", text: token }] });
      o.props = { ...o.props, content: { ...content, content: blocks } };
    });
    flash(`Champ ${token} ajouté au texte.`);
    return;
  }
  const where = at ?? (pointer.inside && pointer.pageId ? { pageId: pointer.pageId, x: pointer.x, y: pointer.y } : null);
  const page = (where && sync.doc.pages.find(p => p.id === where.pageId)) || currentPage();
  if (!page) return;
  const id = newId("o"), [mt, , , ml] = page.margins;
  edit(d => {
    const o: SpecObject = { id, page: page.id, type: "text", x: where ? Math.round(where.x) : ml, y: where ? Math.round(where.y) : mt, w: 40, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { content: para(token) }, style: {} };
    o.h = layoutTextObject(o, fonts!).height;
    d.objects[id] = o;
    d.pages.find(p => p.id === page.id)!.order.push(id);
  });
  sel.select([id]);
  flash(`Champ ${token} posé : il affiche sa valeur (double-clic pour modifier le texte autour).`);
}

/** Entrées « Insérer un champ » (menus). */
export function fieldMenuItems(at?: { pageId: string; x: number; y: number } | null): MenuItem[] {
  return allFields(sync.doc).map(([k, l]) => ({ label: l, hint: `{{${k}}}`, disabled: !sync.editable, run: () => insertFieldAnywhere(k, at) }));
}
