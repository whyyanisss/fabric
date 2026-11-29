import type { Margins, Orientation, Page, PageSetup, PageSizeName, Size } from "./types.ts";
import { newId } from "./ids.ts";

/** Dimensions portrait des formats nommés, en mm. */
export const PAGE_SIZES: Record<Exclude<PageSizeName, "custom">, Size> = {
  A3: { w: 297, h: 420 },
  A4: { w: 210, h: 297 },
  A5: { w: 148, h: 210 },
  Letter: { w: 215.9, h: 279.4 }
};

export const DEFAULT_MARGINS: Margins = [15, 15, 15, 15];

/** Taille d'un format nommé dans l'orientation demandée. */
export function pageSize(format: Exclude<PageSizeName, "custom">, orientation: Orientation): Size {
  const s = PAGE_SIZES[format];
  return orientation === "landscape" ? { w: s.h, h: s.w } : { w: s.w, h: s.h };
}

/** Taille d'une page selon la mise en page, avec une taille explicite pour le format personnalisé. */
export function sizeFor(setup: PageSetup, custom?: Size): Size {
  if (setup.size === "custom") {
    if (!custom) throw new Error("Une page de format personnalisé exige une taille explicite.");
    return { ...custom };
  }
  return pageSize(setup.size, setup.orientation);
}

export function createPage(setup: PageSetup, name: string, custom?: Size): Page {
  return {
    id: newId("p"),
    name,
    kind: "page",
    format: setup.size,
    orientation: setup.orientation,
    size: sizeFor(setup, custom),
    margins: [...setup.margins],
    order: []
  };
}
