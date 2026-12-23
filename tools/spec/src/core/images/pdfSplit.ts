import type { PdfBlock, PdfBox, PdfFont, PdfPiece } from "./pdfPage.ts";

/**
 * Une page de PDF en objets : ses paragraphes d'un côté, ses figures de l'autre. Les figures sont les taches d'encre qui
 * restent une fois le texte retiré ; les légendes courtes collées à un dessin (« VDD », « 10 V ») en font partie.
 */

/** Encre de la page, par carreaux de `cell` mm : 1 où l'image n'a pas la couleur du papier. */
export interface Ink { w: number; h: number; cell: number; on: Uint8Array; /** Couleur du papier. */ paper?: string }

export interface PdfFigure extends PdfBox {
  /** Cadre, filet ou fond de toute la page : posé dessous, verrouillé. */
  frame: boolean;
  /** Autres figures à en effacer (indices), et textes qui se trouvent dedans (indices dans `texts`). */
  over: number[];
  texts: number[];
}

/** Distances (mm) : entre deux traits d'une même figure, et entre un trait et sa légende. */
const GAP = 2, NEAR = 1.2, PAD = 0.3;

const grow = (b: PdfBox, d: number): PdfBox => ({ x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d });
export const overlap = (a: PdfBox, b: PdfBox): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: PdfBox, b: PdfBox): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const union = (a: PdfBox, b: PdfBox): PdfBox => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };

/** Légende possible d'un dessin : une ligne, quelques mots, pas un numéro de question ; dans le dessin (`within`), quelques lignes courtes. */
function isLabel(b: PdfBlock, within: boolean): boolean {
  const t = b.lines.join(" ").trim();
  if (b.lines.length > 1) return !!within && !b.content.some(n => n.type === "hard_break") && b.lines.length <= 4 && b.lines.every(l => l.trim().length <= 24);
  return t.length <= 24 && t.split(/\s+/).length <= 4 && !/^\(?[0-9a-zA-Z]{1,2}[.)]/.test(t) && !/:$/.test(t);
}

/** Taches d'encre : carreaux à moins de `GAP` mm les uns des autres. */
function spots(ink: Ink): PdfBox[] {
  const { w, h, on, cell } = ink, k = Math.max(1, Math.round(1 / cell)), W = Math.ceil(w / k), H = Math.ceil(h / k), r = Math.max(1, Math.round(GAP / (k * cell)));
  // Gros carreaux d'environ 1 mm ; chacun garde l'étendue exacte de son encre.
  const box = new Int32Array(W * H * 4).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on[y * w + x]) {
    const i = (Math.floor(y / k) * W + Math.floor(x / k)) * 4;
    if (box[i] === -1) { box[i] = box[i + 2] = x; box[i + 1] = box[i + 3] = y; }
    else { box[i] = Math.min(box[i]!, x); box[i + 1] = Math.min(box[i + 1]!, y); box[i + 2] = Math.max(box[i + 2]!, x); box[i + 3] = Math.max(box[i + 3]!, y); }
  }
  const seen = new Uint8Array(W * H), out: PdfBox[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || box[s * 4] === -1) continue;
    const todo = [s];
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
    seen[s] = 1;
    while (todo.length) {
      const c = todo.pop()!, cx = c % W, cy = Math.floor(c / W);
      x0 = Math.min(x0, box[c * 4]!); y0 = Math.min(y0, box[c * 4 + 1]!); x1 = Math.max(x1, box[c * 4 + 2]!); y1 = Math.max(y1, box[c * 4 + 3]!);
      for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
        const n = y * W + x;
        if (!seen[n] && box[n * 4] !== -1) { seen[n] = 1; todo.push(n); }
      }
    }
    out.push({ x: x0 * cell, y: y0 * cell, w: (x1 - x0 + 1) * cell, h: (y1 - y0 + 1) * cell });
  }
  return out;
}

/** Encre à moins de `d` mm d'une boîte ? */
function touches(ink: Ink, b: PdfBox, d: number): boolean {
  const g = grow(b, d), x1 = Math.min(ink.w - 1, Math.floor((g.x + g.w) / ink.cell)), y1 = Math.min(ink.h - 1, Math.floor((g.y + g.h) / ink.cell));
  for (let y = Math.max(0, Math.floor(g.y / ink.cell)); y <= y1; y++) for (let x = Math.max(0, Math.floor(g.x / ink.cell)); x <= x1; x++) if (ink.on[y * ink.w + x]) return true;
  return false;
}

