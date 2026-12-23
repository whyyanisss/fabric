/**
 * Le modèle « Bassin » : des carpes en cases de caractères sur un papier quadrillé, le titre au centre et une carte
 * en dessous. Les caractères sont tracés (pas de police) : l'image est la même à l'écran et dans les exports.
 */

import { canvas, H, mix, tools, variant, W, type Palette } from "./paint.ts";
import type { CoverModel } from "./types.ts";

const CELL = 3.5, LENGTH = 230;
/** Caractères en traits, sur une grille de 2 × 4 : chaque liste est une ligne brisée. */
const GLYPHS: number[][][] = [
  [[1, 0, 1, 3, 2, 4], [0, 1, 2, 1]],
  [[0, 0, 2, 4], [2, 0, 0, 4]],
  [[2, 0, 0, 0, 0, 2, 2, 2, 2, 4, 0, 4]],
  [[2, 0, 0, 4], [0, 0, .2, .2], [2, 4, 1.8, 3.8]],
  [[.6, 0, .6, 4], [1.5, 0, 1.5, 4], [0, 1.3, 2, 1.3], [0, 2.7, 2, 2.7]],
  [[0, 0, 2, 0, 2, 4, 0, 4, 0, 0], [0, 2, 2, 2]],
  [[1.5, 2.6, .7, 2.6, .7, 1.4, 1.5, 1.4, 1.5, 3, 2, 3, 2, 0, 0, 0, 0, 4, 2, 4]],
  [[.2, 1.8, 1.8, 1.8, 1.8, 4, .2, 4, .2, 1.8]],
  [[1, 1, 1, 1.3], [1, 3, 1, 3.3]]
];

const n = (v: number) => Math.round(v * 100) / 100;

function glyph(k: number, cx: number, cy: number): string {
  const s = CELL * .17;
  return GLYPHS[k]!.map(line => {
    let d = "";
    for (let i = 0; i < line.length; i += 2) d += `${i ? "L" : "M"}${n(cx + (line[i]! - 1) * s)} ${n(cy + (line[i + 1]! - 2) * s)}`;
    return d;
  }).join("");
}

