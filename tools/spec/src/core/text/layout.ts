import { canBreak } from "./breaks.ts";
import { fallbackFont, pickFont, type Family, type FontKey, type FontSet } from "./fonts.ts";
import { INLINE_MATH_PT, type Align, type RtBlock, type RtDoc, type RtInline, type RtListItem, type RtMark, type RtMathRender } from "./richtext.ts";
import { normalizePath } from "../geometry/paths.ts";
import type { ScenePath } from "../shapes/shapes.ts";
import { codeGrid, gridFragments, gutterX, textCode } from "../code/code.ts";
import { BLOCK_STYLES, CALLOUT_BOX, LINK_COLOR, RULE, TASK, CALLOUT_STYLE, CODE_BLOCK, DECO, HIGHLIGHT_COLOR, INLINE_CODE_COLOR, LIST, SCRIPT, PT_MM, TAB, TAB_STOP, baselineOffsetMm, lineHeightMm, lookStyle, sizedStyle, snapMm, type BlockStyle } from "./styles.ts";

/**
 * Moteur de mise en page du texte riche. PUR et DÉTERMINISTE : mêmes polices + même document + même largeur
 * → exactement les mêmes lignes, que le calcul tourne dans la webview (écran) ou dans l'hôte (PDF).
 *
 * Il reproduit le modèle CSS de l'éditeur (voir `editorCss`) :
 * - `white-space: pre-wrap` : les espaces sont conservés ; une coupure est possible APRÈS une suite d'espaces,
 *   (ou une tabulation, qui avance au prochain taquet), qui reste en fin de ligne sans compter dans le débordement (espaces « suspendus ») ;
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
  /** Adresse du lien qui porte ce texte. */
  href?: string;
}

export interface TextRect {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  /** Rayon des coins. */
  r?: number;
}

export interface LayoutLine {
  top: number;
  height: number;
  baseline: number;
  /** Texte de la ligne, espaces suspendus exclus (comparaison écran / éditeur / PDF). */
  text: string;
  /** Indice du bloc de premier niveau du document qui contient la ligne (coupures de pages, sommaire). */
  block: number;
  /** Ligne d'un titre : ne reste jamais seule en bas de page. */
  head?: boolean;
  /** Repère d'un objet ancré (tableau) : « ligne » de la hauteur de l'objet ; `ref` est son identifiant. */
  ref?: string;
}

/** Formule en ligne placée : tracé `d` (repère de la formule, mm) à l'échelle `k`, coin haut-gauche en (x, y). */
export interface MathItem {
  x: number;
  y: number;
  k: number;
  d: string;
  color: string;
  /** Ligne de base de la ligne qui la porte (affectation à une page, pour les textes qui continuent). */
  base: number;
}

export interface TextLayout {
  width: number;
  height: number;
  fragments: TextFragment[];
  math: MathItem[];
  rects: TextRect[];
  lines: LayoutLine[];
}

/** Tolérance de débordement (mm) : absorbe les arrondis flottants, bien en deçà d'un pixel. */
const EPS = 1e-4;

interface Style {
  font: FontKey;
  size: number; // mm
  color: string;
  /** Décalage vertical (mm, vers le bas) : exposant / indice. */
  shift: number;
  /** Formule en ligne : tracé composé et échelle (corps du bloc / corps de composition). */
  math?: { r: RtMathRender; k: number };
  /** Mots d'un autre corps (aspect d'un titre, taille choisie) : leur ligne prend la hauteur qu'il leur faut. */
  title?: BlockStyle;
  underline?: boolean;
  href?: string;
  strike?: boolean;
  /** Couleur du surlignage. */
  highlight?: string;
}

interface Piece {
  text: string;
  style: Style;
  width: number;
}

type Token =
  | { kind: "word"; pieces: Piece[]; width: number }
  | { kind: "space"; pieces: Piece[]; width: number; tab?: boolean }
  | { kind: "break" };

