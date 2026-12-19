import type { Asset, Id, SpecDocument, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import { insertPage, setupOf } from "../model/pageOps.ts";
import { createImage } from "../images/image.ts";
import { layoutTextObject } from "../scene/scene.ts";
import { PT_MM } from "../text/styles.ts";
import type { FontSet } from "../text/fonts.ts";

/**
 * Pages de garde : une peinture en pixels (image SVG, verrouillée) et des zones de texte ordinaires, modifiables comme
 * toutes les autres. Les modèles sont dessinés sur une A4 (210 × 297 mm) puis mis à l'échelle de la page.
 */

export interface CoverInfo { title: string; author: string; date: string; seed: number }

interface Line {
  /** Point de départ (ou milieu, ou fin, selon `align`) de la première ligne de base, en mm. */
  x: number; y: number;
  /** Corps en mm. */
  mm: number;
  text: string;
  color?: string;
  align?: "left" | "center" | "right";
  /** Texte vertical, lu de bas en haut. */
  up?: boolean;
  /** Largeur maximale (mm) ; le corps est réduit pour tenir en `rows` lignes. */
  max?: number;
  rows?: number;
}

interface Design { art: string; lines: Line[] }

const W = 210, H = 297;
const BLUE = "#4667d2", NAVY = "#2b2f45", YELLOW = "#f7c63c", RED = "#e2543b", CREAM = "#fbe86a", PAPER = "#f6f3ec";
const INK = "#141414", SOFT = "#55534f";
const SCHOOL = "Master SESI — Sorbonne Université";

/* ---------- Peinture ---------- */

type Noise = (x: number, y: number, k: number) => number;

function tools(seed: number) {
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
  const sky = (x: number, y: number, k: number) => (brush(x, y, k + 4) > .66 ? YELLOW : brush(x, y, k) > .66 ? NAVY : BLUE);
  return { hash, noise, brush, sky };
}

/** Cases carrées regroupées en un seul tracé par couleur : l'image reste légère malgré des milliers de cases. */
function canvas() {
  const byColor = new Map<string, string>();
  const n = (v: number) => String(Math.round(v * 100) / 100);
  return {
    cells(size: number, color: (x: number, y: number) => string | null, x0 = 0, y0 = 0, x1 = W, y1 = H): void {
      const s = n(size * .89);
      for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) {
        const c = color(x, y);
        if (c) byColor.set(c, `${byColor.get(c) ?? ""}M${n(x)} ${n(y)}h${s}v${s}h-${s}z`);
      }
    },
    svg(background?: string): string {
      return (background ? `<path fill="${background}" d="M0 0h${W}v${H}H0z"/>` : "")
        + [...byColor].map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join("");
    }
  };
}

/* ---------- Modèles ---------- */

export interface CoverModel { id: string; label: string; design(info: CoverInfo): Design }

