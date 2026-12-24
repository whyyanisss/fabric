/** Dossiers de cours que le menu « / » parcourt (Fabric seulement : desktop/courseFiles.ts les lit). */

export type Kind = "dir" | "pdf" | "image" | "code";
export interface Entry { kind: Kind; name: string; path: string; /** Dossier qui le porte, relatif à celui qu'on parcourt. */ where: string; /** Le dossier de la matière du document. */ own?: boolean }
/** Page dont le texte contient les mots tapés. */
export interface PageHit { file: Entry; page: number; line: string }

export interface Files {
  /** Les pointers, celui de la matière du document d'abord. */
  roots(): Promise<Entry[]>;
  list(dir: string): Promise<Entry[]>;
  /** Fichiers du dossier (et de ses sous-dossiers) par leur nom, pages par leur texte. */
  find(dir: string, query: string): Promise<{ files: Entry[]; pages: PageHit[] }>;
  book(path: string): Promise<{ pages: number; ratio: number }>;
  /** Pages d'un PDF qui contiennent les mots tapés, dans l'ordre. */
  matching(path: string, query: string): Promise<number[]>;
  /** Vignette d'une page, d'une image ou du début d'un code. */
  preview(entry: Entry, page: number, width: number, stop?: AbortSignal): Promise<HTMLElement>;
  /** Importe à l'endroit du curseur : un fichier entier, ou ces pages. */
  bring(entry: Entry, pages: number[] | null): void;
}

/** « 5-7, 12 » : ces pages, dans l'ordre écrit ; null si ce n'est pas une suite de numéros. */
export function readPages(text: string, last: number): number[] | null {
  if (!/^[\d\s,;-]*\d[\d\s,;-]*$/.test(text)) return null;
  const out = new Set<number>();
  for (const m of text.matchAll(/(\d+)(?:\s*-\s*(\d*))?/g)) {
    // « 5- » : la fin de l'intervalle n'est pas encore tapée.
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a, way = a <= b ? 1 : -1;
    if (a > last && b > last) continue;
    for (let n = Math.min(a, last); way > 0 ? n <= Math.min(b, last) : n >= b; n += way) if (n >= 1) out.add(n);
  }
  return [...out];
}

/** « 5–7, 12 » : l'inverse, pour le dire. */
export function sayPages(pages: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length;) {
    let j = i;
    while (pages[j + 1] === pages[j]! + 1) j++;
    out.push(j > i + 1 ? `${pages[i]}–${pages[j]}` : pages.slice(i, j + 1).join(", "));
    i = j + 1;
  }
  return out.join(", ");
}
