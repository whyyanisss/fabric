import type { Id } from "../model/types.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import type { RtInline, RtMark } from "../text/richtext.ts";
import type { Crop } from "./image.ts";

/**
 * Page d'un PDF reprise dans un document : une image verrouillée (ce que l'écran montre) qui garde le lien avec le PDF
 * d'origine (`pdf`), dont l'export reprend la page telle quelle, en vectoriel. Un paragraphe qu'on modifie est effacé de
 * la page (`erased`) et remplacé par une zone de texte ordinaire.
 */

export const PDF_MIME = "application/pdf";

/** Page d'origine : ressource PDF du document et numéro (1 = première). */
export interface PdfRef { asset: Id; page: number }
/** Zone effacée, en fractions de la page entière (comme le recadrage), et couleur du papier dessous. */
export interface Erased extends Crop { fill: string }

/** Zones effacées, dans le repère de l'objet ; `full` : la page entière (elle dépasse de l'objet s'il est recadré). */
export function erasedPaths(erased: Erased[] | undefined, w: number, h: number, full: { x: number; y: number; w: number; h: number }): ScenePath[] {
  return (erased ?? []).flatMap(e => {
    const x0 = Math.max(0, full.x + e.x * full.w), y0 = Math.max(0, full.y + e.y * full.h);
    const x1 = Math.min(w, full.x + (e.x + e.w) * full.w), y1 = Math.min(h, full.y + (e.y + e.h) * full.h);
    if (x1 <= x0 || y1 <= y0) return [];
    const [a, b, c, d] = [x0, y0, x1, y1].map(v => +v.toFixed(3));
    return [{ d: `M${a} ${b}L${c} ${b}L${c} ${d}L${a} ${d}Z`, fill: e.fill, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt" as const, opacity: 1 }];
  });
}

export function validatePdfPage(p: Record<string, unknown>, path: string, assets: Record<string, unknown> | null): string[] {
  const e: string[] = [], pdf = p.pdf as Partial<PdfRef> | undefined, erased = p.erased as Partial<Erased>[] | undefined;
  if (pdf !== undefined && !(pdf && typeof pdf.asset === "string" && assets && pdf.asset in assets && Number.isInteger(pdf.page) && pdf.page! >= 1)) e.push(`${path}.props.pdf : page d'un PDF de « assets » attendue`);
  if (erased !== undefined && !(Array.isArray(erased) && erased.every(z => z && [z.x, z.y, z.w, z.h].every(v => typeof v === "number" && Number.isFinite(v)) && /^#[0-9a-f]{6}$/i.test(z.fill ?? "")))) e.push(`${path}.props.erased : zones { x, y, w, h, fill } attendues`);
  return e;
}

/* ---------- Texte d'une page ---------- */

export interface PdfFont { family: string; bold: boolean; italic: boolean; mono: boolean; /** Police sans nom (LaTeX ancien) : sa graisse se lit sur le dessin. */ unnamed?: boolean }
/** Morceau de texte horizontal, tel que le PDF le pose : bord gauche, ligne de base, largeur et corps en mm (y vers le bas). */
export interface PdfPiece { text: string; x: number; base: number; w: number; size: number; font: PdfFont; underline?: boolean; /** Symboles sans code connu : à laisser dessinés. */ odd?: boolean }

export interface PdfBox { x: number; y: number; w: number; h: number }
/** Paragraphe retrouvé : sa place, ce qu'il faut effacer, et son contenu en texte riche. */
export interface PdfBlock extends PdfBox {
  /** Ligne de base de la première ligne, corps (mm), interligne (multiple du corps). */
  base: number;
  size: number;
  lead: number;
  /** Police ; vide pour un listing : c'est la police de code du document, `mono` celle du PDF. */
  family: string;
  mono?: string;
  align: "left" | "center" | "justify";
  /** Place disponible pour la zone de texte. */
  left: number;
  width: number;
  erase: PdfBox[];
  /** Texte de chaque ligne d'origine : pour couper aux mêmes endroits. */
  lines: string[];
  /** Ne tient pas en texte (symboles illisibles, équation à étages) : reste dessiné. */
  odd?: boolean;
  content: RtInline[];
}

interface Line { pieces: PdfPiece[]; x: number; r: number; base: number; size: number; font: PdfFont }

/** Lettres grecques de la police Symbol, que beaucoup de PDF donnent sous leur code latin (« f » y est le phi droit, ϕ). */
const SYMBOL: Record<string, string> = Object.fromEntries([..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((c, i) => [c, [..."αβχδεϕγηιφκλμνοπθρστυϖωξψζΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ"][i]!]));
for (const [k, v] of Object.entries({ a3: "≤", a5: "∞", ab: "↔", ac: "←", ad: "↑", ae: "→", af: "↓", b1: "±", b3: "≥", b4: "×", b7: "•", b9: "≠", ba: "≡", bb: "≈", c4: "⊗", c5: "⊕", ce: "∈", d6: "√", d7: "⋅", de: "⇒", e5: "∑", f2: "∫" })) SYMBOL[String.fromCharCode(parseInt(k, 16))] = v;
const unprivate = (c: string) => { const k = c.charCodeAt(0); return k >= 0xf020 && k <= 0xf0ff ? String.fromCharCode(k - 0xf000) : c; };
export const fromSymbol = (t: string): string => [...t].map(c => { const a = unprivate(c); return SYMBOL[a] ?? a; }).join("");

/** Puces et flèches de Wingdings, les plus courantes ; les autres gardent leur code privé (illisible). */
const WINGDINGS: Record<string, string> = { "\xe0": "→", "\xe8": "→", "\xdf": "←", "\xe7": "←", "\xf0": "⇒", "\xd8": "➢", "\xa7": "▪", "\xa8": "▫", n: "■", l: "●", q: "□", "\xfc": "✓", "\xfb": "✗", v: "❖" };
export const fromWingdings = (t: string): string => [...t].map(c => WINGDINGS[unprivate(c)] ?? c).join("");
/** Ligatures et tirets des polices LaTeX, donnés sous leur code brut (encodages T1 puis OT1). */
const TEX: Record<string, string> = { "\x10": "“", "\x11": "”", "\x13": "«", "\x14": "»", "\x15": "–", "\x16": "—", "\x1b": "ff", "\x1c": "fi", "\x1d": "fl", "\x1e": "ffi", "\x1f": "ffl", "\x0b": "ff", "\x0c": "fi", "\x0d": "fl", "\x0e": "ffi", "\x0f": "ffl" };
export const fromTex = (t: string): string => [...t].map(c => TEX[c] ?? c).join("");
/** Listing : les espaces que la lecture ajoute entre les lettres écartées d'une police à chasse fixe, retirés d'après la largeur. */
export function tightCode(text: string, w: number, size: number): string {
  let extra = text.length - Math.round(w / (0.6 * size));
  // D'abord autour des signes, puis après une virgule ou un point-virgule ; jamais entre deux mots.
  for (const re of [/(?<=[^\w\s,;]) | (?=[^\w\s=|&<>{}+*/-])/, /(?<=[,;]) /]) while (extra > 0 && re.test(text)) { text = text.replace(re, ""); extra--; }
  return text;
}
/** Caractères sans sens hors de leur police : codes privés, de contrôle, ou inconnus. */
export const isOdd = (t: string): boolean => /[\u0000-\u0008\u000b-\u001f\ue000-\uf8ff\ufffd]/.test(t);

/** Famille, graisse et style lus dans le nom PostScript d'une police (« ABCDEF+Calibri-BoldItalic »). */
export function fontFromName(raw: string, serif = false, mono = false): PdfFont {
  const name = raw.replace(/^[A-Z]{6}\+/, "");
  const tex = /^(CM|SF|LM|EC|NimbusMon)/.test(name);
  const isMono = mono || /mono|courier|consol|typewriter|menlo/i.test(name) || /^(CMTT|SFTT|CMSLTT)/.test(name) || /^NimbusMon/.test(name);
  const isSans = /sans|arial|helvet/i.test(name) || /^(CMSS|SFSS)/.test(name);
  const bold = /bold|black|heavy|demi/i.test(name) || /^(CMBX|SFBX|CMSSBX)/.test(name);
  const italic = /ital|obli/i.test(name) || /^(CMTI|CMSL|CMMI|SFTI|SFSL|CMBXTI)/.test(name);
  const metric = /^(TimesNewRoman|Times|LiberationSerif|NimbusRom)/i.test(name) ? "Times New Roman"
    : /^(Arial|Helvetica|LiberationSans|NimbusSan)/i.test(name) && !/narrow/i.test(name) ? "Arial"
    : /^(CourierNew|Courier|LiberationMono|NimbusMon)/i.test(name) ? "Courier New" : null;
  const family = metric ?? (tex ? (isMono ? "Courier New" : isSans ? "Arial" : "Times New Roman")
    : name.replace(/[-,](?=[^-,]*$).*$/, "").replace(/(PS)?MT$/, "") || (isMono ? "Courier New" : serif ? "Times New Roman" : "Arial"));
  return { family, bold, italic, mono: isMono };
}

/** Famille installée qui correspond au nom d'un PDF ; à défaut, une police courante du même genre ; sinon null. */
export function installedFamily(font: PdfFont, serif: boolean, installed: Iterable<string>): string | null {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ""), all = new Map([...installed].map(n => [key(n), n]));
  return all.get(key(font.family)) ?? all.get(key(font.mono ? "Courier New" : serif ? "Times New Roman" : "Arial")) ?? null;
}

const LIST_MARK = /^(\(?[0-9a-zA-Z]{1,2}([.)][0-9a-zA-Z]{0,2}){1,3}|[•●▪■◦‣–—-])(\s|$)/;
const textOf = (l: Line): string => l.pieces.map(p => p.text).join("");
const isSmall = (a: PdfPiece, b: PdfPiece) => a.size < 0.85 * b.size;

/** Deux morceaux d'une même ligne : côte à côte à la même hauteur, ou un indice / exposant collé à son texte. */
function sameLine(a: PdfPiece, b: PdfPiece): boolean {
  const big = a.size >= b.size ? a : b, small = big === a ? b : a;
  const gap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), dy = small.base - big.base;
  if (Math.abs(dy) <= 0.12 * big.size) return gap <= 1.3 * big.size;
  return isSmall(small, big) && gap <= 0.35 * big.size && dy >= -0.6 * big.size && dy <= 0.35 * big.size;
}

function linesOf(pieces: PdfPiece[]): Line[] {
  const items = pieces.filter(p => p.text.trim()), up = items.map((_, i) => i);
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i]!)));
  const order = items.map((_, i) => i).sort((a, b) => items[a]!.base - items[b]!.base);
  const reach = Math.max(0, ...items.map(p => p.size)) * 0.6;
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
    const a = items[order[i]!]!, b = items[order[j]!]!;
    if (b.base - a.base > reach) break;
    if (sameLine(a, b)) up[root(order[i]!)] = root(order[j]!);
  }
  const groups = new Map<number, PdfPiece[]>();
  items.forEach((p, i) => { const r = root(i), g = groups.get(r); if (g) g.push(p); else groups.set(r, [p]); });
  return [...groups.values()].map(g => {
    g.sort((a, b) => a.x - b.x);
    // Corps, police et ligne de base : ceux qui couvrent le plus de largeur (jamais un indice).
    const max = Math.max(...g.map(p => p.size)), main = g.filter(p => p.size >= 0.85 * max || !g.some(q => isSmall(p, q) && Math.abs(p.base - q.base) > 0.02 * q.size));
    const by = new Map<string, { w: number; p: PdfPiece }>();
    for (const p of main) { const k = `${p.size.toFixed(1)}|${p.font.family}`, e = by.get(k); if (e) e.w += p.w; else by.set(k, { w: p.w, p }); }
    const top = [...by.values()].sort((a, b) => b.w - a.w)[0]!.p;
    return { pieces: g, x: g[0]!.x, r: Math.max(...g.map(p => p.x + p.w)), base: top.base, size: top.size, font: top.font };
  }).sort((a, b) => a.base - b.base || a.x - b.x);
}