export const COVER_MODELS: CoverModel[] = [
  {
    id: "ciel", label: "Ciel",
    design({ title, author, date, seed }) {
      const { hash, noise, brush } = tools(seed), c = canvas(), TOP = 62, BOTTOM = 188;
      c.cells(1.4, (x, y) => {
        const edge = BOTTOM - 22 + noise(x / 9, 0, 7) * 17 + noise(x / 2.6, y / 9, 8) * 9;
        if (y > edge || (y > edge - 6 && hash(x, y, 9) < .12) || y < TOP + noise(x / 6, 0, 10) * 7 - 1) return null;
        const d = Math.hypot(x - 158, y - 98) + (noise(x / 3, y / 3, 11) - .5) * 4;
        if (d < 8) return RED;
        if (d < 10.5) return CREAM;
        if (d < 14) return hash(x, y, 12) < .8 ? YELLOW : BLUE;
        const warm = Math.max(0, 1 - Math.hypot((x - 70) / 75, (y - 150) / 46));
        const night = Math.max(0, 1 - Math.hypot((x - 205) / 70, (y - 175) / 60), 1 - Math.hypot((x - 10) / 62, (y - 68) / 48));
        if (brush(x, y, 3) + warm * .5 > .7) return brush(x, y, 5) + warm * .34 > .86 ? RED : YELLOW;
        return brush(x, y, 1) + night * .42 > .71 ? NAVY : BLUE;
      }, 0, TOP, W, BOTTOM);
      return {
        art: c.svg(),
        lines: [
          { x: 13, y: 31, mm: 14, text: title, max: 122, rows: 2 },
          { x: 146, y: 19, mm: 3.2, text: "TYPE DE DOCUMENT\nET SUJET" },
          { x: 197, y: 43, mm: 2.6, text: "Sous-titre ou mots-clés,\nsur deux lignes.", color: SOFT, align: "right" },
          { x: 13, y: 218, mm: 6.4, text: "Résumé en quelques lignes : ce qui a été\nconstruit, comment, et comment le tout\na été vérifié." },
          { x: 13, y: 274, mm: 3, text: `${author}\n${SCHOOL}` },
          { x: 197, y: 274, mm: 3, text: `Version 1\n${date}`, align: "right" }
        ]
      };
    }
  },
  {
    id: "colonne", label: "Colonne",
    design({ title, author, date, seed }) {
      const { noise, sky } = tools(seed), c = canvas();
      c.cells(1.6, (x, y) => x < 132 + noise(0, y / 9, 3) * 14 + noise(x / 4, y / 3, 4) * 9 ? (Math.hypot(x - 60, y - 66) < 17 ? RED : sky(x, y, 1)) : null, 0, 0, 160);
      return {
        art: c.svg(PAPER),
        lines: [
          { x: 178, y: 284, mm: 13, text: title, up: true, max: 236, rows: 2 },
          { x: 198, y: 16, mm: 3, text: `${author}\n${date}`, align: "right" }
        ]
      };
    }
  },
  {
    id: "pipeline", label: "Pipeline",
    design({ title, author, date, seed }) {
      const { noise } = tools(seed), c = canvas();
      const colors = [BLUE, "#7b8fe0", YELLOW, "#ef8a3c", RED];
      for (let row = 0; row < 7; row++) colors.forEach((color, s) => {
        const x0 = 14 + (row + s) * 16.5, y0 = 78 + row * 25;
        c.cells(1.5, (x, y) => (x < W - 6 && noise(x / 2.5, y / 2.5, 31 + row) < 1.02 - row * .085 ? color : null), x0, y0, x0 + 15, y0 + 21);
      });
      return {
        art: c.svg("#101012"),
        lines: [
          { x: 14, y: 34, mm: 14, text: title, color: PAPER, max: 182, rows: 2 },
          ...["IFC", "DEC", "EXE", "MEM", "WBK"].map((text, s) => ({ x: 14 + s * 16.5, y: 74, mm: 3.4, text, color: PAPER })),
          { x: 14, y: 281, mm: 3.4, text: `${author} — ${SCHOOL} — ${date}`, color: "#8d8b86" }
        ]
      };
    }
  },
  {
    id: "maree", label: "Marée",
    design({ title, author, date, seed }) {
      const { hash, noise, sky } = tools(seed), c = canvas();
      c.cells(2, (x, y) => {
        const d = (y - 95) / 150 + (noise(x / 16, y / 16, 41) - .5) * .9;
        return d > hash(x, y, 42) ? (Math.hypot(x - 150, y - 222) < 19 ? RED : sky(x, y, 40)) : null;
      }, 0, 70, W, 282);
      return {
        art: c.svg(PAPER),
        lines: [
          { x: 105, y: 44, mm: 14, text: title, align: "center", max: 180, rows: 2 },
          { x: 105, y: 291, mm: 2.8, text: `${author} — ${SCHOOL} — ${date}`, align: "center" }
        ]
      };
    }
  },
  {
    id: "modules", label: "Modules",
    design({ title, author, date, seed }) {
      const { brush, sky } = tools(seed), c = canvas();
      /* Grille de carrés de 35 mm ; la même peinture passe de l'un à l'autre. */
      ["..ab..", "a...b.", "bb.a.r", ".abbb.", "a..r.a"].forEach((row, j) => [...row].forEach((m, i) => {
        if (m === ".") return;
        const x0 = i * 35, y0 = 100 + j * 35;
        c.cells(1.75, (x, y) => (m === "r" ? (brush(x, y, 61) > .6 ? YELLOW : RED) : sky(x, y, m === "a" ? 62 : 70)), x0, y0, x0 + 35, y0 + 35);
      }));
      return {
        art: c.svg(PAPER),
        lines: [
          { x: 12, y: 32, mm: 17, text: title, max: 186, rows: 2 },
          { x: 198, y: 80, mm: 4.4, text: `${author}\n${date}`, align: "right" }
        ]
      };
    }
  },
  {
    id: "fil", label: "Fil",
    design({ title, author, date, seed }) {
      const { noise, brush } = tools(seed), c = canvas();
      c.cells(1.5, (x, y) => {
        const mid = 160 + Math.sin(x / 34 + .6) * 52 - x * .18, half = 13 + noise(x / 26, 0, 81) * 22;
        if (Math.abs(y - mid) + (brush(x, y, 82) - .5) * 30 >= half) return null;
        return brush(x, y, 84) > .64 ? RED : brush(x, y, 86) > .52 ? YELLOW : brush(x, y, 88) > .65 ? NAVY : BLUE;
      });
      return {
        art: c.svg(PAPER),
        lines: [
          { x: 16, y: 35, mm: 13, text: title, max: 130, rows: 2 },
          { x: 194, y: 262, mm: 4.4, text: `${author}\n${SCHOOL}\n${date}`, align: "right" }
        ]
      };
    }
  }
];

