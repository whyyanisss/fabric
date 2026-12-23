/**
 * Ce qu'on tape dans le lanceur. Pur (ni DOM ni accès système) : testé sous Node.
 *
 *   `spec`                crée un document SPEC
 *   `spec réunion labo`   le crée sous ce nom
 *   `cours archi CM3`     nouvelle séance : « Archi 2026-12-18 CM3 » dans le dossier « Archi » (la matière), modèle « cours (séance) »
 *   `chercher mot`        cherche dans le texte de tous les documents SPEC
 *   `td archi 2`          idem avec le modèle « TD / exercices »
 *   `aide`, `ouvrir`, `dossier`
 *   `taches`              filtre jusqu'à la ligne « tâches », qui ouvre le panneau (sdk/tasks.ts)
 *   tout autre texte      filtre la liste
 */

export interface CmdTool { id: string; name: string }

export type Command =
  | { type: "none" }
  | { type: "help" }
  | { type: "open" }
  | { type: "folder" }
  | { type: "search"; query: string }
  | { type: "tool"; tool: string; name: string }
  | { type: "course"; template: "cours" | "td"; subject: string; name: string }
  | { type: "filter" };

/** Minuscules sans accents : « Modèle » et « modele » se valent. */
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Mot tapé pour un outil : `cmos-cells` → `cmos`. */
export const alias = (t: { id: string }): string => t.id.split("-")[0]!;

/** Nom d'une séance : matière en capitale, date du jour, puis l'intitulé (CM3, TD 2…). */
export function courseName(words: string[], date: string): string {
  const [subject = "", ...rest] = words;
  const s = subject.charAt(0).toUpperCase() + subject.slice(1);
  return [s, date, ...rest].filter(Boolean).join(" ");
}

export const today = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function parseCommand(line: string, tools: CmdTool[], date = today()): Command {
  const text = line.trim();
  if (!text) return { type: "none" };
  const [head = "", ...rest] = text.split(/\s+/);
  const word = fold(head);
  if ((word === "cours" || word === "td") && rest.length) return { type: "course", template: word, subject: rest[0]!.charAt(0).toUpperCase() + rest[0]!.slice(1), name: courseName(rest, date) };
  const tool = tools.find(t => alias(t) === word || t.id === word);
  if (tool) return { type: "tool", tool: tool.id, name: rest.join(" ") };
  if (word === "chercher" && rest.length) return { type: "search", query: rest.join(" ") };
  if (!rest.length && (word === "aide" || word === "?")) return { type: "help" };
  if (!rest.length && word === "ouvrir") return { type: "open" };
  if (!rest.length && word === "dossier") return { type: "folder" };
  return { type: "filter" };
}

/** Tab : complète le premier mot s'il ne désigne qu'une commande. */
export function complete(line: string, tools: CmdTool[]): string {
  if (!line || /\s/.test(line)) return line;
  const hits = [...tools.map(alias), "cours", "td", "chercher", "taches", "aide", "ouvrir", "dossier"].filter(w => w.startsWith(fold(line)));
  return hits.length === 1 ? `${hits[0]} ` : line;
}

/** Une entrée reste visible si chaque mot tapé figure dans son texte. */
export const matches = (text: string, line: string): boolean => {
  const hay = fold(text);
  return fold(line).split(/\s+/).every(w => hay.includes(w));
};
