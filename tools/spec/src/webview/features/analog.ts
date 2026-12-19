import { blockProps } from "../../core/blocks/blocks.ts";
import { flipAnalog, turnAnalog } from "../../core/blocks/analog.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { edit, sel } from "../app/context.ts";

/** Applique `change` aux composants choisis ; false si la sélection n'est pas faite que de composants. */
function onComponents(change: (o: SpecObject) => void): boolean {
  const objs = sel.selectedObjects();
  if (!objs.length || !objs.every(o => o.type === "block" && !!blockProps(o).symbol)) return false;
  const ids = objs.filter(o => !o.locked).map(o => o.id);
  if (ids.length) edit(d => { for (const id of ids) change(d.objects[id]!); });
  return true;
}

export const turnSelection = () => onComponents(turnAnalog);
export const flipSelection = () => onComponents(flipAnalog);
