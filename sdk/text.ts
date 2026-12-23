/** Comparaison de textes tapés : sans accents ni majuscules. */

/** Minuscules sans accents : « Modèle » et « modele » se valent. */
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Un mot tout en majuscules, d'au moins deux lettres : « ARCHI », « TP1 », mais ni « Cours » ni le « À » de « À rendre ». */
const isTag = (word: string): boolean => word === word.toUpperCase() && (word.match(/\p{Lu}/gu)?.length ?? 0) > 1;

/**
 * Premier mot d'un texte, qui lui sert de tag s'il est en majuscules, et la suite : « ARCHI | Exam et TD »,
 * « ARCHI : Exam et TD » et « ARCHI Exam et TD » se valent. Sans tag, la suite est le texte entier.
 */
export function splitTag(text: string): { tag: string; rest: string } {
  const m = /^([^\s|]+)\s*(?:\|\s*|[:–—-]\s+)?(.*)$/su.exec(text.trim());
  return m && isTag(m[1]!) ? { tag: m[1]!.replace(/:$/, ""), rest: m[2]! } : { tag: "", rest: text.trim() };
}
/** Ce qui réunit des textes (couleur, heures) : leur tag, sans regarder les accents ; sans tag, le texte entier. */
export const tagKey = (text: string): string => { const { tag, rest } = splitTag(text); return fold(tag || rest); };

/** Une entrée reste visible si chaque mot tapé figure dans son texte. */
export const matches = (text: string, line: string): boolean => {
  const hay = fold(text);
  return fold(line).split(/\s+/).every(w => hay.includes(w));
};
