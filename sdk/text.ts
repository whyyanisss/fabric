/** Comparaison de textes tapés : sans accents ni majuscules. */

/** Minuscules sans accents : « Modèle » et « modele » se valent. */
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Une entrée reste visible si chaque mot tapé figure dans son texte. */
export const matches = (text: string, line: string): boolean => {
  const hay = fold(text);
  return fold(line).split(/\s+/).every(w => hay.includes(w));
};
