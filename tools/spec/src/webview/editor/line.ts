import { TextSelection, type Command } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

/** Débuts de ligne d'un paragraphe, en décalages : 0, puis chaque retour à la ligne tel qu'on le voit. */
export function lineStarts(size: number, at: (offset: number) => { left: number; top: number; bottom: number }): number[] {
  const starts = [0];
  let { left, bottom } = at(0);
  for (let i = 1; i <= size; i++) {
    const c = at(i);
    // On revient vers la gauche, ou l'on passe sous la ligne (lignes vides). Après un exposant, on redescend sans changer de ligne.
    const next = c.left < left - 1 || c.top >= bottom - 1;
    if (next) starts.push(i);
    left = c.left;
    bottom = next ? c.bottom : Math.max(bottom, c.bottom);
  }
  return starts;
}

export const startOfLine = (starts: number[], offset: number) => starts.filter(s => s <= offset).at(-1) ?? 0;
/** Fin de la ligne : le début de la suivante, ou la fin du paragraphe. Une sélection qui finit là y reste. */
export const endOfLine = (starts: number[], size: number, offset: number, stay: boolean) => starts.find(s => s > 0 && (stay ? s >= offset : s > offset)) ?? size;

function startsIn(view: EditorView, start: number, size: number): number[] {
  return lineStarts(size, i => view.coordsAtPos(start + i, 1));
}

/** Ctrl+L : la ligne du curseur, puis une ligne de plus à chaque appui. */
export const selectLine: Command = (state, dispatch, view) => {
  const { $from, $to, from, to, empty } = state.selection;
  if (!view || !$from.parent.isTextblock || !$to.parent.isTextblock) return false;
  const head = startsIn(view, $from.start(), $from.parent.content.size);
  const tail = $from.sameParent($to) ? head : startsIn(view, $to.start(), $to.parent.content.size);
  const size = $to.parent.content.size, a = $from.start() + startOfLine(head, $from.parentOffset);
  let b = $to.start() + endOfLine(tail, size, $to.parentOffset, !empty);
  if (a === from && b === to) {
    if ($to.parentOffset < size) b = $to.start() + endOfLine(tail, size, $to.parentOffset, false);
    else {
      const next = TextSelection.findFrom(state.doc.resolve($to.after()), 1, true)?.$from;
      if (next) b = next.start() + endOfLine(startsIn(view, next.start(), next.parent.content.size), next.parent.content.size, 0, false);
    }
  }
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, a, b)));
  return true;
};

/** La même chose dans un champ de texte brut (code, notes). */
export function selectPlainLine(t: HTMLTextAreaElement): void {
  const v = t.value, a = v.lastIndexOf("\n", t.selectionStart - 1) + 1;
  // Une sélection qui finit déjà après un saut de ligne prend la ligne suivante.
  const i = v.indexOf("\n", t.selectionEnd);
  t.setSelectionRange(t.selectionStart === 0 ? 0 : a, i < 0 ? v.length : i + 1);
}