interface Line {
  items: { kind: "word" | "space"; pieces: Piece[]; width: number; tab?: boolean }[];
  hard: boolean;
}

export interface LayoutOptions {
  /** Couleur du texte courant (hors code et couleurs explicites) : étiquettes sur fond foncé, par exemple. */
  color?: string;
  /** Alignement des blocs qui n'en précisent pas (étiquettes de formes : centré). */
  align?: Align;
  /** Famille qui remplace celle du texte (zone de texte en police supplémentaire, J15) ; le code reste en mono. */
  family?: Family;
  /** Réduction du texte (corps choisi) : la hauteur des repères d'objets, en mm de page, est divisée par ce facteur. */
  embedK?: number;
  /** Interligne des paragraphes (multiple du corps), à la place de celui du style. */
  lead?: number;
}

/** Mise en page réduite ou agrandie d'un facteur k (corps de texte choisi, cellules de tableau). */
export function scaleLayout(l: TextLayout, k: number): TextLayout {
  if (k === 1) return l;
  return {
    width: l.width * k, height: l.height * k, lines: l.lines.map(x => ({ ...x, top: x.top * k, height: x.height * k, baseline: x.baseline * k })),
    fragments: l.fragments.map(fr => ({ ...fr, x: fr.x * k, y: fr.y * k, size: fr.size * k })),
    math: l.math.map(m => ({ ...m, x: m.x * k, y: m.y * k, k: m.k * k, base: m.base * k })),
    rects: l.rects.map(rc => ({ ...rc, x: rc.x * k, y: rc.y * k, w: rc.w * k, h: rc.h * k, ...(rc.r ? { r: rc.r * k } : {}) }))
  };
}

