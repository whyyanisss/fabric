/**
 * Résultats gardés d'un affichage à l'autre. Lire une annonce (compétences, contrat, expérience…) coûte environ une
 * milliseconde : sans cela, un simple changement de statut relisait toutes les offres et figeait la fenêtre.
 */

/**
 * `compute(o)`, refait seulement si un des champs qu'il lit a changé. Les offres sont modifiées sur place : c'est la
 * valeur des champs qui est comparée, pas l'objet. Le résultat est partagé entre les appels : ne pas le modifier.
 */
export function perObject<O extends object, T>(fields: readonly (keyof O)[], compute: (o: O) => T): (o: O) => T {
  const kept = new WeakMap<O, { read: unknown[]; value: T }>();
  return o => {
    const last = kept.get(o);
    if (last && fields.every((f, i) => o[f] === last.read[i])) return last.value;
    const value = compute(o);
    kept.set(o, { read: fields.map(f => o[f]), value });
    return value;
  };
}

/** `compute(text)` pour des textes courts et souvent répétés (villes, entreprises). */
export function perText<T>(compute: (text: string) => T): (text: string) => T {
  const kept = new Map<string, T>();
  return text => {
    if (kept.has(text)) return kept.get(text)!;
    if (kept.size >= 5000) kept.clear();
    const value = compute(text);
    kept.set(text, value);
    return value;
  };
}