const model = (id: string): CoverModel => {
  const m = COVER_MODELS.find(x => x.id === id);
  if (!m) throw new Error(`page de garde inconnue : ${id}`);
  return m;
};

const svgDoc = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${body}</svg>`;

/** La peinture seule (l'image rangée à côté du document). */
export const coverArt = (id: string, info: CoverInfo): string => svgDoc(model(id).design(info).art);

/** Aperçu pour le choix du modèle : la peinture et ses textes. */
export function coverPreview(id: string, info: CoverInfo): string {
  const d = model(id).design(info);
  const esc = (t: string) => t.replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);
  const texts = d.lines.map(l => {
    /* Les titres bornés passent à la ligne comme sur la page (largeur d'un caractère : environ .53 corps). */
    let rows = l.text.split("\n"), mm = l.mm;
    if (l.max) for (;; mm *= .93) {
      const room = l.max / (mm * .53);
      rows = l.text.split(" ").reduce<string[]>((r, w) => (r.length && `${r[r.length - 1]} ${w}`.length <= room ? [...r.slice(0, -1), `${r[r.length - 1]} ${w}`] : [...r, w]), []);
      if (rows.length <= l.rows! || mm <= 5) break;
    }
    const anchor = l.align === "center" ? "middle" : l.align === "right" ? "end" : "start";
    return `<text font-size="${mm.toFixed(2)}" fill="${l.color ?? INK}" text-anchor="${anchor}" transform="translate(${l.x} ${l.y})${l.up ? " rotate(-90)" : ""}">${rows.map((r, i) => `<tspan x="0" y="${(i * mm * 1.45).toFixed(2)}">${esc(r)}</tspan>`).join("")}</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="IBM Plex Sans, sans-serif">${d.art}${texts}</svg>`;
}

/** Zone de texte dont la première ligne de base tombe au point demandé. */
function textObject(page: Id, l: Line, kx: number, ky: number, fonts: FontSet): SpecObject {
  const k = Math.min(kx, ky);
  let mm = l.mm * k;
  const align = l.align ?? "left";
  const X = l.x * kx, Y = l.y * ky;
  /* Une largeur généreuse évite tout retour à la ligne non voulu ; les titres, eux, sont bornés. */
  const rows = l.text.split("\n");
  /* La zone ne déborde jamais de la page. */
  const room = align === "center" ? 2 * Math.min(X, W * kx - X) : align === "right" ? X : W * kx - X;
  const w = l.max ? l.max * (l.up ? ky : kx) : Math.min(room, Math.max(...rows.map(r => r.length)) * mm * .75 + 6);
  const content = rows.flatMap((text, i) => [...(i ? [{ type: "hard_break" as const }] : []), ...(text ? [{ type: "text" as const, text }] : [])]);
  const o: SpecObject = {
    id: newId("o"), page, type: "text", x: 0, y: 0, w, h: 0, rot: l.up ? -90 : 0, locked: false, hidden: false, group: null,
    props: { content: { type: "doc", content: [{ type: "paragraph", attrs: { align }, content }] } },
    style: {}
  };
  const measure = () => {
    o.style = { textSize: Math.round(mm / PT_MM * 10) / 10, textColor: l.color ?? INK };
    o.props = { ...o.props, content: structuredClone(o.props.content) };
    o.h = layoutTextObject(o, fonts).height;
  };
  measure();
  if (l.max) while (o.h > l.rows! * mm * 1.45 + .5 && mm > 5 * k) { mm *= .93; measure(); }
  const base = 1.07 * mm;
  if (l.up) {
    o.x = X + o.h / 2 - base - w / 2;
    o.y = Y - w / 2 - o.h / 2;
  } else {
    o.x = align === "center" ? X - w / 2 : align === "right" ? X - w : X;
    o.y = Y - base;
  }
  return o;
}

/**
 * Ajoute la page de garde en tête du document, au format de sa première page. `asset` est la peinture (`coverArt`),
 * déjà rangée à côté du document.
 */
export function addCover(doc: SpecDocument, id: string, info: CoverInfo, asset: Asset, fonts: FontSet): Id {
  const first = doc.pages.find(p => p.kind !== "master") ?? doc.pages[0]!;
  const page = insertPage(doc, 0, { ...setupOf(first), margins: [...first.margins] }, "Page de garde");
  const kx = page.size.w / W, ky = page.size.h / H;
  doc.assets[asset.id] = asset;
  const image = createImage(page.id, asset, 0, 0, page.size.w, page.size.h);
  image.locked = true;
  for (const o of [image, ...model(id).design(info).lines.map(l => textObject(page.id, l, kx, ky, fonts))]) {
    doc.objects[o.id] = o;
    page.order.push(o.id);
  }
  return page.id;
}