export function layoutRichText(doc: RtDoc, width: number, fonts: FontSet, opts: LayoutOptions = {}): TextLayout {
  const out: TextLayout = { width, height: 0, fragments: [], math: [], rects: [], lines: [] };
  const measure = (text: string, s: Style): number => {
    if (s.math) return s.math.r.w * s.math.k;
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

  const inlineStyle = (block: BlockStyle, marks: RtMark[] = [], inCode = false, math?: RtMathRender): Style => {
    const level = inCode ? undefined : marks.find(m => m.type === "title")?.attrs?.level;
    const pt = inCode ? undefined : marks.find(m => m.type === "size")?.attrs?.size;
    const title = pt ? sizedStyle(block, pt) : level === undefined ? undefined : lookStyle(level);
    const base: BlockStyle = title ? { ...title, color: block.color } : block;
    const has = (t: string) => marks.some(m => m.type === t);
    const code = has("code");
    const family = inCode || code ? "mono" : base.family === "sans" && opts.family ? opts.family : base.family;
    const weight = has("strong") ? 700 : base.weight;
    const color = marks.find(m => m.type === "color")?.attrs?.color ?? (has("link") && !inCode ? LINK_COLOR : code && !inCode ? INLINE_CODE_COLOR : !inCode && opts.color ? opts.color : base.color);
    const script = has("sup") ? SCRIPT.supShift : has("sub") ? SCRIPT.subShift : 0;
    const size = base.size * PT_MM;
    return {
      font: pickFont(family, weight, has("em")), size: script ? size * SCRIPT.scale : size, color, shift: script * size,
      ...(title ? { title } : {}),
      ...(math ? { math: { r: math, k: base.size / INLINE_MATH_PT } } : {}),
      ...(has("underline") || has("link") ? { underline: true } : {}), ...(has("link") ? { href: marks.find(m => m.type === "link")!.attrs?.href ?? "" } : {}), ...(has("strike") ? { strike: true } : {}), ...(has("highlight") ? { highlight: marks.find(m => m.type === "highlight")?.attrs?.color ?? HIGHLIGHT_COLOR } : {})
    };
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
    for (const n0 of nodes) {
      // Formule sans tracé (écrite à la main) : son code, en police de code.
      const n: RtInline = n0.type === "math" && !n0.attrs.render ? { type: "text", text: `$${n0.attrs.tex}$`, marks: [...(n0.marks ?? []), { type: "code" }] } : n0;
      if (n.type === "math") { text += "\uFFFC"; styleAt.push(inlineStyle(base, n.marks, inCode, n.attrs.render!)); continue; }
      if (n.type === "hard_break") { text += "\n"; styleAt.push(inlineStyle(base, [], inCode)); continue; }
      const style = inlineStyle(base, n.marks, inCode);
      // Le trait d'union conditionnel (U+00AD) est invisible avec `hyphens: none` : il n'occupe aucune place.
      const t = (inCode ? n.text.replace(/\t/g, TAB) : n.text).replace(/­/g, "");
      text += t;
      // Police de secours caractère par caractère (même règle que la pile CSS "SPEC Mono","SPEC Sans").
      for (const ch of t) {
        const fb = ch === "\t" ? style.font : fallbackFont(style.font, ch.codePointAt(0)!, fonts);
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
      if (ch === "\t") { tokens.push({ ...token("space", i, i + 1), tab: true } as Token); i++; continue; } // largeur : au placement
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
        if (b === " " || b === "\t" || b === "\n" || canBreak(before, a, b)) { j = next; break; }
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
      if (t.kind === "space" && t.tab) {
        // Comme Chromium : un taquet à moins d'une demi-espace est sauté, la tabulation reste visible.
        const st = t.pieces[0]!.style, half = measure(" ", { ...st, math: undefined }) / 2;
        let w = TAB_STOP - (used % TAB_STOP);
        if (w < half) w += TAB_STOP;
        line.items.push({ ...t, pieces: [{ ...t.pieces[0]!, width: w }], width: w });
        used += w;
        continue;
      }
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

  /** Surlignage, souligné et barré d'un morceau : de fines barres dans `rects` (le surlignage est dessiné sous le texte). */
  const decorate = (p: Piece, x: number, baseline: number): void => {
    const st = p.style, base = st.size / (st.shift ? SCRIPT.scale : 1), t = Math.max(0.12, base * DECO.thickness);
    if (st.highlight) out.rects.unshift({ x, y: baseline + base * DECO.hlTop, w: p.width, h: base * (DECO.hlBottom - DECO.hlTop), fill: st.highlight });
    if (st.underline) out.rects.push({ x, y: baseline + base * DECO.underlineAt, w: p.width, h: t, fill: st.color });
    if (st.strike) out.rects.push({ x, y: baseline + base * DECO.strikeAt, w: p.width, h: t, fill: st.color });
  };

  let curBlock = 0;
  const counters: Record<string, number> = {};

  /* ----- Placement d'un bloc de texte (paragraphe, titre, ligne de code) ----- */

  const textBlock = (nodes: RtInline[], base: BlockStyle, x0: number, top: number, W: number, align: Align, inCode: boolean): number => {
    const lh = snapMm(lineHeightMm(base));
    const baseOff = baselineOffsetMm(base.size, lineHeightMm(base), asc, desc);
    const lines = breakLines(tokenize(nodes, base, inCode), W);
    let lineTop = top;
    lines.forEach((ln, li) => {
      // Comme une ligne CSS : assez haute, au-dessus et au-dessous de la ligne de base, pour chacun de ses morceaux.
      let up = baseOff, down = lh - baseOff;
      for (const it of ln.items) for (const p of it.pieces) {
        const t = p.style.title;
        if (!t || p.style.shift) continue;
        const th = snapMm(lineHeightMm(t)), off = baselineOffsetMm(t.size, lineHeightMm(t), asc, desc);
        up = Math.max(up, off);
        down = Math.max(down, th - off);
      }
      const y0 = lineTop, height = up + down;
      lineTop += height;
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
      const y = y0 + up;
      let frag: TextFragment | null = null;
      let seenWord = false;
      for (const it of items) {
        if (it.kind === "space" && seenWord && extraPerSpace > 0) {
          x += it.width + extraPerSpace * charCount(it.pieces);
          frag = null; // en justification, chaque mot est positionné individuellement
          continue;
        }
        if (it.tab) { // rien à dessiner, sauf soulignement ou surlignage
          decorate(it.pieces[0]!, x, y);
          x += it.width;
          frag = null;
          continue;
        }
        if (it.kind === "word") seenWord = true;
        for (const p of it.pieces) {
          if (p.style.math) {
            const m = p.style.math;
            out.math.push({ x, y: y - m.r.baseline * m.k, k: m.k, d: m.r.d, color: p.style.color, base: y });
            frag = null;
            decorate(p, x, y);
            x += p.width;
            continue;
          }
          const py = y + p.style.shift;
          if (frag && frag.font === p.style.font && frag.color === p.style.color && frag.size === p.style.size && frag.y === py && frag.href === p.style.href) frag.text += p.text;
          else {
            frag = { x, y: py, text: p.text, font: p.style.font, size: p.style.size, color: p.style.color, ...(p.style.href ? { href: p.style.href } : {}) };
            out.fragments.push(frag);
          }
          decorate(p, x, y);
          x += p.width;
        }
      }
      out.lines.push({
        top: y0, height, baseline: y, text: items.map(i => i.pieces.map(p => p.text).join("")).join(""),
        block: curBlock, ...(base === BLOCK_STYLES.h1 || base === BLOCK_STYLES.h2 || base === BLOCK_STYLES.h3 || base === BLOCK_STYLES.h4 ? { head: true } : {})
      });
    });
    return lineTop - top;
  };

  /* ----- Blocs et conteneurs ----- */

  const paragraph: BlockStyle = opts.lead ? { ...BLOCK_STYLES.paragraph, lineHeight: opts.lead } : BLOCK_STYLES.paragraph;
  const blockStyle = (b: RtBlock): BlockStyle =>
    b.type === "heading" ? BLOCK_STYLES[(["h1", "h2", "h3", "h4"] as const)[b.attrs.level - 1]!] : b.type === "code_block" ? BLOCK_STYLES.code : paragraph;

  const spaceBefore = (b: RtBlock): number => (b.type === "rule" ? RULE.space : b.type === "bullet_list" || b.type === "ordered_list" ? LIST.spaceBefore : blockStyle(b).spaceBefore);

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
      case "callout": {
        const st = CALLOUT_STYLE[b.attrs.kind], bx = CALLOUT_BOX, n = (counters[b.attrs.kind] = (counters[b.attrs.kind] ?? 0) + 1);
        const padY = snapMm(bx.padY), ix = x0 + bx.bar + bx.padX, iw = Math.max(0, W - bx.bar - 2 * bx.padX);
        const bg: TextRect = { x: x0, y: top, w: W, h: 0, fill: st.bg }, bar: TextRect = { x: x0, y: top, w: bx.bar, h: 0, fill: st.color };
        out.rects.push(bg, bar);
        const title: BlockStyle = { family: "sans", weight: 700, size: bx.titleSize, lineHeight: bx.titleLine, color: st.color, spaceBefore: 0 };
        const li = out.lines.length;
        const th = textBlock([{ type: "text", text: `${st.label} ${n}${b.attrs.title ? ` — ${b.attrs.title}` : ""}` }], title, ix, top + padY, iw, "left", false);
        if (out.lines[li]) out.lines[li]!.head = true; // le titre reste avec la première ligne qui le suit
        const ch = container(b.content, ix, top + padY + th + snapMm(bx.gap), iw, 0);
        bg.h = bar.h = padY * 2 + th + snapMm(bx.gap) + ch;
        return bg.h;
      }
      case "embed": {
        const h = Math.max(0, b.attrs.h) / (opts.embedK ?? 1);
        out.lines.push({ top, height: h, baseline: top + h, text: "", block: curBlock, ref: b.attrs.ref });
        return h;
      }
      case "code_block": {
        // Le même moteur que l'objet « code » ; seules les hauteurs suivent les arrondis du navigateur, comme le reste du texte.
        const p = textCode(b.attrs, (b.content ?? []).map(t => t.text).join("")), g = codeGrid(p, W, fonts), m = fonts["mono-regular"];
        const st: BlockStyle = { ...BLOCK_STYLES.code, size: g.size / PT_MM }, pad = snapMm(CODE_BLOCK.pad), lh = snapMm(lineHeightMm(st));
        const off = baselineOffsetMm(st.size, lineHeightMm(st), m.ascent / m.unitsPerEm, m.descent / m.unitsPerEm), at = (r: number) => top + pad + r * lh;
        const h = 2 * pad + g.rows.length * lh;
        out.rects.push({ x: x0, y: top, w: W, h, fill: CODE_BLOCK.background, stroke: CODE_BLOCK.border, strokeWidth: CODE_BLOCK.borderWidth, r: CODE_BLOCK.radius });
        if (g.gutter) out.rects.push({ x: x0 + gutterX(g), y: top + 0.6, w: CODE_BLOCK.rule, h: h - 1.2, fill: CODE_BLOCK.border });
        out.fragments.push(...gridFragments(g, fonts, r => at(r) + off, x0));
        g.rows.forEach((row, r) => out.lines.push({ top: at(r), height: lh, baseline: at(r) + off, text: (row.no === null ? "  " : "") + row.runs.map(c => c.text).join(""), block: curBlock }));
        return h;
      }
      case "rule":
        out.rects.push({ x: x0, y: top, w: W, h: RULE.h, fill: RULE.color });
        return RULE.h;
      case "bullet_list":
      case "ordered_list": {
        const ordered = b.type === "ordered_list";
        const start = ordered ? Math.floor(b.attrs?.order ?? 1) : 1;
        const cx = x0 + LIST.indent, cw = Math.max(0, W - LIST.indent);
        let y = top;
        b.content.forEach((li: RtListItem, i) => {
          if (i > 0) y += snapMm(LIST.itemSpace);
          const task = typeof li.attrs?.checked === "boolean" ? li.attrs.checked : null;
          const marker = task !== null ? "" : ordered ? `${start + i}.` : LIST.bullets[Math.min(depth, LIST.bullets.length - 1)]!;
          const linesBefore = out.lines.length;
          const h = container(li.content, cx, y, cw, ordered ? depth : depth + 1);
          // Le marqueur est aligné sur la PREMIÈRE ligne de l'élément, au style paragraphe (comme ::before).
          const p = paragraph, s: Style = { font: pickFont(opts.family ?? "sans", 400, false), size: p.size * PT_MM, color: opts.color ?? p.color, shift: 0 };
          const base = baselineOffsetMm(p.size, lineHeightMm(p), asc, desc);
          const firstTop = out.lines[linesBefore]?.top ?? y;
          if (task !== null) {
            const side = p.size * PT_MM * TASK.box, hw = TASK.stroke / 2;
            out.rects.push({ x: cx - LIST.markerGap - side + hw, y: firstTop + (lineHeightMm(p) - side) / 2 + hw, w: side - TASK.stroke, h: side - TASK.stroke, fill: task ? TASK.on : TASK.off, stroke: TASK.line, strokeWidth: TASK.stroke });
          } else out.fragments.push({ x: cx - LIST.markerGap - measure(marker, s), y: firstTop + base, text: marker, font: s.font, size: s.size, color: s.color });
          y += h;
        });
        return y - top;
      }
    }
  };

  // Blocs de premier niveau (comme `container`), en notant lequel contient chaque ligne.
  let y = 0;
  let hideBelow = 0, shown = 0; // niveau du titre replié en cours (0 : aucun)
  doc.content.forEach((b, i) => {
    curBlock = i;
    if (b.type === "heading") {
      if (hideBelow && b.attrs.level <= hideBelow) hideBelow = 0;
      if (!hideBelow && b.attrs.folded === true) { hideBelow = b.attrs.level; }
      else if (hideBelow) return;
    } else if (hideBelow && b.type !== "embed") return; // un repère d'objet garde sa place : l'objet ne se perd pas
    if (shown++ > 0) y += snapMm(spaceBefore(b));
    y += block(b, 0, y, width, 0);
  });
  out.height = y;
  return out;
}

/* ---------- Coupure en pages (flux de texte) ---------- */

/** Début de chaque partie après la première : ordonnée de sa première ligne et indice de son bloc de premier niveau. */
export type FlowBreak = [y: number, block: number];

/**
 * Coupures d'un texte qui continue de page en page. `avail(i)` : hauteur (mm) disponible pour la partie i. On coupe
 * entre deux lignes, jamais après un titre qui resterait seul en bas de page ni au milieu d'un titre.
 */
export function flowBreaks(lines: LayoutLine[], avail: (part: number) => number): FlowBreak[] {
  const out: FlowBreak[] = [];
  let start = 0;
  while (start < lines.length && out.length < 500) {
    const limit = lines[start]!.top + avail(out.length);
    let j = start;
    while (j < lines.length && lines[j]!.top + lines[j]!.height <= limit + EPS) j++;
    if (j >= lines.length) break;
    if (j === start) j++; // même une ligne qui ne tient pas est posée : on avance toujours
    for (;;) {
      if (j > start + 1 && lines[j]!.head && lines[j - 1]!.block === lines[j]!.block) j--; // pas au milieu d'un titre
      else if (j > start + 1 && lines[j - 1]!.head) j--; // pas de titre seul en bas
      else break;
    }
    out.push([lines[j]!.top, lines[j]!.block]);
    start = j;
  }
  return out;
}

/** Partie [from, to) d'une mise en page (ordonnées de lignes), recalée en haut : lignes, textes et fonds coupés. */
export function sliceLayout(l: TextLayout, from: number, to: number): TextLayout {
  const keep = l.lines.filter(x => x.top >= from - EPS && x.top < to - EPS);
  const bottom = keep.length ? keep[keep.length - 1]!.top + keep[keep.length - 1]!.height : from;
  const rects: TextRect[] = [];
  for (const r of l.rects) {
    const y0 = Math.max(r.y, from), y1 = Math.min(r.y + r.h, to);
    if (y1 - y0 > EPS) rects.push({ ...r, y: y0 - from, h: y1 - y0, ...(r.r && y1 - y0 < r.h - EPS ? { r: 0 } : {}) }); // coupé par la page : coins droits
  }
  return {
    width: l.width, height: bottom - from, rects,
    math: l.math.filter(m => m.base >= from - EPS && m.base < to - EPS).map(m => ({ ...m, y: m.y - from, base: m.base - from })),
    lines: keep.map(x => ({ ...x, top: x.top - from, baseline: x.baseline - from })),
    fragments: l.fragments.filter(f => f.y >= from - EPS && f.y < to - EPS).map(f => ({ ...f, y: f.y - from }))
  };
}


const charCount = (pieces: Piece[]): number => pieces.reduce((s, p) => s + Array.from(p.text).length, 0);

/** Formules en ligne d'une mise en page, en chemins de scène (remplis de la couleur du texte), décalées de (dx, dy). */
export function mathPaths(l: TextLayout, dx = 0, dy = 0): ScenePath[] {
  return l.math.map(m => ({
    d: normalizePath(m.d, [m.k, 0, 0, m.k, m.x + dx, m.y + dy]), fill: m.color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt" as const, opacity: 1
  }));
}
