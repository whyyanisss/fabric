/**
 * Indentation d'un code en colonnes : une tabulation va au taquet suivant (comme dans un éditeur d'assembleur), elle
 * n'ajoute pas un nombre fixe d'espaces. Logique pure, partagée par la saisie et la mise en page.
 */

/** Écart entre deux taquets : 8 en assembleur (étiquette, mnémonique, opérandes), 4 ailleurs. */
export const tabWidth = (language: string): number => (language === "nasm" ? 8 : 4);

/** Espaces qui mènent de la colonne `col` au taquet suivant. */
export const toNextStop = (col: number, width: number): string => " ".repeat(width - (col % width));

/** Les tabulations d'une ligne (collée d'un autre éditeur) remplacées par les espaces jusqu'à leur taquet. */
export function expandTabs(line: string, width: number): string {
  let out = "";
  for (const c of line) out += c === "\t" ? toNextStop(out.length, width) : c;
  return out;
}

/** Remplacement de [from, to) par `text`, puis sélection [start, end). */
export interface TextEdit { from: number; to: number; text: string; start: number; end: number }

/** Tab (ou Maj+Tab avec `back`) sur la sélection [start, end). */
export function tabEdit(value: string, start: number, end: number, width: number, back: boolean): TextEdit {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const before = value.slice(lineStart, start);
  if (end > start) {
    // Une sélection n'est jamais effacée : ses lignes, même une seule, avancent ou reculent d'un taquet.
    const stop = value.indexOf("\n", end - 1);
    const to = stop < 0 ? value.length : stop;
    const text = value.slice(lineStart, to).split("\n").map(l => {
      const x = expandTabs(l, width);
      return back ? x.slice(Math.min(width, x.length - x.trimStart().length)) : x && " ".repeat(width) + x;
    }).join("\n");
    return { from: lineStart, to, text, start: lineStart, end: lineStart + text.length };
  }
  if (!back) {
    const text = toNextStop(expandTabs(before, width).length, width), at = start + text.length;
    return { from: start, to: start, text, start: at, end: at };
  }
  // Maj+Tab : revient au taquet précédent en mangeant les espaces à gauche du curseur.
  const blanks = before.length - before.trimEnd().length;
  const n = Math.min(blanks, before.length % width || width);
  return { from: start - n, to: start, text: "", start: start - n, end: start - n };
}

/** Entrée : la nouvelle ligne reprend le retrait de la ligne courante. */
export function newlineEdit(value: string, start: number, end: number): TextEdit {
  const before = value.slice(value.lastIndexOf("\n", start - 1) + 1, start);
  const text = "\n" + /^[ \t]*/.exec(before)![0];
  return { from: start, to: end, text, start: start + text.length, end: start + text.length };
}
