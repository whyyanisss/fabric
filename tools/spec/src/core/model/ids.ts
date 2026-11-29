/**
 * Identifiants stables : `<préfixe>_<10 caractères base 36>`. Indépendants des noms affichés, ils ne changent
 * jamais après la création d'un objet (renommer un objet ne casse donc aucune connexion).
 */
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

export function newId(prefix: string): string {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${s}`;
}

export const ID_PATTERN = /^[a-z][a-z0-9]*_[a-z0-9]+$/;
