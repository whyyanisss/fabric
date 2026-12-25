/** Où mène un pointer : « → /M1/ARCHI », les deux derniers dossiers (le chemin entier se lit au survol). */
export const leads = (p: string): string => `→ /${p.split(/[\\/]+/).filter(Boolean).slice(-2).join("/")}`;