export function splitPage(blocks: PdfBlock[], ink: Ink): { texts: PdfBlock[]; figures: PdfFigure[] } {
  const W = ink.w * ink.cell, H = ink.h * ink.cell, isFrame = (b: PdfBox) => b.w * b.h > 0.6 * W * H;
  const rest: Ink = { ...ink, on: ink.on.slice() };
  // Un bloc illisible (symboles sans code) reste dessiné : son encre compte comme une figure.
  for (const b of blocks) if (!b.odd) for (const e of b.erase) {
    const x1 = Math.min(ink.w, Math.ceil((e.x + e.w) / ink.cell)), y1 = Math.min(ink.h, Math.ceil((e.y + e.h) / ink.cell));
    for (let y = Math.max(0, Math.floor(e.y / ink.cell)); y < y1; y++) for (let x = Math.max(0, Math.floor(e.x / ink.cell)); x < x1; x++) rest.on[y * ink.w + x] = 0;
  }
  const readable = blocks.filter(b => !b.odd);
  // Miettes de lettres au bord d'un texte (accents, jambages) : pas des figures.
  const all = spots(rest).filter(s => Math.max(s.w, s.h) > 1.2 || !readable.some(b => b.erase.some(e => overlap(s, grow(e, 0.8)))));
  // Un aplat de couleur ou un simple filet n'a pas de légendes : ce qui est dessus ou à côté est du texte.
  const solid = (f: PdfBox) => {
    const x0 = Math.round(f.x / ink.cell), x1 = Math.round((f.x + f.w) / ink.cell), y0 = Math.round(f.y / ink.cell), y1 = Math.round((f.y + f.h) / ink.cell);
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += ink.on[y * ink.w + x]!;
    return n > 0.85 * (x1 - x0) * (y1 - y0);
  };
  const frames = all.filter(isFrame);
  const bare = new Set(all.filter(s => Math.min(s.w, s.h) < 1 ? Math.max(s.w, s.h) > 30 : solid(s)));
  let figs = all.filter(s => !isFrame(s)), texts = readable;
  for (let again = true; again;) {
    again = false;
    texts = texts.filter(b => {
      const near = isLabel(b, false);
      if (!near && !isLabel(b, true)) return true;
      const c = { x: b.x + b.w / 2, y: b.y + b.h / 2, w: 0, h: 0 };
      const i = figs.findIndex(f => !bare.has(f) && (inside(c, f) || (near && overlap(grow(b, NEAR), f) && touches(rest, b, NEAR))));
      if (i < 0) return true;
      figs[i] = union(figs[i]!, b);
      again = true;
      return false;
    });
    for (let i = 0; i < figs.length; i++) for (let j = figs.length - 1; j > i; j--) if (overlap(figs[i]!, figs[j]!)) {
      figs[i] = union(figs[i]!, figs[j]!);
      figs.splice(j, 1);
      j = figs.length;
      again = true;
    }
  }
  // Des figures réunies peuvent couvrir la page : ce sont alors un fond.
  frames.push(...figs.filter(isFrame));
  figs = figs.filter(f => !isFrame(f));
  const clip = (b: PdfBox): PdfBox => { const g = grow(b, PAD), x = Math.max(0, g.x), y = Math.max(0, g.y); return { x, y, w: Math.min(W, g.x + g.w) - x, h: Math.min(H, g.y + g.h) - y }; };
  const boxes = [...frames, ...figs].map(clip);
  // Un texte dans un encadré n'en déborde pas : l'encadré garde son bord, et l'emporte quand on le déplace.
  texts = texts.map(b => {
    const f = boxes.slice(frames.length).find(o => inside(b, o));
    return f && b.left >= f.x ? { ...b, width: Math.max(b.w + 0.4, Math.min(b.width, f.x + f.w - b.left - 0.5)) } : b;
  });
  return {
    texts,
    figures: boxes.map((b, i) => {
      const frame = i < frames.length;
      return { ...b, frame, over: frame ? boxes.flatMap((o, j) => (j > i && overlap(o, b) ? [j] : [])) : [], texts: texts.flatMap((t, j) => (overlap(t, b) ? [j] : [])) };
    })
  };
}

/** Morceaux de texte soulignés : un filet court sous eux, sans dépasser du texte de leur ligne (sinon : trait de tableau). */
export function markUnderlines(pieces: PdfPiece[], ink: Ink): PdfPiece[] {
  const cell = ink.cell;
  return pieces.map(p => {
    if (p.w < 0.8 * p.size) return p;
    const x0 = Math.max(0, Math.ceil(p.x / cell)), x1 = Math.min(ink.w - 1, Math.floor((p.x + p.w) / cell) - 1);
    const row = pieces.filter(o => Math.abs(o.base - p.base) < 0.3 * p.size), left = Math.min(...row.map(o => o.x)) - 1.5, right = Math.max(...row.map(o => o.x + o.w)) + 1.5;
    for (let y = Math.ceil((p.base + 0.03 * p.size) / cell); y <= Math.min(ink.h - 1, Math.floor((p.base + 0.28 * p.size) / cell)); y++) {
      let n = 0;
      for (let x = x0; x <= x1; x++) n += ink.on[y * ink.w + x]!;
      if (x1 <= x0 || n < 0.98 * (x1 - x0 + 1)) continue;
      let a = x0, b = x1;
      while (a > 0 && ink.on[y * ink.w + a - 1]) a--;
      while (b < ink.w - 1 && ink.on[y * ink.w + b + 1]) b++;
      if (a * cell >= left && b * cell <= right) return { ...p, underline: true };
    }
    return p;
  });
}

