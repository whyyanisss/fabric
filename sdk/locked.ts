/**
 * Lire un fichier partagé, le changer et le réécrire : une seule fenêtre à la fois. Sans cela, deux fenêtres qui
 * changent la liste au même moment partent de la même version, et la première perd son changement.
 */
export async function locked<T>(name: string, run: () => Promise<T>): Promise<T> {
  // Absent d'une page servie sans HTTPS ailleurs que sur cette machine : on fait sans.
  return navigator.locks ? await navigator.locks.request(`fabric:${name}`, run) : run();
}

/** Relit, applique `change`, réécrit si quelque chose a changé ; renvoie ce qui est maintenant sur le disque. */
export function rewrite<T>(name: string, read: () => Promise<T>, change: (current: T) => T, save: (next: T) => Promise<void>): Promise<T> {
  return locked(name, async () => {
    const current = await read(), next = change(current);
    if (next !== current) await save(next);
    return next;
  });
}
