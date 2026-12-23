import { parseCell } from "../core/cell.ts";
import { schematicSvg } from "../core/schematicSvg.ts";
import type { Thumbnail } from "../../../../sdk/thumbnail.ts";

/** Aperçu d'une cellule dans Ctrl+K : son schéma. */
export async function thumbnail(_file: string, text: string): Promise<Thumbnail | null> {
  const { schematic, name } = parseCell(text), n = schematic.devices.length;
  if (!n && !schematic.pins.length) return null;
  return { svg: schematicSvg(schematic, name), note: `${n} transistor${n > 1 ? "s" : ""}` };
}
