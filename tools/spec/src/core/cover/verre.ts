/**
 * « Verre » : le titre en très grand, vu à travers une goutte de verre. La déformation est géométrique (les points des
 * lettres sont déplacés) : l'image reste vectorielle, nette à l'export. Les trois copies colorées, grossies un peu
 * différemment, font les franges d'un prisme.
 */

import { H, variant, W, type Palette } from "./paint.ts";
import { SCHOOL, type CoverModel } from "./types.ts";

type Point = [number, number];

const INK = "#141414";
const n = (v: number) => Math.round(v * 100) / 100;

/** Contours M/L/C/Z absolus → suites de points rapprochés, pour que les droites aussi puissent se courber. */
export function flatten(d: string, step = 1): Point[][] {
  const toks = d.match(/[MLCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const rings: Point[][] = [];
  let ring: Point[] = [], cmd = "", i = 0;
  const num = () => Number(toks[i++]);
  const last = () => ring[ring.length - 1]!;
  const curve = (p: Point[], length: number) => {
    const count = Math.max(1, Math.ceil(length / step));
    for (let k = 1; k <= count; k++) {
      const t = k / count;
      let q = p;
      while (q.length > 1) q = q.slice(1).map((b, j) => [q[j]![0] + (b[0] - q[j]![0]) * t, q[j]![1] + (b[1] - q[j]![1]) * t] as Point);
      ring.push(q[0]!);
    }
  };
  const line = (to: Point) => curve([last(), to], Math.hypot(to[0] - last()[0], to[1] - last()[1]));
  while (i < toks.length) {
    if (/[MLCZ]/.test(toks[i]!)) cmd = toks[i++]!;
    if (cmd === "M") { ring = [[num(), num()]]; rings.push(ring); cmd = "L"; }
    else if (cmd === "L") line([num(), num()]);
    else if (cmd === "C") {
      const c: Point[] = [last(), [num(), num()], [num(), num()], [num(), num()]];
      curve(c, c.slice(1).reduce((s, p, j) => s + Math.hypot(p[0] - c[j]![0], p[1] - c[j]![1]), 0));
    } else if (cmd === "Z") { if (ring.length) line(ring[0]!); cmd = ""; }
  }
  return rings;
}

const ringsPath = (rings: Point[][], move: (p: Point) => Point) =>
  rings.map(r => `M${r.map(p => { const [x, y] = move(p); return `${n(x)} ${n(y)}`; }).join("L")}Z`).join("");

export interface Drop { x: number; y: number; r: number; a: number; b: number; twist: number }

/** Rayon de la goutte dans la direction `t` : un cercle bosselé. */
const radius = (g: Drop, t: number) => g.r * (1 + .11 * Math.cos(2 * t + g.a) + .07 * Math.cos(3 * t + g.b));

/**
 * Point vu à travers la goutte : grossi au centre (`power`), resserré près du bord, un peu tordu. Au bord et au-delà,
 * rien ne bouge : les lettres restent continues.
 */
export function refract(g: Drop, power: number): (p: Point) => Point {
  return ([x, y]) => {
    const dx = x - g.x, dy = y - g.y, t = Math.atan2(dy, dx), R = radius(g, t), s = Math.hypot(dx, dy) / R;
    if (s >= 1) return [x, y];
    const out = (1 - (1 - s) ** power) * R, turn = t + g.twist * Math.sin(Math.PI * s);
    return [g.x + Math.cos(turn) * out, g.y + Math.sin(turn) * out];
  };
}

const outlinePoints = (g: Drop, from = 0, to = Math.PI * 2, scale = 1, count = 120): string =>
  Array.from({ length: count + 1 }, (_, i) => {
    const t = from + (to - from) * i / count, R = radius(g, t) * scale;
    return `${i ? "L" : "M"}${n(g.x + Math.cos(t) * R)} ${n(g.y + Math.sin(t) * R)}`;
  }).join("");

const WIDE = 178, LEFT = 16, MIDDLE = 138;

/** Le titre coupé en lignes au plus grand corps qui tient dans la page : chaque ligne est un tracé, centré. */
function bigTitle(title: string, outline: (text: string, size: number) => string): { d: string; size: number } {
  const words = title.split(/\s+/).filter(Boolean);
  const width = (text: string) => {
    const xs = flatten(outline(text, 10), 3).flat().map(p => p[0]);
    return xs.length ? Math.max(...xs) - Math.min(...xs) : 1;
  };
  let best = { size: 0, lines: [title] };
  for (let count = 1; count <= Math.min(4, words.length); count++) {
    const target = title.length / count, lines: string[] = [];
    for (const w of words) {
      const prev = lines[lines.length - 1];
      if (prev !== undefined && (lines.length === count || prev.length + 1 + w.length / 2 <= target)) lines[lines.length - 1] = `${prev} ${w}`;
      else lines.push(w);
    }
    const size = Math.min(92, 10 * WIDE / Math.max(...lines.map(width)), 170 / (lines.length * 1.02));
    if (size > best.size) best = { size, lines };
  }
  const { size, lines } = best, step = size * 1.02;
  const d = lines.map((text, i) => {
    const rings = flatten(outline(text, size));
    const xs = rings.flat().map(p => p[0]), dx = xs.length ? (W - Math.max(...xs) - Math.min(...xs)) / 2 : LEFT;
    const y = MIDDLE - (lines.length - 1) * step / 2 + size * .34 + i * step;
    return ringsPath(rings, ([px, py]) => [px + dx, py + y]);
  }).join("");
  return { d, size };
}

export function verreArt(title: string, seed: number, p: Palette, outline?: (text: string, size: number) => string): string {
  const { v } = variant(seed);
  /* Sans contours (hors de l'éditeur), le titre reste un texte droit. */
  const big = outline ? bigTitle(title, outline) : null, flat = big?.d ?? "";
  /* La goutte suit le corps du titre : sur plusieurs lignes, elle en laisse assez à lire. */
  const fit = big ? Math.min(1, Math.max(.8, big.size * .9 / 58)) : 1;
  const drop: Drop = { x: v(1, 98, 62, 148), y: v(2, MIDDLE - 8, 112, 164), r: v(3, 58, 46, 68) * fit, a: v(4, 2.4, 0, 6.3), b: v(5, .6, 0, 6.3), twist: v(6, .28, -.45, .45) };
  const rings = flatten(flat, .8);
  const letters = (power: number, color: string, dx: number, dy: number, blur: string) => outline
    ? `<path fill="${color}" transform="translate(${dx} ${dy})" filter="url(#${blur})" d="${ringsPath(rings, refract(drop, power))}"/>`
    : "";
  const plain = outline
    ? `<path fill="${INK}" d="${flat}"/>`
    : `<text x="${W / 2}" y="${MIDDLE}" font-size="22" text-anchor="middle" fill="${INK}" font-family="IBM Plex Sans, sans-serif">${title.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</text>`;
  const shape = `${outlinePoints(drop)}Z`;
  const glow = (color: string, from: number, to: number, scale: number, width: number, opacity: number) =>
    `<path fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}" filter="url(#flou)" d="${outlinePoints(drop, from, to, scale, 60)}"/>`;
  return `<defs><clipPath id="goutte"><path d="${shape}"/></clipPath>`
    + `<filter id="net" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation=".3"/></filter>`
    + `<filter id="frange" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation=".9"/></filter>`
    + `<filter id="flou" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2"/></filter></defs>`
    + `<path fill="#efefed" d="M0 0h${W}v${H}H0z"/>${plain}`
    + `<path fill="#f5f5f3" d="${shape}"/>`
    + `<g clip-path="url(#goutte)">`
    + letters(1.34, p.accent, -1.8, -1.1, "frange")
    + letters(1.72, p.base, 1.8, 1.1, "frange")
    + letters(1.52, INK, 0, 0, "net")
    /* Les reflets du bas : chaud d'un côté, froid de l'autre. */
    + glow(p.accent, 1.5, 2.9, .9, 4.5, .95) + glow(p.accent2, .9, 1.7, .95, 2.6, .85) + glow(p.base, -.3, .8, .95, 3.2, .8)
    + glow(p.night, 2.2, 3.4, .99, 1.6, .55) + glow("#ffffff", 3.7, 4.8, .9, 3, 1)
    + `</g>`
    + `<path fill="none" stroke="${p.night}" stroke-width=".35" opacity=".45" d="${shape}"/>`;
}

export const VERRE: CoverModel = {
  id: "verre", label: "Verre", palette: "origine",
  design({ title, subtitle, author, date, seed, outline }, p) {
    return {
      art: verreArt(title, seed, p, outline),
      lines: [
        { x: 13, y: 17, mm: 4, text: SCHOOL, color: INK },
        { x: 105, y: 260, mm: 5, text: subtitle || "Sous-titre ou sujet du projet", color: INK, align: "center", max: 184, rows: 1 },
        { x: 13, y: 283, mm: 4, text: author, color: INK },
        { x: 197, y: 283, mm: 4, text: date, color: INK, align: "right" }
      ]
    };
  }
};
