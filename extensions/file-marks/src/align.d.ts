/** Aligne en colonnes les déclarations C++ d'une ligne ; renvoie les lignes qui changent. */
export function align(text: string, wanted?: (line: number) => boolean): { line: number; text: string }[];
export function mask(text: string): string;
