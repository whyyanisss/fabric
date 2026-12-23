/** Appelés après chaque rendu (document modifié, chargé, annulé…) : listes et panneaux qui suivent le document. */
export const rendered = new Set<() => void>();
/** Appelés quand la page courante change (défilement). */
export const paged = new Set<() => void>();
