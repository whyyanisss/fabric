import { props, sync } from "../app/context.ts";
import { closeBitInline } from "./bitfield.ts";
import { closeInline } from "./inline.ts";
import { commitMath } from "./mathEdit.ts";
import { codeEditor, editor } from "./text.ts";

/**
 * Enregistrement automatique : seulement les éditeurs qui restent ouverts. Un petit champ (nom, dimension) n'est pas
 * validé à moitié tapé ; il l'est par Ctrl+S ou en le quittant.
 */
export function commitTyping(): void {
  if (sync.editable) { codeEditor?.save(); editor?.save(); }
  sync.flush();
}

/**
 * Enregistrement pendant une saisie : ce qui est en train d'être écrit (texte, cellule, code, formule, champ du
 * panneau, nom sur le dessin) entre dans le document sans qu'il faille d'abord en sortir. Les éditeurs restent ouverts,
 * sauf les petits champs posés sur le dessin, qui sont validés.
 */
export function commitPending(): void {
  if (sync.editable) {
    closeInline(true);
    closeBitInline(true);
    props.commit();
    codeEditor?.save();
    editor?.save();
    commitMath();
  }
  sync.flush();
}
