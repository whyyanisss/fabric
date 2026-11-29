/**
 * Occasions de coupure de ligne entre deux caractères non blancs.
 *
 * Ces règles sont CALIBRÉES sur le navigateur de VS Code (Chromium, moteur ICU, `white-space: pre-wrap`,
 * `line-break: auto`, `hyphens: none`), et non sur la norme UAX #14 brute : une implémentation stricte de
 * UAX #14 diverge de Chromium sur ~10 % des lignes d'un texte technique (barres obliques, traits d'union,
 * guillemets…), alors que ces règles reproduisent ses coupures. Elles sont vérifiées par `__fuzz` dans le banc
 * d'essai et par les tests unitaires ; toute modification doit repasser ces deux contrôles.
 *
 * Les espaces (U+0020) sont traités à part : une coupure est TOUJOURS possible après une suite d'espaces.
 * Le texte d'un écrit technique en langues latines est couvert ; les écritures CJK et thaï ne le sont pas.
 */

/** Après ces caractères, coupure possible (sauf devant une ponctuation fermante). */
const BREAK_AFTER = new Set(["-", "?", "–", "—", "…", "​", " "]);

/** Jamais de coupure devant ces caractères (ponctuation fermante, finale). */
const NO_BREAK_BEFORE = new Set([")", "]", "}", ".", ",", ";", ":", "!", "?", "…", "»", "”", "’", '"', "'"]);

/** Ouvrants après lesquels on ne coupe pas, même devant un tiret cadratin. */
const OPENERS = new Set(["(", "[", "{", "«", "“", "‘"]);

const ALNUM = /[\p{L}\p{N}]/u;
const DIGIT = /\p{N}/u;

/**
 * Coupure possible entre `a` et `b` (deux caractères non blancs consécutifs) ? `before` est le caractère qui
 * précède `a` (ou "" en début de texte), utile pour le signe moins d'un nombre négatif (« x -1 », « x=-1 »).
 */
export function canBreak(before: string, a: string, b: string): boolean {
  if (NO_BREAK_BEFORE.has(b)) return false;
  // Tiret cadratin : coupure avant lui, sauf après un ouvrant ou un autre tiret cadratin.
  if (b === "—") return !OPENERS.has(a) && a !== "—";
  if (!BREAK_AFTER.has(a)) return false;
  if (a === "—" && b === "-") return false;
  // Signe moins d'un nombre : « -1 » reste collé si le tiret n'est pas précédé d'une lettre ou d'un chiffre.
  if (a === "-" && DIGIT.test(b) && !ALNUM.test(before)) return false;
  return true;
}
