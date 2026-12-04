import { canBreak } from "./breaks.ts";
import { fallbackFont, pickFont, type Family, type FontKey, type FontSet } from "./fonts.ts";
import type { Align, RtBlock, RtDoc, RtInline, RtListItem, RtMark } from "./richtext.ts";
import { BLOCK_STYLES, CODE_BLOCK, INLINE_CODE_COLOR, LIST, PT_MM, TAB, baselineOffsetMm, lineHeightMm, snapMm, type BlockStyle } from "./styles.ts";

/**
 * Moteur de mise en page du texte riche. PUR et DÉTERMINISTE : mêmes polices + même document + même largeur
 * → exactement les mêmes lignes, que le calcul tourne dans la webview (écran) ou dans l'hôte (PDF).
 *
 * Il reproduit le modèle CSS de l'éditeur (voir `editorCss`) :
 * - `white-space: pre-wrap` : les espaces sont conservés ; une coupure est possible APRÈS une suite d'espaces,
 *   qui reste en fin de ligne sans compter dans le débordement (espaces « suspendus ») ;
 * - autres occasions de coupure : `canBreak` (règles calibrées sur Chromium, voir breaks.ts) ;
 * - `overflow-wrap: break-word` : un mot plus long qu'une ligne entière est coupé entre deux caractères ;
 * - hauteur de ligne fixe par bloc, ligne de base au centre de l'interlignage (modèle CSS du « half-leading »).
 *
 * Coordonnées en mm, origine en haut à gauche de la zone de texte, y = ligne de base.
 */

export interface TextFragment {
  x: number;
  y: number;
  text: string;
  font: FontKey;
  /** Taille du corps en mm. */
  size: number;
  color: string;
  /** Rôle (textes des fils : « bus », « label ») : sert au calcul anti-chevauchement, ignoré par les rendus. */
  role?: string;
}

