/** Peinture des pages de garde : palettes, hasard reproductible et cases regroupées par couleur. */

export const W = 210, H = 297;

/** Rôles des couleurs : chaque modèle les utilise, la palette choisie les fixe. Du clair au sombre : paper → night. */
export interface Palette {
  id: string; label: string;
  paper: string; pale: string; light: string; base: string; mid: string; deep: string; night: string;
  /** Touches vives, et le fond presque noir de « Pipeline ». */
  accent: string; accent2: string; warm: string; glow: string; dark: string;
}

export const PALETTES: Palette[] = [
  { id: "origine", label: "Origine", paper: "#f6f3ec", pale: "#c9d2f0", light: "#7b8fe0", base: "#4667d2", mid: "#3b55ad", deep: "#333f7a", night: "#2b2f45", accent: "#f7c63c", accent2: "#e2543b", warm: "#ef8a3c", glow: "#fbe86a", dark: "#101012" },
  { id: "ardoise", label: "Ardoise", paper: "#f3f4f2", pale: "#dde3ea", light: "#a9b6c6", base: "#6b7f99", mid: "#46597a", deep: "#1f3248", night: "#14202e", accent: "#8fa3bb", accent2: "#e8603c", warm: "#b7bec8", glow: "#f1f4f7", dark: "#131a24" },
  { id: "graphite", label: "Graphite", paper: "#f2f1ee", pale: "#ececec", light: "#bdbdbd", base: "#8a8a8a", mid: "#5f5f5f", deep: "#2b2b2b", night: "#161616", accent: "#a6a6a6", accent2: "#d9482b", warm: "#c6c6c6", glow: "#f5f5f5", dark: "#141414" },
  { id: "foret", label: "Forêt", paper: "#f5f5f3", pale: "#b4d9bb", light: "#74ba82", base: "#2f9e50", mid: "#1d7a70", deep: "#234a80", night: "#131720", accent: "#b9d86a", accent2: "#234a80", warm: "#5fb8a0", glow: "#e6f4c8", dark: "#10251a" },
  { id: "brume", label: "Brume", paper: "#eae7d6", pale: "#d0dfda", light: "#b4ceda", base: "#9cbfe2", mid: "#6f97c4", deep: "#3f6690", night: "#2b3f4a", accent: "#e8c98a", accent2: "#d97c66", warm: "#e0a878", glow: "#f8efd2", dark: "#1c2a33" },
  { id: "encre", label: "Encre", paper: "#fbfbfa", pale: "#d4d4d2", light: "#b4b4b8", base: "#8c8c93", mid: "#6f7a78", deep: "#6b6246", night: "#17171a", accent: "#9a8550", accent2: "#3f8a80", warm: "#b59a5a", glow: "#eeeeec", dark: "#101012" },
  { id: "braise", label: "Braise", paper: "#f3f3f3", pale: "#bcd0f5", light: "#f7a495", base: "#ff6a3d", mid: "#ff4200", deep: "#b02c10", night: "#2a1712", accent: "#ffc24a", accent2: "#3a5bbf", warm: "#ff8a3c", glow: "#ffe1c4", dark: "#1a0f0c" }
];

export const paletteOf = (id: string): Palette => PALETTES.find(p => p.id === id) ?? PALETTES[0]!;

/** Couleur entre `a` et `b` (t de 0 à 1). */
export function mix(a: string, b: string, t: number): string {
  const k = Math.min(1, Math.max(0, t));
  return `#${[1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("")}`;
}

export type Noise = (x: number, y: number, k: number) => number;

export function tools(seed: number, p: Palette) {
  const hash: Noise = (x, y, k) => { const v = Math.sin(x * 127.1 + y * 311.7 + k * 74.7 + seed * 12.9898) * 43758.5453; return v - Math.floor(v); };
  const noise: Noise = (x, y, k) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, f = (t: number) => t * t * (3 - 2 * t);
    const a = hash(i, j, k) + (hash(i + 1, j, k) - hash(i, j, k)) * f(u), b = hash(i, j + 1, k) + (hash(i + 1, j + 1, k) - hash(i, j + 1, k)) * f(u);
    return a + (b - a) * f(v);
  };
  /* Coup de pinceau en diagonale : allongé selon u, serré selon v. */
  const brush: Noise = (x, y, k) => {
    const u = x * .83 - y * .56, v = x * .56 + y * .83;
    return noise(u / 17, v / 3.6, k) * .7 + noise(u / 5, v / 1.8, k + 1) * .3;
  };
  const sky = (x: number, y: number, k: number) => (brush(x, y, k + 4) > .66 ? p.accent : brush(x, y, k) > .66 ? p.night : p.base);
  return { hash, noise, brush, sky };
}

/** Cases et rectangles regroupés en un seul tracé par couleur : l'image reste légère malgré des milliers de formes. */
export function canvas() {
  const byColor = new Map<string, string>();
  const n = (v: number) => String(Math.round(v * 100) / 100);
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    byColor.set(color, `${byColor.get(color) ?? ""}M${n(x)} ${n(y)}h${n(w)}v${n(h)}h-${n(w)}z`);
  };
  return {
    rect,
    /** `fill` : part de la case peinte (le reste fait le joint). */
    cells(size: number, color: (x: number, y: number) => string | null, x0 = 0, y0 = 0, x1 = W, y1 = H, fill = .89): void {
      for (let x = x0; x < x1 - .01; x += size) for (let y = y0; y < y1 - .01; y += size) {
        const c = color(x, y);
        if (c) rect(c, x, y, size * fill, size * fill);
      }
    },
    svg(background?: string): string {
      return (background ? `<path fill="${background}" d="M0 0h${W}v${H}H0z"/>` : "")
        + [...byColor].map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join("");
    }
  };
}

/**
 * « Autre tirage » : `n` compte les tirages demandés (graine + 31 à chaque fois). `v` donne la valeur d'origine au
 * premier, puis une valeur au hasard entre `min` et `max` : la composition change, et plus seulement le grain.
 */
export function variant(seed: number) {
  const n = Math.max(0, Math.round((seed - 12) / 31));
  const rnd = (i: number) => { const x = Math.sin(i * 91.7 + n * 47.3) * 43758.5453; return x - Math.floor(x); };
  const v = (i: number, first: number, min: number, max: number) => (n ? min + rnd(i) * (max - min) : first);
  return { n, rnd, v };
}
