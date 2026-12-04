import type { Page, SpecDocument, SpecObject } from "../../core/model/types.ts";
import type { Box } from "../../core/geometry/geometry.ts";
import { boxOf } from "../../core/model/objectOps.ts";

/**
 * Place un objet généré (tableau…) sous une zone de la page : aligné sur son bord gauche, à la première place libre
 * sous les objets déjà posés là ; en haut de la page s'il ne tient plus en bas. Modifie `o.x` et `o.y`.
 */
export function placeBelow(doc: SpecDocument, page: Page, box: Box, o: SpecObject): void {
  const [mt, mr, mb, ml] = page.margins;
  o.x = Math.max(ml, Math.min(box.x, page.size.w - mr - o.w));
  const others = page.order.map(id => doc.objects[id]).filter((x): x is SpecObject => !!x && !x.hidden && x.id !== o.id).map(boxOf);
  let y = box.y + box.h + 8;
  for (let moved = true; moved;) {
    moved = false;
    for (const b of others) if (b.x < o.x + o.w && b.x + b.w > o.x && b.y < y + o.h + 6 && b.y + b.h + 6 > y) { y = b.y + b.h + 6; moved = true; }
  }
  o.y = y + o.h <= page.size.h - mb ? y : mt;
}
