import { blockProps } from "../../core/blocks/blocks.ts";
import { flipAnalog, turnAnalog } from "../../core/blocks/analog.ts";
import { mirrorBlock, quarterTurn } from "../../core/blocks/orient.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { uprightAnalog } from "../../core/blocks/upright.ts";
import { edit, flash, sel } from "../app/context.ts";

/** Applique à chaque bloc choisi le geste de son genre ; false si la sélection n'est pas faite que de blocs. */
function onBlocks(symbol: (o: SpecObject) => void, plain: (o: SpecObject) => void): boolean {
  const objs = sel.selectedObjects();
  if (!objs.length || !objs.every(o => o.type === "block")) return false;
  const ids = objs.filter(o => !o.locked).map(o => o.id);
  if (ids.length) edit(d => { for (const id of ids) { const o = d.objects[id]!; (blockProps(o).symbol ? symbol : plain)(o); } });
  return true;
}

/** Tourne les composants choisis pour que leurs bornes regardent leurs fils. */
export function orientSelection(): void {
  let n = 0;
  edit(d => { n = uprightAnalog(d, new Set(sel.selectedObjects().filter(o => !o.locked).map(o => o.id))); });
  flash(n ? `${n} composant${n > 1 ? "s orientés" : " orienté"} selon les fils.` : "Orientation déjà la meilleure (ou composant non câblé).");
}

export const turnSelection = () => onBlocks(turnAnalog, quarterTurn);
export const flipSelection = () => onBlocks(flipAnalog, mirrorBlock);