/** Polices sans nom : grasse si son trait couvre nettement plus de papier que celui de la police la plus employée. */
export function findBold(pieces: PdfPiece[], px: Uint8ClampedArray, stride: number, k: number): void {
  const use = new Map<PdfFont, { ink: number; area: number }>();
  for (const p of pieces) if (p.font.unnamed && !p.font.mono) {
    const u = use.get(p.font) ?? { ink: 0, area: 0 }, x1 = Math.min(stride, Math.round((p.x + p.w) * k)), y1 = Math.round((p.base + 0.25 * p.size) * k);
    for (let y = Math.max(0, Math.round((p.base - 0.75 * p.size) * k)); y < y1; y++) for (let x = Math.max(0, Math.round(p.x * k)); x < x1; x++) {
      const i = (y * stride + x) * 4;
      if (i < px.length) u.ink += 765 - px[i]! - px[i + 1]! - px[i + 2]!;
    }
    // Par lettre : les espaces d'une ligne justifiée ne comptent pas.
    u.area += p.text.replace(/\s/g, "").length * (p.size * k) ** 2;
    use.set(p.font, u);
  }
  const main = [...use.values()].sort((a, b) => b.area - a.area)[0];
  for (const [f, u] of use) if (main && u.area && u.ink / u.area > 1.3 * main.ink / main.area) f.bold = true;
}

/** Couleurs du papier (la plus fréquente) et de l'encre (la plus éloignée) d'une zone d'image RVBA, en pixels. */
export function inkColors(px: Uint8ClampedArray, stride: number, x: number, y: number, w: number, h: number): { paper: string; ink: string } {
  const count = new Map<number, number>();
  for (let j = Math.max(0, y); j < y + h && (j + 1) * stride * 4 <= px.length; j++) for (let i = Math.max(0, x); i < Math.min(stride, x + w); i++) {
    const k = (j * stride + i) * 4, v = (px[k]! << 16) | (px[k + 1]! << 8) | px[k + 2]!;
    count.set(v, (count.get(v) ?? 0) + 1);
  }
  if (!count.size) return { paper: "#FFFFFF", ink: "#000000" };
  const all = [...count], paper = all.reduce((a, c) => (c[1] > a[1] ? c : a))[0];
  const far = (v: number) => Math.abs((v >> 16) - (paper >> 16)) + Math.abs(((v >> 8) & 255) - ((paper >> 8) & 255)) + Math.abs((v & 255) - (paper & 255));
  // L'encre : la couleur fréquente la plus éloignée du papier (les bords des lettres sont des mélanges).
  const max = all.reduce((a, [v]) => Math.max(a, far(v)), 0), ink = all.filter(([v]) => far(v) > 0.85 * max).reduce((a, c) => (c[1] > a[1] ? c : a), [0, 0])[0];
  const hex = (v: number) => `#${v.toString(16).padStart(6, "0").toUpperCase()}`;
  const black = ink >> 16 < 48 && ((ink >> 8) & 255) < 48 && (ink & 255) < 48; // petit texte noir : jamais tout à fait noir une fois lissé
  return { paper: hex(paper), ink: max < 40 || black ? "#000000" : hex(ink) };
}

/** Carte de l'encre d'une image RVBA de page : ce qui n'a pas la couleur la plus répandue. */
export function inkMap(px: Uint8ClampedArray, w: number, h: number, mm: number, cell = 0.25): Ink {
  const count = new Map<number, number>();
  for (let i = 0; i < px.length; i += 4 * 37) { const v = (px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!; count.set(v, (count.get(v) ?? 0) + 1); }
  const paper = [...count].reduce((a, c) => (c[1] > a[1] ? c : a), [0xffffff, 0])[0], [r, g, b] = [paper >> 16, (paper >> 8) & 255, paper & 255];
  const k = w / mm * cell, W = Math.ceil(w / k), H = Math.ceil(h / k), on = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / k) * W;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) if (Math.abs(px[i]! - r) + Math.abs(px[i + 1]! - g) + Math.abs(px[i + 2]! - b) > 24) on[row + Math.floor(x / k)] = 1;
  }
  return { w: W, h: H, cell, on, paper: `#${paper.toString(16).padStart(6, "0").toUpperCase()}` };
}

/** Marge du bas d'une page reprise : le pied de page (numéro, date…) est dedans, le contenu au-dessus. */
export function footMargin(boxes: (PdfBox & { line: boolean })[], H: number): number {
  if (!boxes.length) return 15;
  // Le pied : les lignes les plus basses, collées entre elles et nettement détachées du reste.
  const rest = [...boxes].sort((a, b) => b.y - a.y), end = () => Math.max(0, ...rest.map(b => b.y + b.h));
  let foot = H;
  while (rest[0]?.line && rest[0].y > 0.9 * H && (foot === H || rest[0].y + rest[0].h > foot - 3)) foot = rest.shift()!.y;
  if (foot < H && end() < foot - 4) return Math.round(H - foot + 1);
  return Math.round(Math.max(3, Math.min(15, H - Math.max(...boxes.map(b => b.y + b.h)))));
}