export interface TextRect {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface LayoutLine {
  top: number;
  height: number;
  baseline: number;
  /** Texte de la ligne, espaces suspendus exclus (comparaison écran / éditeur / PDF). */
  text: string;
}

export interface TextLayout {
  width: number;
  height: number;
  fragments: TextFragment[];
  rects: TextRect[];
  lines: LayoutLine[];
}

/** Tolérance de débordement (mm) : absorbe les arrondis flottants, bien en deçà d'un pixel. */
const EPS = 1e-4;

interface Style {
  font: FontKey;
  size: number; // mm
  color: string;
}

interface Piece {
  text: string;
  style: Style;
  width: number;
}

type Token =
  | { kind: "word"; pieces: Piece[]; width: number }
  | { kind: "space"; pieces: Piece[]; width: number }
  | { kind: "break" };

interface Line {
  items: { kind: "word" | "space"; pieces: Piece[]; width: number }[];
  hard: boolean;
}

export interface LayoutOptions {
  /** Couleur du texte courant (hors code et couleurs explicites) : étiquettes sur fond foncé, par exemple. */
  color?: string;
  /** Alignement des blocs qui n'en précisent pas (étiquettes de formes : centré). */
  align?: Align;
  /** Famille qui remplace celle du texte (zone de texte en police supplémentaire, J15) ; le code reste en mono. */
  family?: Family;
}

/** Mise en page réduite ou agrandie d'un facteur k (corps de texte choisi, cellules de tableau). */
export function scaleLayout(l: TextLayout, k: number): TextLayout {
  if (k === 1) return l;
  return {
    width: l.width * k, height: l.height * k, lines: l.lines.map(x => ({ ...x, top: x.top * k, height: x.height * k, baseline: x.baseline * k })),
    fragments: l.fragments.map(fr => ({ ...fr, x: fr.x * k, y: fr.y * k, size: fr.size * k })),
    rects: l.rects.map(rc => ({ ...rc, x: rc.x * k, y: rc.y * k, w: rc.w * k, h: rc.h * k }))
  };
}

export function layoutRichText(doc: RtDoc, width: number, fonts: FontSet, opts: LayoutOptions = {}): TextLayout {
  const out: TextLayout = { width, height: 0, fragments: [], rects: [], lines: [] };
  const measure = (text: string, s: Style): number => {
    const f = fonts[s.font];
    return (f.advance(text) / f.unitsPerEm) * s.size;
  };
  /** Variantes de style « police de secours », partagées (l'identité des objets sert à regrouper les morceaux). */
  const fallbacks = new Map<Style, Map<FontKey, Style>>();
  const withFont = (s: Style, font: FontKey): Style => {
    let m = fallbacks.get(s);
    if (!m) fallbacks.set(s, (m = new Map()));
    let v = m.get(font);
    if (!v) m.set(font, (v = { ...s, font }));
    return v;
  };
  const metrics = fonts[pickFont(opts.family ?? "sans", 400, false)];
  const asc = metrics.ascent / metrics.unitsPerEm, desc = metrics.descent / metrics.unitsPerEm;

  /* ----- En ligne : nœuds → morceaux stylés → jetons (mots, espaces, sauts) ----- */

  const inlineStyle = (base: BlockStyle, marks: RtMark[] = [], inCode = false): Style => {
    const has = (t: string) => marks.some(m => m.type === t);
    const code = has("code");
    const family = inCode || code ? "mono" : base.family === "sans" && opts.family ? opts.family : base.family;
    const weight = has("strong") ? 700 : base.weight;
    const color = marks.find(m => m.type === "color")?.attrs?.color ?? (code && !inCode ? INLINE_CODE_COLOR : !inCode && opts.color ? opts.color : base.color);
    return { font: pickFont(family, weight, has("em")), size: base.size * PT_MM, color };
  };

  /**
   * Texte d'un bloc → jetons. Les occasions de coupure sont calculées sur le texte COMPLET du bloc, marques
   * ignorées (une marque ne crée jamais de coupure) : après chaque suite d'espaces, et entre deux caractères selon
   * `canBreak`. Un mot = segment insécable ; ses espaces de fin forment un jeton à part, suspendu en fin de ligne.
   * Un saut forcé est représenté par « \n ».
   */
  const tokenize = (nodes: RtInline[], base: BlockStyle, inCode: boolean): Token[] => {
    let text = "";
    const styleAt: Style[] = [];
    for (const n of nodes) {
      if (n.type === "hard_break") { text += "\n"; styleAt.push(inlineStyle(base, [], inCode)); continue; }
      const style = inlineStyle(base, n.marks, inCode);
      // Le trait d'union conditionnel (U+00AD) est invisible avec `hyphens: none` : il n'occupe aucune place.
      const t = n.text.replace(/\t/g, inCode ? TAB : " ").replace(/­/g, "");
      text += t;
      // Police de secours caractère par caractère (même règle que la pile CSS "SPEC Mono","SPEC Sans").
      for (const ch of t) {
        const fb = fallbackFont(style.font, ch.codePointAt(0)!, fonts);
        const st = fb === style.font ? style : withFont(style, fb);
        for (let k = 0; k < ch.length; k++) styleAt.push(st);
      }
    }

    const pieces = (a: number, b: number): Piece[] => {
      const out: Piece[] = [];
      for (let i = a; i < b; i++) {
        const st = styleAt[i]!, last = out[out.length - 1];
        if (last && last.style === st) last.text += text[i];
        else out.push({ text: text[i]!, style: st, width: 0 });
      }
      for (const p of out) p.width = measure(p.text, p.style);
      return out;
    };
    const token = (kind: "word" | "space", a: number, b: number): Token => {
      const ps = pieces(a, b);
      return { kind, pieces: ps, width: ps.reduce((s, p) => s + p.width, 0) };
    };

    const tokens: Token[] = [];
    let i = 0;
    while (i < text.length) {
      const ch = text[i]!;
      if (ch === "\n") { tokens.push({ kind: "break" }); i++; continue; }
      if (ch === " ") {
        let j = i;
        while (text[j] === " ") j++;
        tokens.push(token("space", i, j));
        i = j;
        continue;
      }
      // Mot : avance de caractère en caractère (points de code) jusqu'à une espace, un saut ou une occasion de coupure.
      let j = i, before = i > 0 ? text[i - 1]! : "";
      for (;;) {
        const cp = text.codePointAt(j)!;
        const a = String.fromCodePoint(cp);
        const next = j + a.length;
        if (next >= text.length) { j = next; break; }
        const b = String.fromCodePoint(text.codePointAt(next)!);
        if (b === " " || b === "\n" || canBreak(before, a, b)) { j = next; break; }
        before = a;
        j = next;
      }
      tokens.push(token("word", i, j));
      i = j;
    }
    return tokens;
  };

  /** Coupe un mot trop long en morceaux qui tiennent chacun dans `avail` puis `full` mm (au moins un caractère). */
  const splitWord = (w: { pieces: Piece[] }, avail: number, full: number): { kind: "word"; pieces: Piece[]; width: number }[] => {
    const chunks: { kind: "word"; pieces: Piece[]; width: number }[] = [];
    let chunk: Piece[] = [], cw = 0, room = avail;
    for (const p of w.pieces) {
      for (const ch of Array.from(p.text)) {
        const chw = measure(ch, p.style);
        if (cw + chw > room + EPS && cw > 0) {
          chunks.push({ kind: "word", pieces: chunk, width: cw });
          chunk = [];
          cw = 0;
          room = full;
        }
        const last = chunk[chunk.length - 1];
        if (last && last.style === p.style) { last.text += ch; last.width += chw; }
        else chunk.push({ text: ch, style: p.style, width: chw });
        cw += chw;
      }
    }
    if (chunk.length) chunks.push({ kind: "word", pieces: chunk, width: cw });
    return chunks;
  };

  const breakLines = (tokens: Token[], W: number): Line[] => {
    const lines: Line[] = [];
    let line: Line = { items: [], hard: false }, used = 0;
    const newLine = (hard: boolean) => {
      line.hard = hard;
      lines.push(line);
      line = { items: [], hard: false };
      used = 0;
    };
    const hasWord = () => line.items.some(i => i.kind === "word");
    for (const t of tokens) {
      if (t.kind === "break") { newLine(true); continue; }
      if (t.kind === "space") { line.items.push(t); used += t.width; continue; }
      if (used + t.width <= W + EPS) { line.items.push(t); used += t.width; continue; }
      if (hasWord()) newLine(false);
      if (used + t.width <= W + EPS) { line.items.push(t); used += t.width; continue; }
      // Mot plus long que la place disponible sur une ligne sans mot : coupure entre caractères.
      const parts = splitWord(t, W - used, W);
      parts.forEach((p, i) => {
        if (i > 0) newLine(false);
        line.items.push(p);
        used += p.width;
      });
    }
    lines.push(line);
    return lines;
  };

  /* ----- Placement d'un bloc de texte (paragraphe, titre, ligne de code) ----- */

  const textBlock = (nodes: RtInline[], base: BlockStyle, x0: number, top: number, W: number, align: Align, inCode: boolean): number => {
    const lh = snapMm(lineHeightMm(base));
    const baseOff = baselineOffsetMm(base.size, lineHeightMm(base), asc, desc);
    const lines = breakLines(tokenize(nodes, base, inCode), W);
    lines.forEach((ln, li) => {
      // Espaces suspendus en fin de ligne : ni dessinés, ni comptés.
      let end = ln.items.length;
      while (end > 0 && ln.items[end - 1]!.kind === "space") end--;
      const items = ln.items.slice(0, end);
      const natural = items.reduce((s, i) => s + i.width, 0);
      const free = Math.max(0, W - natural);
      const last = li === lines.length - 1 || ln.hard;
      const spaces = align === "justify" && !last
        ? items.filter((it, k) => it.kind === "space" && k > 0 && items.slice(0, k).some(p => p.kind === "word")).reduce((s, it) => s + charCount(it.pieces), 0)
        : 0;
      const extraPerSpace = spaces > 0 ? free / spaces : 0;
      let x = x0 + (align === "center" ? free / 2 : align === "right" ? free : 0);
      const y = top + li * lh + baseOff;
      let frag: TextFragment | null = null;
      let seenWord = false;
      for (const it of items) {
        if (it.kind === "space" && seenWord && extraPerSpace > 0) {
          x += it.width + extraPerSpace * charCount(it.pieces);
          frag = null; // en justification, chaque mot est positionné individuellement
          continue;
        }
        if (it.kind === "word") seenWord = true;
        for (const p of it.pieces) {
          if (frag && frag.font === p.style.font && frag.color === p.style.color && frag.size === p.style.size) frag.text += p.text;
          else {
            frag = { x, y, text: p.text, font: p.style.font, size: p.style.size, color: p.style.color };
            out.fragments.push(frag);
          }
          x += p.width;
        }
      }
      out.lines.push({ top: top + li * lh, height: lh, baseline: y, text: items.map(i => i.pieces.map(p => p.text).join("")).join("") });
    });
    return lines.length * lh;
  };

  /* ----- Blocs et conteneurs ----- */

  const blockStyle = (b: RtBlock): BlockStyle =>
    b.type === "heading" ? BLOCK_STYLES[(["h1", "h2", "h3"] as const)[b.attrs.level - 1]!] : b.type === "code_block" ? BLOCK_STYLES.code : BLOCK_STYLES.paragraph;

  const spaceBefore = (b: RtBlock): number => (b.type === "bullet_list" || b.type === "ordered_list" ? LIST.spaceBefore : blockStyle(b).spaceBefore);

  /** Dispose une suite de blocs ; retourne la hauteur occupée. `depth` : profondeur de liste à puces. */
  const container = (blocks: RtBlock[], x0: number, top: number, W: number, depth: number): number => {
    let y = top;
    blocks.forEach((b, i) => {
      if (i > 0) y += snapMm(spaceBefore(b));
      y += block(b, x0, y, W, depth);
    });
    return y - top;
  };

  const block = (b: RtBlock, x0: number, top: number, W: number, depth: number): number => {
    switch (b.type) {
      case "paragraph":
      case "heading":
        return textBlock(b.content ?? [], blockStyle(b), x0, top, W, b.attrs?.align || opts.align || "left", false);
      case "code_block": {
        const padX = CODE_BLOCK.padX, padY = snapMm(CODE_BLOCK.padY);
        const rect: TextRect = { x: x0, y: top, w: W, h: 0, fill: CODE_BLOCK.background, stroke: CODE_BLOCK.border, strokeWidth: CODE_BLOCK.borderWidth };
        out.rects.push(rect);
        const h = textBlock(b.content ?? [], BLOCK_STYLES.code, x0 + padX, top + padY, Math.max(0, W - 2 * padX), "left", true);
        rect.h = h + 2 * padY;
        return rect.h;
      }
      case "bullet_list":
      case "ordered_list": {
        const ordered = b.type === "ordered_list";
        const start = ordered ? Math.floor(b.attrs?.order ?? 1) : 1;
        const cx = x0 + LIST.indent, cw = Math.max(0, W - LIST.indent);
        let y = top;
        b.content.forEach((li: RtListItem, i) => {
          if (i > 0) y += snapMm(LIST.itemSpace);
          const marker = ordered ? `${start + i}.` : LIST.bullets[Math.min(depth, LIST.bullets.length - 1)]!;
          const linesBefore = out.lines.length;
          const h = container(li.content, cx, y, cw, ordered ? depth : depth + 1);
          // Le marqueur est aligné sur la PREMIÈRE ligne de l'élément, au style paragraphe (comme ::before).
          const p = BLOCK_STYLES.paragraph, s: Style = { font: pickFont(opts.family ?? "sans", 400, false), size: p.size * PT_MM, color: opts.color ?? p.color };
          const base = baselineOffsetMm(p.size, lineHeightMm(p), asc, desc);
          const firstTop = out.lines[linesBefore]?.top ?? y;
          out.fragments.push({ x: cx - LIST.markerGap - measure(marker, s), y: firstTop + base, text: marker, font: s.font, size: s.size, color: s.color });
          y += h;
        });
        return y - top;
      }
    }
  };

  out.height = container(doc.content, 0, 0, width, 0);
  return out;
}


const charCount = (pieces: Piece[]): number => pieces.reduce((s, p) => s + Array.from(p.text).length, 0);
