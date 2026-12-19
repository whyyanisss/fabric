import { fold } from "./commands.ts";

/**
 * Recherche dans le contenu des documents SPEC (`*.spec.json`), pour la commande `chercher`. Pur : le parcours des
 * dossiers est fait par l'appelant, qui donne le texte JSON de chaque fichier.
 */

/** Lignes de texte d'un document (zones de texte, cellules de tableau, titres de blocs…), dans l'ordre du fichier. */
export function textsOf(json: string): string[] {
  let doc: unknown;
  try { doc = JSON.parse(json); } catch { return []; }
  const out: string[] = [];
  /** Un nœud de paragraphe ou de titre : on recolle ses morceaux de texte. */
  const block = (n: Record<string, unknown>): string | null => {
    if (!Array.isArray(n.content)) return null;
    const parts: string[] = [];
    for (const c of n.content as Record<string, unknown>[]) {
      if (c?.type === "text" && typeof c.text === "string") parts.push(c.text);
      else if (c?.type === "math" && typeof (c.attrs as { tex?: unknown } | undefined)?.tex === "string") parts.push(`$${(c.attrs as { tex: string }).tex}$`);
      else if (c?.type === "hard_break") parts.push(" ");
      else return null;
    }
    return parts.join("");
  };
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const n = v as Record<string, unknown>;
    if ((n.type === "paragraph" || n.type === "heading" || n.type === "code_block") && Array.isArray(n.content)) {
      const t = block(n);
      if (t) out.push(t);
      return;
    }
    if (typeof n.title === "string" && n.title) out.push(n.title);
    for (const k of Object.keys(n)) if (k !== "assets") walk(n[k]);
  };
  walk(doc);
  return out;
}

/** Les lignes qui contiennent tous les mots cherchés (sans accents ni casse), au plus `max`. */
export function findIn(json: string, query: string, max = 3): string[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return textsOf(json).filter(t => { const f = fold(t); return words.every(w => f.includes(w)); }).slice(0, max);
}
