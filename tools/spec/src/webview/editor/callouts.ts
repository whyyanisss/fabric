import { Plugin, TextSelection, type Command } from "prosemirror-state";
import type { Node as PMNode } from "prosemirror-model";
import { schema } from "./schema.ts";

/**
 * Sortir d'un bloc de cours (définition, théorème, remarque…). Pendant l'édition, une ligne vide suit toujours un bloc
 * placé en dernier : un clic dessous, ou la flèche ↓, y mène. Restée vide, elle n'est pas enregistrée (`withoutSpare`).
 */

const N = schema.nodes;

/** Ligne vide sous un bloc de cours final, s'il n'y en a pas. */
export const withSpare = (doc: PMNode): PMNode =>
  (doc.lastChild?.type === N.callout ? doc.copy(doc.content.addToEnd(N.paragraph!.create())) : doc);

/** Document à enregistrer : sans la ligne vide laissée sous un bloc de cours final. */
export function withoutSpare(doc: PMNode): PMNode {
  const last = doc.lastChild;
  if (doc.childCount < 2 || last?.type !== N.paragraph || last.content.size || doc.child(doc.childCount - 2).type !== N.callout) return doc;
  return doc.copy(doc.content.cut(0, doc.content.size - last.nodeSize));
}

export const calloutSpare = (): Plugin => new Plugin({
  appendTransaction: (_trs, _old, state) =>
    (state.doc.lastChild?.type === N.callout ? state.tr.insert(state.doc.content.size, N.paragraph!.create()) : null)
});

/** Ctrl+Entrée, d'où que l'on soit dans le bloc : nouvelle ligne juste dessous (celle qui y est déjà, si elle est vide). */
export const leaveCallout: Command = (state, dispatch) => {
  const { $to } = state.selection;
  for (let d = $to.depth; d > 0; d--) if ($to.node(d).type === N.callout) {
    const at = $to.after(d), next = state.doc.resolve(at).nodeAfter, tr = state.tr;
    if (next?.type !== N.paragraph || next.content.size) tr.insert(at, N.paragraph!.create());
    if (dispatch) dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
    return true;
  }
  return false;
};
