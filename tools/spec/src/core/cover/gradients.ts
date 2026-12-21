/** Les modèles en dégradés : halos de pixels, mosaïque, faisceaux et barres (le bassin a son fichier). */

import { BASSIN } from "./bassin.ts";
import { canvas, H, mix, tools, variant, W } from "./paint.ts";
import { texts, type CoverModel } from "./types.ts";

/** Barre verticale en dégradé : les tranches voisines de même teinte sont réunies (moins de joints au rendu). */
function bar(c: ReturnType<typeof canvas>, x: number, w: number, color: (y: number) => string | null): void {
  const STEP = 2.4;
  let from = 0, current = color(0);
  for (let y = STEP; y < H + STEP; y += STEP) {
    const next = y < H ? color(y) : null;
    if (next === current && y < H) continue;
    /* Chaque rectangle déborde sous le suivant : aucun interstice. */
    if (current) c.rect(current, x, from, w, Math.min(H, y + .6) - from);
    from = y;
    current = next;
  }
}

/** Case de 1/20 de page, jointive. */
const CELL = W / 20;

export const GRADIENT_MODELS: CoverModel[] = [
  {
    id: "halo", label: "Halo", palette: "foret",
    design(info, p) {
      const { seed } = info;
      const { hash } = tools(seed, p), c = canvas();
      const { n: draw, v: vary } = variant(seed);
      const glows: [number, number, number][] = !draw ? [[126, 88, 70], [46, 162, 40]]
        : Array.from({ length: 1 + Math.floor(vary(1, 0, 1, 4)) }, (_, i) =>
          [vary(10 + i, 0, 25, 185), vary(20 + i, 0, 40, 165), i ? vary(30 + i, 0, 26, 56) : vary(30, 0, 58, 92)]);
      const ramp = [p.pale, p.light, p.base, mix(p.base, p.mid, .6), p.mid, mix(p.mid, p.deep, .6), p.deep];
      c.cells(CELL, (x, y) => {
        const cx = x + CELL / 2, cy = y + CELL / 2;
        const near = Math.max(...glows.map(([gx, gy, r]) => 1 - Math.hypot(cx - gx, cy - gy) / r));
        const v = near + (hash(x, y, 91) - .5) * .42;
        if (v > .04) return ramp[Math.min(ramp.length - 1, Math.floor(v * 1.25 * ramp.length))]!;
        return hash(x, y, 92) < .07 ? mix(p.paper, p.light, .4 + hash(x, y, 93) * .6) : null;
      }, 0, 2 * CELL, W, 19 * CELL, 1.008);
      return {
        art: c.svg(p.paper),
        lines: texts(info, { head: p.deep, ink: p.deep, title: 244, sub: 256, foot: 274, mm: 13 })
      };
    }
  },
  {
    id: "mosaique", label: "Mosaïque", palette: "foret",
    design(info, p) {
      const { seed } = info;
      const { hash, noise } = tools(seed, p), c = canvas(), END = 182;
      const stops = [p.night, p.night, p.deep, p.mid, p.base, p.light, p.pale];
      const { v: vary } = variant(seed);
      const tilt = vary(1, 0, -.45, .45), wave = vary(2, 0, .05, .2), turns = vary(3, 0, .6, 2.2), phase = vary(4, 0, 0, 6.3);
      c.cells(CELL, (x, y) => {
        const t = y / END + tilt * (x / W - .5) + wave * Math.sin(x / W * turns * 6.3 + phase) + (noise(x / 24, y / 30, 94) - .5) * .2 + (hash(x, y, 95) - .5) * .13;
        /* Le bas se défait case par case avant le papier. */
        if (t > .8 && hash(x, y, 96) < (t - .8) * 4.2) return null;
        const at = Math.min(stops.length - 1.001, Math.max(0, t * (stops.length - 1) * 1.04)), i = Math.floor(at);
        /* Un peu de grain d'une case à l'autre, sur une échelle limitée de teintes. */
        return mix(stops[i]!, stops[i + 1]!, Math.round((at - i + (hash(x, y, 97) - .5) * .5) * 8) / 8);
      }, 0, 0, W, END, 1.008);
      return {
        art: c.svg(p.paper),
        lines: texts(info, { head: p.paper, ink: p.deep, title: 242, sub: 255, foot: 274, mm: 16 })
      };
    }
  },
  {
    id: "faisceaux", label: "Faisceaux", palette: "foret",
    design(info, p) {
      const { seed } = info;
      const { hash } = tools(seed, p), c = canvas();
      const { v: vary } = variant(seed);
      const count = Math.round(vary(1, 20, 12, 30)), BAR = W / count;
      /* La bande descend ou remonte ; le bas gauche, où est le texte, reste sombre. */
      const falls = vary(2, 1, 0, 1) > .4;
      const from = falls ? vary(3, 18, 0, 50) : vary(3, 0, 110, 150), drop = falls ? vary(4, 218.5, 150, 270) : -vary(4, 0, 60, 110);
      const wide = vary(5, 1, .6, 1.5);
      const ground = mix(p.mid, p.night, .5), bright = mix(p.pale, p.light, .25);
      for (let i = 0; i < count; i++) {
        const centre = from + drop * i / (count - 1) + (hash(i, 0, 98) - .5) * 22, spread = (46 + hash(i, 1, 98) * 22) * wide;
        bar(c, i * BAR, i < count - 1 ? BAR + .3 : BAR, y => {
          const d = (y - centre) / (y < centre ? spread * 1.25 : spread);
          return mix(ground, bright, Math.round(Math.exp(-d * d) * 40) / 40);
        });
      }
      /* Grain : des points clairs et sombres, posés par-dessus. */
      const light = canvas(), shade = canvas();
      for (let k = 0; k < 7000; k++)
        (k % 2 ? light : shade).rect(k % 2 ? "#ffffff" : "#000000", hash(k, 0, 99) * (W - .5), hash(k, 1, 99) * (H - .5), .45, .45);
      return {
        art: `${c.svg(ground)}<g fill-opacity=".14">${light.svg()}${shade.svg()}</g>`,
        lines: texts(info, { head: p.paper, ink: p.paper, title: 242, sub: 254, foot: 272, mm: 12, max: 112, date: 72 })
      };
    }
  },
  {
    id: "barres", label: "Barres", palette: "brume",
    design(info, p) {
      const { seed } = info;
      const { hash, noise } = tools(seed, p), c = canvas();
      const { v: vary } = variant(seed);
      const count = Math.round(vary(1, 32, 20, 48)), BAR = W / count;
      const start = vary(2, 232, 205, 240), rise = vary(3, 114.7, -30, 150), wave = vary(4, 0, 0, 28), turns = vary(5, 1, .7, 2.4), phase = vary(6, 0, 0, 6.3);
      for (let i = 0; i < count; i++) {
        /* La crête suit une courbe de gauche à droite. */
        const u = i / (count - 1);
        const centre = start - rise * u + wave * Math.sin(u * turns * 6.3 + phase) + (noise(u * 8, 0, 100) - .5) * 50 + (hash(i, 0, 101) - .5) * 10;
        bar(c, i * BAR, BAR - .35, y => {
          const d = (y - centre) / (y < centre ? 44 : 27);
          const v = Math.exp(-d * d) + (y > centre ? .28 * Math.max(0, 1 - (y - centre) / 80) : 0);
          const t = Math.round(Math.min(1, v) * 32) / 32;
          return t > 0 ? mix(p.paper, p.base, t) : null;
        });
      }
      return {
        art: c.svg(p.paper),
        lines: texts(info, { head: p.night, ink: p.night, title: 74, sub: 87, foot: 272, mm: 13, max: 132 })
      };
    }
  },
  BASSIN
];