/** Rectangle aux coins arrondis. */
const round = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}z`;

interface Cell { x: number; y: number; fish: number; run: number; soft: boolean }

/** Tête (mm), cap de la queue, longueur et ondulation de chaque carpe, au premier tirage. */
const FIRST: [number, number, number, number, number][] = [
  [42, 62, -1.1, 118, 1], [88, 98, 1.75, 105, 2.4], [166, 205, 1.75, 122, 4.1], [112, 232, 1.5, 98, 5.3]
];

function school(seed: number, p: Palette): string {
  const { hash } = tools(seed, p), { n: draw, v: vary } = variant(seed);
  const paper = canvas();
  /* Le quadrillage, puis de petits tirets épars. */
  for (let x = 0; x <= W; x += CELL) paper.rect(mix(p.paper, p.pale, .35), x, 0, .15, H);
  for (let y = 0; y <= H; y += CELL) paper.rect(mix(p.paper, p.pale, .35), 0, y, W, .15);
  for (let k = 0; k < 190; k++) {
    const x = hash(k, 0, 110) * (W - 2), side = Math.abs(x - W / 2) / (W / 2);
    if (hash(k, 1, 110) < side) paper.rect(mix(p.paper, p.base, .7), Math.floor(x / CELL) * CELL + 1, Math.floor(hash(k, 2, 110) * H / CELL) * CELL + 1.6, 1.3, .4);
  }

  const cells = new Map<string, Cell>();
  const put = (x: number, y: number, fish: number, run: number, soft: boolean) => {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL), key = `${i},${j}`;
    if (i < 0 || j < 0 || i * CELL >= W - 1 || j * CELL >= H - 1) return;
    if (!soft || !cells.has(key)) cells.set(key, { x: i * CELL, y: j * CELL, fish, run, soft });
  };
  const fishes: [number, number, number, number, number][] = !draw ? FIRST
    : Array.from({ length: 4 }, (_, i) => [vary(10 + i, 0, 25, 185), (i + vary(20 + i, 0, .2, .8)) * 66 + 18, vary(30 + i, 0, 0, 6.3), vary(40 + i, 0, 90, 130), vary(50 + i, 0, 0, 6.3)]);
  fishes.forEach(([hx, hy, angle, size, phase], fish) => {
    const k = size / LENGTH;
    let x = hx, y = hy, a = angle, next = 0;
    /* Le corps suit la trace de la tête ; les mesures sont celles du bassin du lanceur, mises à l'échelle. */
    for (let run = 0; run <= LENGTH; run += 2) {
      a += Math.sin(run / 2 * .045 + phase) * .03;
      const dx = Math.cos(a), dy = Math.sin(a);
      x += dx * 2 * k;
      y += dy * 2 * k;
      if (run < next) continue;
      next += 4;
      const u = run / LENGTH;
      const r = (u < .12 ? 10 + u * 90 : u < .82 ? 21 * (1 - (u - .12) / .82) + 4 : 5) * k;
      for (let i = -r; i <= r; i += CELL * .5) for (let j = -r; j <= r; j += CELL * .5)
        if (i * i + j * j <= r * r) put(x + i, y + j, fish, run, false);
      if (u > .22 && u < .34) for (const side of [-1, 1]) for (let f = r; f < r + 26 * k; f += CELL * .6) {
        const back = (f - r) * .8;
        put(x - dy * side * f + dx * back, y + dx * side * f + dy * back, fish, run, true);
      }
      if (u > .84) for (const side of [-1, -.5, .5, 1]) put(x - dy * side * (u - .84) * 190 * k, y + dx * side * (u - .84) * 190 * k, fish, run, true);
    }
  });

  /* Chaque carpe a sa robe : un fond et des taches. */
  const coats = [[p.deep, p.accent], [p.light, p.base], [p.base, p.light], [p.pale, p.mid]];
  const bodies = canvas(), soft = canvas();
  let dark = "", light = "";
  for (const c of cells.values()) {
    const coat = coats[c.fish]!, i = Math.round(c.x / CELL), j = Math.round(c.y / CELL), r = hash(i, j, 111);
    const color = r > .965 ? p.accent2 : hash(Math.floor(c.run / 26), i + j & 2, 112 + c.fish) < .38 ? coat[1]! : coat[0]!;
    (c.soft ? soft : bodies).rect(mix(p.paper, color, c.soft ? .45 : .72 + r * .28), c.x + .25, c.y + .25, CELL - .35, CELL - .35);
    if (hash(i, j, 113) < (c.soft ? .5 : .9)) {
      const d = glyph(Math.floor(hash(i, j, 114) * GLYPHS.length), c.x + CELL / 2, c.y + CELL / 2);
      if (r > .55) light += d; else dark += d;
    }
  }
  const strokes = (d: string, color: string) => `<path fill="none" stroke="${color}" stroke-width=".32" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;
  return paper.svg(p.paper) + soft.svg() + bodies.svg() + strokes(dark, p.night) + strokes(light, "#ffffff");
}

export const BASSIN: CoverModel = {
  id: "bassin", label: "Bassin", palette: "encre",
  design({ title, subtitle, author, date, seed }, p) {
    const muted = mix(p.night, p.paper, .4), line = mix(p.paper, p.night, .14);
    /* Le titre se détache sur un voile ; la carte laisse deviner les carpes. */
    const veil = [0, 1, 2, 3, 4].map(i => `<ellipse cx="105" cy="127" rx="${108 - i * 9}" ry="${38 - i * 4}" fill="${p.paper}" fill-opacity=".34"/>`).join("");
    return {
      art: school(seed, p) + veil
        + `<path fill="${p.paper}" fill-opacity=".88" stroke="${line}" stroke-width=".35" d="${round(22, 147, 166, 46, 7)}"/>`
        + `<path fill="${mix(p.paper, p.night, .08)}" d="${round(167, 172, 13, 13, 3.5)}"/>`
        + `<path fill="none" stroke="${p.night}" stroke-width=".6" d="M171 181L176 176M172 176H176V180"/>`,
      lines: [
        { x: 105, y: 134, mm: 15, text: title, color: p.night, align: "center", max: 180, rows: 2, bold: true, bottom: true },
        { x: 30, y: 160, mm: 5, text: subtitle || "Sous-titre ou sujet du projet", color: muted, max: 150, rows: 1 },
        { x: 30, y: 181, mm: 3.8, text: `${author} · ${date}`, color: p.night, max: 130, rows: 1 }
      ]
    };
  }
};
