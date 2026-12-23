import type { Asset, Id, SpecDocument, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import { insertPage, setupOf } from "../model/pageOps.ts";
import { createImage } from "../images/image.ts";
import { layoutTextObject } from "../scene/scene.ts";
import { BLOCK_STYLES, PT_MM } from "../text/styles.ts";
import { canvas, H, paletteOf, tools, variant, W } from "./paint.ts";
import { SCHOOL, type CoverInfo, type CoverModel, type Design, type Line } from "./types.ts";
import { GRADIENT_MODELS } from "./gradients.ts";
import { TRANCHE } from "./tranche.ts";
import { VERRE } from "./verre.ts";
import { pictureCover, type CoverPicture } from "./pictures.ts";
import type { FontSet } from "../text/fonts.ts";

/**
 * Pages de garde : une peinture en pixels (image SVG, verrouillée) et des zones de texte ordinaires, modifiables comme
 * toutes les autres. Les modèles sont dessinés sur une A4 (210 × 297 mm) puis mis à l'échelle de la page.
 */

export type { CoverInfo, CoverModel } from "./types.ts";
export { PALETTES } from "./paint.ts";

/* ---------- Modèles ---------- */

const INK = "#141414", SOFT = "#55534f";

const PAINTED_MODELS: CoverModel[] = [
  {
    id: "ciel", label: "Ciel", palette: "origine",
    design({ title, author, date, seed }, p) {
      const { hash, noise, brush } = tools(seed, p), c = canvas(), TOP = 62, BOTTOM = 188;
      const { v: vary } = variant(seed), sunX = vary(1, 158, 40, 172), sunY = vary(2, 98, 88, 135), glowX = vary(3, 70, 30, 180);
      c.cells(1.4, (x, y) => {
        const edge = BOTTOM - 22 + noise(x / 9, 0, 7) * 17 + noise(x / 2.6, y / 9, 8) * 9;
        if (y > edge || (y > edge - 6 && hash(x, y, 9) < .12) || y < TOP + noise(x / 6, 0, 10) * 7 - 1) return null;
        const d = Math.hypot(x - sunX, y - sunY) + (noise(x / 3, y / 3, 11) - .5) * 4;
        if (d < 8) return p.accent2;
        if (d < 10.5) return p.glow;
        if (d < 14) return hash(x, y, 12) < .8 ? p.accent : p.base;
        const warm = Math.max(0, 1 - Math.hypot((x - glowX) / 75, (y - 150) / 46));
        const night = Math.max(0, 1 - Math.hypot((x - 205) / 70, (y - 175) / 60), 1 - Math.hypot((x - 10) / 62, (y - 68) / 48));
        if (brush(x, y, 3) + warm * .5 > .7) return brush(x, y, 5) + warm * .34 > .86 ? p.accent2 : p.accent;
        return brush(x, y, 1) + night * .42 > .71 ? p.night : p.base;
      }, 0, TOP, W, BOTTOM);
      return {
        art: c.svg(),
        lines: [
          { x: 13, y: 31, mm: 14, text: title, bold: true, max: 122, rows: 2 },
          { x: 146, y: 19, mm: 3.2, text: "Type de document\net sujet", bold: true },
          { x: 197, y: 43, mm: 2.6, text: "Sous-titre ou mots-clés,\nsur deux lignes.", color: SOFT, align: "right" },
          { x: 13, y: 218, mm: 6.4, text: "Résumé en quelques lignes : ce qui a été\nconstruit, comment, et comment le tout\na été vérifié." },
          { x: 13, y: 274, mm: 3, text: `${author}\n${SCHOOL}` },
          { x: 197, y: 274, mm: 3, text: `Version 1\n${date}`, align: "right" }
        ]
      };
    }
  },
  {
    id: "colonne", label: "Colonne", palette: "origine",
    design({ title, author, date, seed }, p) {
      const { noise, sky } = tools(seed, p), c = canvas();
      const { v: vary } = variant(seed), sunX = vary(1, 60, 28, 105), sunY = vary(2, 66, 30, 250), sunR = vary(3, 17, 10, 30), edge = vary(4, 132, 95, 138);
      c.cells(1.6, (x, y) => x < edge + noise(0, y / 9, 3) * 14 + noise(x / 4, y / 3, 4) * 9 ? (Math.hypot(x - sunX, y - sunY) < sunR ? p.accent2 : sky(x, y, 1)) : null, 0, 0, 160);
      return {
        art: c.svg(p.paper),
        lines: [
          { x: 178, y: 284, mm: 13, text: title, bold: true, up: true, max: 236, rows: 2 },
          { x: 198, y: 16, mm: 3, text: `${author}\n${date}`, align: "right" }
        ]
      };
    }
  },
  {
    id: "pipeline", label: "Pipeline", palette: "origine",
    design({ title, author, date, seed }, p) {
      const { noise } = tools(seed, p), c = canvas();
      const { n: draw, rnd } = variant(seed);
      /* Après le premier tirage : des suspensions décalent certaines instructions d'un étage. */
      let stall = 0;
      const shifts = Array.from({ length: 7 }, (_, row) => (stall += draw && rnd(row + 1) < .3 && stall < 2 ? 1 : 0));
      const colors = [p.base, p.light, p.accent, p.warm, p.accent2];
      for (let row = 0; row < 7; row++) colors.forEach((color, s) => {
        const x0 = 14 + (row + shifts[row]! + s) * 16.5, y0 = 78 + row * 25;
        c.cells(1.5, (x, y) => (x < W - 6 && noise(x / 2.5, y / 2.5, 31 + row) < 1.02 - row * .085 ? color : null), x0, y0, x0 + 15, y0 + 21);
      });
      return {
        art: c.svg(p.dark),
        lines: [
          { x: 14, y: 34, mm: 14, text: title, bold: true, color: p.paper, max: 182, rows: 2 },
          ...["IFC", "DEC", "EXE", "MEM", "WBK"].map((text, s) => ({ x: 14 + s * 16.5, y: 74, mm: 3.4, text, color: p.paper })),
          { x: 14, y: 281, mm: 3.4, text: `${author} · ${SCHOOL} · ${date}`, color: "#8d8b86" }
        ]
      };
    }
  },
  {
    id: "modules", label: "Modules", palette: "origine",
    design({ title, author, date, seed }, p) {
      const { brush, sky } = tools(seed, p), c = canvas();
      /* Grille de carrés de 35 mm ; la même peinture passe de l'un à l'autre. */
      const { n: draw, rnd } = variant(seed);
      const first = ["..ab..", "a...b.", "bb.a.r", ".abbb.", "a..r.a"];
      const grid = !draw ? first : first.map((row, j) => [...row].map((_, i) => ".....aaabbbr"[Math.floor(rnd(j * 6 + i + 1) * 12)]).join(""));
      grid.forEach((row, j) => [...row].forEach((m, i) => {
        if (m === ".") return;
        const x0 = i * 35, y0 = 100 + j * 35;
        c.cells(1.75, (x, y) => (m === "r" ? (brush(x, y, 61) > .6 ? p.accent : p.accent2) : sky(x, y, m === "a" ? 62 : 70)), x0, y0, x0 + 35, y0 + 35);
      }));
      return {
        art: c.svg(p.paper),
        lines: [
          { x: 12, y: 32, mm: 17, text: title, bold: true, max: 186, rows: 2 },
          { x: 198, y: 80, mm: 4.4, text: `${author}\n${date}`, align: "right" }
        ]
      };
    }
  },
  {
    id: "fil", label: "Fil", palette: "origine",
    design({ title, author, date, seed }, p) {
      const { noise, brush } = tools(seed, p), c = canvas();
      const { v: vary } = variant(seed), level = vary(1, 160, 135, 185), swing = vary(2, 52, 20, 70), length = vary(3, 34, 20, 55), phase = vary(4, .6, 0, 6.3), slope = vary(5, -.18, -.3, .3);
      c.cells(1.5, (x, y) => {
        const mid = level + Math.sin(x / length + phase) * swing + slope * (x - (slope > 0 ? W : 0)), half = 13 + noise(x / 26, 0, 81) * 22;
        /* Le coin du titre reste libre, quelle que soit la vague. */
        if (y < 62 && x < 150) return null;
        if (Math.abs(y - mid) + (brush(x, y, 82) - .5) * 30 >= half) return null;
        return brush(x, y, 84) > .64 ? p.accent2 : brush(x, y, 86) > .52 ? p.accent : brush(x, y, 88) > .65 ? p.night : p.base;
      });
      return {
        art: c.svg(p.paper),
        lines: [
          { x: 16, y: 35, mm: 13, text: title, bold: true, max: 130, rows: 2 },
          { x: 194, y: 262, mm: 4.4, text: `${author}\n${SCHOOL}\n${date}`, align: "right" }
        ]
      };
    }
  }
];

export const COVER_MODELS: CoverModel[] = [TRANCHE, VERRE, ...GRADIENT_MODELS, ...PAINTED_MODELS];

/** Ajoute à la liste les illustrations de l'utilisateur. */
export function addPictureCovers(pictures: CoverPicture[]): void {
  COVER_MODELS.push(...pictures.map(pictureCover));
}

const model = (id: string): CoverModel => {
  const m = COVER_MODELS.find(x => x.id === id);
  if (!m) throw new Error(`page de garde inconnue : ${id}`);
  return m;
};

const designOf = (id: string, info: CoverInfo): Design => {
  const m = model(id);
  return m.design(info, paletteOf(info.palette ?? m.palette));
};

const svgDoc = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${body}</svg>`;

/** La peinture seule (l'image rangée à côté du document). */
export const coverArt = (id: string, info: CoverInfo): string => svgDoc(designOf(id, info).art);

/** Aperçu pour le choix du modèle : la peinture et ses textes. */
export function coverPreview(id: string, info: CoverInfo): string {
  const d = designOf(id, info);
  const esc = (t: string) => t.replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);
  const texts = d.lines.map(l => {
    /* Les titres bornés passent à la ligne comme sur la page (largeur d'un caractère : environ .53 corps). */
    let rows = l.text.split("\n"), mm = l.mm;
    if (l.max) for (;; mm *= .93) {
      const room = l.max / (mm * (l.bold ? .52 : .53));
      rows = l.text.split(" ").reduce<string[]>((r, w) => (r.length && `${r[r.length - 1]} ${w}`.length <= room ? [...r.slice(0, -1), `${r[r.length - 1]} ${w}`] : [...r, w]), []);
      if (rows.length <= l.rows! || mm <= 5) break;
    }
    const lead = leadOf(l), y = l.bottom ? l.y - (rows.length - 1) * mm * lead : l.y;
    const anchor = l.align === "center" ? "middle" : l.align === "right" ? "end" : "start";
    return `<text font-size="${mm.toFixed(2)}" fill="${l.color ?? INK}" text-anchor="${anchor}"${l.bold ? ' font-weight="700"' : ""} transform="translate(${l.x} ${y})${l.up ? " rotate(-90)" : ""}">${rows.map((r, i) => `<tspan x="0" y="${(i * mm * lead).toFixed(2)}">${esc(r)}</tspan>`).join("")}</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Google Sans, sans-serif">${d.art}${texts}</svg>`;
}

