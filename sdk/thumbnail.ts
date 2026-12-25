import { readable } from "./doc-text.ts";
import { platform } from "./platform/index.ts";
import type { ToolManifest } from "./registry.ts";
import { appRoot } from "./root.ts";
import { matches } from "./text.ts";

/**
 * Aperçu d'un document pour Ctrl+K. Un outil qui sait dessiner les siens (« thumbnail » dans tool.json) construit
 * `thumbnail.js`, chargé au premier aperçu : une image (`thumbnail`), ou les teintes de son code (`segments`). Sinon on
 * montre le texte du fichier.
 */

/** `note` : ce qu'on voit, en deux ou trois mots (« page 2 / 5 »). */
export interface Thumbnail { svg: string; note: string }
/** Morceau d'une ligne de code ; `kind` choisit sa teinte (`.k-…` dans palette.ts). */
export interface Segment { text: string; kind: string }
interface Drawer {
  thumbnail?(file: string, text: string, query: string, mark: string, page?: number): Promise<Thumbnail | null>;
  segments?(line: string): Segment[];
}

export type Preview = { kind: "image"; url: string; note: string } | { kind: "text"; lines: { parts: Segment[]; hit: boolean }[]; note: string };

const LINES = 60;
const drawers = new Map<string, Promise<Drawer>>();
function drawer(tool: ToolManifest): Promise<Drawer> {
  let d = drawers.get(tool.id);
  if (!d) {
    const url = new URL(`tools/${tool.id}/thumbnail.js`, appRoot()).href;
    drawers.set(tool.id, d = import(url) as Promise<Drawer>);
    d.catch(() => drawers.delete(tool.id));
  }
  return d;
}

/** Extrait du texte : depuis le début, ou un peu avant la première ligne qui contient les mots cherchés. */
export function excerpt(lines: string[], query: string, max = LINES): { text: string; hit: boolean }[] {
  const hit = (l: string) => !!query && matches(l, query);
  const first = lines.findIndex(hit), from = first < 8 ? 0 : first - 4;
  return lines.slice(from, from + max).map(text => ({ text, hit: hit(text) }));
}

/** Aperçu de `file` ; null si rien ne peut être montré. `page` : celle à montrer (à partir de 1). L'appelant libère l'adresse d'une image. */
export async function preview(tool: ToolManifest, file: string, query: string, mark: string, page = 0): Promise<Preview | null> {
  const text = tool.viewer ? "" : await platform.fs.readText(file);
  const own = tool.thumbnail ? await drawer(tool) : {};
  if (own.thumbnail) {
    const t = await own.thumbnail(file, text, query, mark, page);
    return t && { kind: "image", url: URL.createObjectURL(new Blob([t.svg], { type: "image/svg+xml" })), note: t.note };
  }
  const lines = readable(file, text);
  while (lines?.length && !lines.at(-1)!.trim()) lines.pop();
  if (!lines?.length) return null;
  return { kind: "text", lines: excerpt(lines, query).map(l => ({ parts: own.segments?.(l.text) ?? [{ text: l.text, kind: "" }], hit: l.hit })), note: `${lines.length} ligne${lines.length > 1 ? "s" : ""}` };
}
