import { fold } from "./text.ts";

/** Fin d'un chemin, « M1 / Cours » ; « M1 » seul si le dernier dossier répète le nom affiché. */
export function tail(p: string, name = ""): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  const same = parts.length > 2 && fold(parts.at(-1)!) === fold(name);
  return (same ? parts.slice(-2, -1) : parts.slice(-2)).join(" / ");
}