/** Texte riche d'une ligne : espaces retrouvés par les écarts, gras, italique, indices, code et corps différents. */
function inline(l: Line, block: Line): RtInline[] {
  const out: RtInline[] = [];
  let end: number | null = null, last = "";
  for (const p of l.pieces) {
    const gap = end === null ? 0 : p.x - end, ref = Math.min(p.size, l.size);
    let text = p.text.replace(/\s/g, " ");
    if (end !== null && !/\s$/.test(last) && !/^\s/.test(text) && gap > 0.14 * ref) text = " ".repeat(l.font.mono ? Math.max(1, Math.round(gap / (0.6 * l.size))) : 1) + text;
    const marks: RtMark[] = [], dy = p.base - l.base, small = p.size < 0.85 * l.size;
    if (p.font.bold) marks.push({ type: "strong" });
    if (p.font.italic) marks.push({ type: "em" });
    if (p.underline) marks.push({ type: "underline" });
    if (small && dy < -0.15 * l.size) marks.push({ type: "sup" });
    else if (small && dy > 0.02 * l.size) marks.push({ type: "sub" });
    else if (Math.abs(p.size / block.size - 1) > 0.12) marks.push({ type: "size", attrs: { size: Math.round(105 * p.size / block.size) / 10 } });
    if (p.font.mono) marks.push({ type: "code" });
    const prev = out.at(-1);
    if (prev?.type === "text" && JSON.stringify(prev.marks ?? []) === JSON.stringify(marks)) prev.text += text;
    else out.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
    end = p.x + p.w;
    last = text;
  }
  return out;
}

