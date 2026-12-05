/**
 * Ce qu'on tape dans le lanceur. Pur (ni DOM ni accès système) : testé sous Node.
 *
 *   `spec`                crée un document SPEC
 *   `spec réunion labo`   le crée sous ce nom
 *   `aide`, `ouvrir`, `dossier`
 *   tout autre texte      filtre la liste
 */

export interface CmdTool { id: string; name: string }

export type Command =
  | { type: "none" }
  | { type: "help" }
  | { type: "open" }
  | { type: "folder" }
  | { type: "tool"; tool: string; name: string }
  | { type: "filter" };

/** Minuscules sans accents : « Modèle » et « modele » se valent. */
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Mot tapé pour un outil : `cmos-cells` → `cmos`. */
export const alias = (t: { id: string }): string => t.id.split("-")[0]!;

export function parseCommand(line: string, tools: CmdTool[]): Command {
  const text = line.trim();
  if (!text) return { type: "none" };
  const [head = "", ...rest] = text.split(/\s+/);
  const word = fold(head);
  const tool = tools.find(t => alias(t) === word || t.id === word);
  if (tool) return { type: "tool", tool: tool.id, name: rest.join(" ") };
  if (!rest.length && (word === "aide" || word === "?")) return { type: "help" };
  if (!rest.length && word === "ouvrir") return { type: "open" };
  if (!rest.length && word === "dossier") return { type: "folder" };
  return { type: "filter" };
}

/** Tab : complète le premier mot s'il ne désigne qu'une commande. */
export function complete(line: string, tools: CmdTool[]): string {
  if (!line || /\s/.test(line)) return line;
  const hits = [...tools.map(alias), "aide", "ouvrir", "dossier"].filter(w => w.startsWith(fold(line)));
  return hits.length === 1 ? `${hits[0]} ` : line;
}

/** Une entrée reste visible si chaque mot tapé figure dans son texte. */
export const matches = (text: string, line: string): boolean => {
  const hay = fold(text);
  return fold(line).split(/\s+/).every(w => hay.includes(w));
};