/** Interligne, en corps : celui du paragraphe, ou du H1 pour un titre serré. */
const leadOf = (l: Line) => (l.tight ? BLOCK_STYLES.h1 : BLOCK_STYLES.paragraph).lineHeight;
/** Un titre serré est un paragraphe à l'aspect H1 : sa zone a donc un corps plus petit. */
const H1_RATIO = BLOCK_STYLES.h1.size / BLOCK_STYLES.paragraph.size;

/** Zone de texte dont la première ligne de base tombe au point demandé. */
function textObject(page: Id, l: Line, kx: number, ky: number, fonts: FontSet): SpecObject {
  const k = Math.min(kx, ky);
  const lead = leadOf(l), marks = [...(l.tight ? [{ type: "title" as const, attrs: { level: 1 } }] : []), ...(l.bold ? [{ type: "strong" as const }] : [])];
  let mm = l.mm * k;
  const align = l.align ?? "left";
  const X = l.x * kx, Y = l.y * ky;
  /* Une largeur généreuse évite tout retour à la ligne non voulu ; les titres, eux, sont bornés. */
  const rows = l.text.split("\n");
  /* La zone ne déborde jamais de la page. */
  const room = align === "center" ? 2 * Math.min(X, W * kx - X) : align === "right" ? X : W * kx - X;
  const w = l.max ? l.max * (l.up ? ky : kx) : Math.min(room, Math.max(...rows.map(r => r.length)) * mm * .75 + 6);
  const content = rows.flatMap((text, i) => [...(i ? [{ type: "hard_break" as const }] : []), ...(text ? [{ type: "text" as const, text, ...(marks.length ? { marks } : {}) }] : [])]);
  const o: SpecObject = {
    id: newId("o"), page, type: "text", x: 0, y: 0, w, h: 0, rot: l.up ? -90 : 0, locked: false, hidden: false, group: null,
    props: { content: { type: "doc", content: [{ type: "paragraph", attrs: { align }, content }] } },
    style: {}
  };
  const measure = () => {
    o.style = { textSize: Math.round(mm / PT_MM / (l.tight ? H1_RATIO : 1) * 10) / 10, textColor: l.color ?? INK };
    o.props = { ...o.props, content: structuredClone(o.props.content) };
    o.h = layoutTextObject(o, fonts).height;
  };
  measure();
  if (l.max) while (o.h > l.rows! * mm * lead + .5 && mm > 5 * k) { mm *= .93; measure(); }
  const base = (.345 + lead / 2) * mm + (l.bottom ? Math.max(0, Math.round((o.h - mm * lead) / (mm * lead))) * mm * lead : 0);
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
  for (const o of [image, ...designOf(id, info).lines.map(l => textObject(page.id, l, kx, ky, fonts))]) {
    doc.objects[o.id] = o;
    page.order.push(o.id);
  }
  return page.id;
}