/** La ligne `b` continue-t-elle le paragraphe `ls` ? Oui si son premier mot n'aurait pas tenu au bout de la ligne d'avant. */
function continues(ls: Line[], b: Line, right: number): boolean {
  const a = ls.at(-1)!, first = ls[0]!, dy = b.base - a.base;
  if (Math.abs(b.size / a.size - 1) > 0.06 || b.font.mono !== a.font.mono || dy < 0.9 * a.size || dy > 1.75 * a.size) return false;
  if (ls.length > 1 && Math.abs(dy / (a.base - ls.at(-2)!.base) - 1) > 0.12) return false;
  if (a.font.mono) return Math.abs(b.x - first.x) < 40 * a.size; // listing : toutes ses lignes
  if (dy > 1.45 * a.size && [a, b].every(l => l.pieces.every(p => p.font.bold))) return false; // deux titres, pas un paragraphe
  // « … (inode numéro » puis « 1) » : une parenthèse se ferme, pas une nouvelle question.
  const before = ls.map(textOf).join(" "), open = before.split("(").length > before.split(")").length;
  if (LIST_MARK.test(textOf(b).trimStart()) && !(open && /^[^(]{1,2}\)/.test(textOf(b).trimStart()))) return false;
  if (ls.length > 1 ? Math.abs(b.x - a.x) > 0.5 * a.size : Math.abs(b.x - a.x) > 3 * a.size) return false;
  const text = textOf(b).trim(), word = text.split(/\s/)[0]!.length / Math.max(1, text.length) * (b.r - b.x);
  return a.r + word > right - 0.3 * a.size;
}

/** Équation à étages (fraction, racine, somme) : des morceaux l'un sur l'autre, et presque pas de mots. */
const wordy = (t: string): boolean => (t.match(/[a-zà-ÿ]{4,}/g) ?? []).length > 3;
function stacked(ls: Line[]): boolean {
  if (wordy(ls.map(textOf).join(" "))) return false;
  return ls.some(l => l.pieces.some((a, i) => l.pieces.some((b, j) => j > i && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.4 * Math.min(a.w, b.w) && Math.abs(a.base - b.base) > 0.3 * l.size)));
}

/** Paragraphes d'une page de `W` mm de large. */
export function pdfBlocks(pieces: PdfPiece[], W: number): PdfBlock[] {
  const lines = linesOf(pieces), used = new Set<Line>(), blocks: PdfBlock[] = [];
  const margin = Math.min(W, ...lines.map(l => l.x));
  // Bord droit de la colonne d'une ligne : la plus longue des lignes qui commencent à peu près au même endroit.
  const rightOf = (l: Line) => Math.max(...lines.filter(o => Math.abs(o.x - l.x) < 6 * l.size && Math.abs(o.size / l.size - 1) < 0.3).map(o => o.r));
  for (const l of lines) {
    if (used.has(l)) continue;
    used.add(l);
    const ls = [l], right = rightOf(l);
    for (;;) {
      const a = ls.at(-1)!;
      const next = lines.find(o => !used.has(o) && o.base > a.base + 0.5 * a.size && o.x < Math.max(a.r, right) && o.r > Math.min(a.x, l.x));
      if (!next || !continues(ls, next, right)) break;
      used.add(next);
      ls.push(next);
    }
    const x = Math.min(...ls.map(o => o.x)), r = Math.max(...ls.map(o => o.r)), mono = l.font.mono;
    const content: RtInline[] = [];
    ls.forEach((o, i) => {
      const part = inline(o, l);
      if (mono) {
        if (i) content.push({ type: "hard_break" });
        const pad = Math.round((o.x - x) / (0.6 * l.size)), head = part[0];
        if (pad > 0 && head?.type === "text") head.text = " ".repeat(pad) + head.text;
      } else if (i) {
        const prev = content.at(-1), head = part[0];
        if (prev?.type === "text" && head?.type === "text" && !/[\s-]$/.test(prev.text) && !/^\s/.test(head.text)) prev.text += " ";
      }
      const prev = content.at(-1), head = part[0];
      if (prev?.type === "text" && head?.type === "text" && JSON.stringify(prev.marks ?? []) === JSON.stringify(head.marks ?? [])) { prev.text += head.text; part.shift(); }
      content.push(...part);
    });
    const erase = ls.map(o => {
      const y0 = Math.min(...o.pieces.map(p => p.base - 0.92 * p.size)), y1 = Math.max(...o.pieces.map(p => p.base + 0.32 * p.size));
      return { x: o.x - 0.3, y: y0, w: o.r - o.x + 0.6, h: y1 - y0 };
    });
    const y = Math.min(...erase.map(e => e.y)), centered = ls.length === 1 && !mono && Math.abs((x + r) / 2 - W / 2) < 1.2 && x > margin + 10;
    const flush = ls.length >= 3 && !mono && ls.slice(0, -1).every(o => Math.abs(o.r - r) < 0.4);
    // Fin du texte autour : jusqu'où une ligne seule peut s'allonger, sauf si un autre texte la suit à la même hauteur.
    const beside = ls.length === 1 ? lines.filter(o => o !== l && o.x > r && Math.abs(o.base - l.base) < l.size).map(o => o.x - l.size) : [];
    const free = Math.min(Math.max(r, ...lines.filter(o => o.x < r && Math.abs(o.x - x) < W / 4).map(o => o.r)), ...beside);
    const room = centered ? Math.min(x, W - r) * 0.8 : 0;
    blocks.push({
      x, y, w: r - x, h: Math.max(...erase.map(e => e.y + e.h)) - y,
      base: l.base, size: l.size, lead: ls.length > 1 ? (ls.at(-1)!.base - l.base) / (ls.length - 1) / l.size : 1.2,
      family: mono ? "" : l.font.family, ...(mono ? { mono: l.font.family } : {}), align: centered ? "center" : flush ? "justify" : "left",
      // Une ligne seule peut s'allonger jusqu'au bord de sa colonne ; un paragraphe garde sa largeur, à un cheveu près.
      left: centered ? x - room : x, width: centered ? r - x + 2 * room : ls.length > 1 && !mono ? Math.max(r, right) - x + 0.4 : Math.max((r - x) * 1.06 + 2, mono ? 0 : free - x),
      erase, lines: ls.map(textOf), ...(stacked(ls) || ls.some(o => o.pieces.some(p => p.odd)) ? { odd: true } : {}), content
    });
  }
  // Étages séparés (numérateur, dénominateur) d'une équation d'une ligne : tout reste dessiné.
  for (const a of blocks) if (a.lines.length === 1 && !wordy(a.lines[0]!)) for (const b of blocks) {
    if (b === a || b.lines.length > 1 || b.w > a.w || Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 0.5 * b.w) continue;
    const dy = Math.abs(a.base - b.base) / a.size;
    if (dy > 0.2 && dy < 0.95) a.odd = b.odd = true;
  }
  return blocks;
}

/** Paragraphe sous un point (mm), le plus petit s'ils se recouvrent. */
export function blockAt(blocks: PdfBlock[], x: number, y: number): PdfBlock | undefined {
  return blocks.filter(b => b.erase.some(e => x >= e.x - 0.5 && x <= e.x + e.w + 0.5 && y >= e.y - 0.3 && y <= e.y + e.h + 0.3)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
}
