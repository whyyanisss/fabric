import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor, type LiteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js";
import "mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js";
import "mathjax-full/js/input/tex/html/HtmlConfiguration.js";
import type { SpecObject } from "../model/types.ts";
import { IDENTITY, multiply, normalizePath, parseTransform, rectPath, type Matrix } from "../geometry/paths.ts";
import { PT_MM } from "../text/styles.ts";

import { DEFAULT_MATH_SIZE, mathProps, type MathRender } from "./math.ts";

/**
 * Composition des formules par MathJax (chargé seulement là où l'on saisit une formule : webview, scripts, tests).
 * Le dessin (`math.ts`) n'en dépend pas.
 */
let engine: { adaptor: LiteAdaptor; doc: ReturnType<typeof mathjax.document> } | null = null;
function jax() {
  if (!engine) {
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const doc = mathjax.document("", {
      InputJax: new TeX({ packages: ["base", "ams", "newcommand", "noundefined", "html"], formatError: (_: unknown, err: Error) => { throw err; } }),
      OutputJax: new SVG({ fontCache: "none" })
    });
    engine = { adaptor, doc };
  }
  return engine;
}

/** Place d'un élément repéré dans une formule composée (mm, repère de l'objet). */
export interface MarkBox extends Box {
  /** Ligne de base et corps (mm) à cet endroit : plus petits dans un exposant. */
  base: number;
  em: number;
}

interface Box { x0: number; y0: number; x1: number; y1: number }

/** Étend une boîte aux points d'un chemin M/L/C/Z absolu. */
function extend(b: Box, path: string): void {
  const v = path.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)?.map(Number) ?? [];
  for (let i = 0; i + 1 < v.length; i += 2) {
    b.x0 = Math.min(b.x0, v[i]!); b.x1 = Math.max(b.x1, v[i]!);
    b.y0 = Math.min(b.y0, v[i + 1]!); b.y1 = Math.max(b.y1, v[i + 1]!);
  }
}
const bounds = (path: string): Box => { const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; extend(b, path); return b; };

/** Trait étiré coupé par son cadre : chaque contour devient un rectangle (les bouts arrondis sont hors du cadre). */
function clipped(path: string, c: Box): string {
  return path.split(/(?=M)/).map(p => {
    const b = bounds(p), x0 = Math.max(b.x0, c.x0), y0 = Math.max(b.y0, c.y0), x1 = Math.min(b.x1, c.x1), y1 = Math.min(b.y1, c.y1);
    return x1 > x0 && y1 > y0 ? rectPath(x0, y0, x1 - x0, y1 - y0) : "";
  }).join("");
}

/** Accents du texte droit : la police de MathJax ne contient pas les lettres accentuées, on les compose. */
const ACCENTS: Record<string, string> = { "\u0300": "\\grave", "\u0301": "\\acute", "\u0302": "\\hat", "\u0308": "\\ddot", "\u0303": "\\tilde" };
function accents(tex: string): string {
  return tex.replace(/\\text\{([^{}\\$]*)\}/g, (all, body: string) => {
    if (!/[^\x00-\x7f]/.test(body)) return all;
    let out = "", run = "";
    const flush = () => { if (run) out += `\\text{${run}}`; run = ""; };
    for (const c of body.replace(/œ/g, "oe").replace(/Œ/g, "OE").replace(/’/g, "'")) {
      const [base, mark] = c.normalize("NFD"), over = mark ? ACCENTS[mark] : undefined;
      if (over) { flush(); out += `${over}{\\text{${base}}}`; }
      else if (mark === "\u0327") { flush(); out += `\\rlap{\\hspace{0.12em}\\lower{0.2em}{\\scriptstyle\\text{,}}}\\text{${base}}`; }
      else run += c;
    }
    flush();
    return `{${out}}`;
  });
}

/**
 * Compose une formule. Unités MathJax : 1000 par em ; un em vaut le corps (`size` pt). Lève une erreur lisible
 * si le TeX est invalide (commande inconnue, accolade manquante).
 */
export function typeset(tex: string, display: boolean, size = DEFAULT_MATH_SIZE): MathRender {
  return compose(tex, display, size);
}

/**
 * Comme `typeset`, pour une source dont les éléments portent une classe (`\class{i12}{x}`, voir tree.ts) : donne en
 * plus la place de chacun. Le dessin est le même que sans les classes.
 */
export function typesetMarked(tex: string, display: boolean, size = DEFAULT_MATH_SIZE): { render: MathRender; boxes: Map<string, MarkBox> } {
  const boxes = new Map<string, MarkBox>();
  return { render: compose(tex, display, size, boxes), boxes };
}

function compose(tex: string, display: boolean, size: number, boxes?: Map<string, MarkBox>): MathRender {
  const { adaptor, doc } = jax();
  let node: unknown;
  try {
    node = doc.convert(accents(tex), { display });
  } catch (e) {
    // MathJax lève un objet { id, message } (pas une Error) : on le transforme en erreur ordinaire.
    throw new Error((e as { message?: string }).message ?? String(e));
  }
  const svg = adaptor.firstChild(node as never) as never;
  const err = adaptor.getAttribute(svg, "data-mjx-error") as string | null;
  if (err) throw new Error(err);
  const vb = String(adaptor.getAttribute(svg, "viewBox") ?? "0 0 0 0").split(/\s+/).map(Number);
  const [minX, minY, vw, vh] = vb as [number, number, number, number];
  const k = (size * PT_MM) / 1000;
  let d = "";
  /** Ajoute un tracé, et étend la place des éléments repérés qui le contiennent. */
  const draw = (path: string, marks: MarkBox[]) => {
    d += path;
    for (const b of marks) extend(b, path);
  };
  // Parcours de l'arbre : composition des transformations, chemins et rectangles.
  const walk = (n: unknown, m: Matrix, marks: MarkBox[], clip?: Box) => {
    const kind = adaptor.kind(n as never);
    if (kind === "#text" || kind === "#comment") return;
    let here = multiply(m, parseTransform(adaptor.getAttribute(n as never, "transform") as string | null));
    if (kind === "svg") {
      // Partie étirable (barre de complément, milieu d'une accolade…) : un trait étiré, coupé par son cadre.
      const a = (name: string) => Number(adaptor.getAttribute(n as never, name) ?? 0);
      const [vx, vy, w, h] = String(adaptor.getAttribute(n as never, "viewBox") ?? "0 0 0 0").split(/\s+/).map(Number) as [number, number, number, number];
      here = multiply(here, [1, 0, 0, 1, a("x") - vx, a("y") - vy]);
      clip = bounds(rectPath(vx, vy, w, h, here));
    }
    const cls = boxes ? (adaptor.getAttribute(n as never, "class") as string | null) : null;
    for (const c of cls?.split(/\s+/).filter(Boolean) ?? []) {
      let b = boxes!.get(c);
      if (!b) boxes!.set(c, b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, base: here[5], em: Math.abs(here[0]) * 1000 });
      marks = [...marks, b];
    }
    if (kind === "path") {
      const pd = adaptor.getAttribute(n as never, "d") as string | null;
      if (pd) draw(clip ? clipped(normalizePath(pd, here), clip) : normalizePath(pd, here), marks);
    } else if (kind === "rect") {
      const g = (a: string) => Number(adaptor.getAttribute(n as never, a) ?? 0);
      draw(rectPath(g("x"), g("y"), g("width"), g("height"), here), marks);
    }
    for (const c of adaptor.childNodes(n as never) as unknown[]) walk(c, here, marks, clip);
  };
  // Repère final : unités MathJax → mm, origine au coin haut-gauche de la boîte.
  const root: Matrix = multiply([k, 0, 0, k, -minX * k, -minY * k], IDENTITY);
  for (const c of adaptor.childNodes(svg) as unknown[]) walk(c, root, []);
  // Élément sans encre (espace) : pas de place mesurable.
  for (const [c, b] of boxes ?? []) if (b.x0 > b.x1) boxes!.delete(c);
  return { w: +(vw * k).toFixed(4), h: +(vh * k).toFixed(4), baseline: +(-minY * k).toFixed(4), d };
}

/** Propriétés d'une formule recomposées (taille de l'objet = taille de la formule). Garde l'ancien rendu en cas d'erreur. */
export function retypeset(o: SpecObject): void {
  const p = mathProps(o);
  try {
    const r = typeset(p.tex, p.display, p.size ?? DEFAULT_MATH_SIZE);
    const { error: _e, ...rest } = p;
    o.props = { ...rest, render: r } as unknown as Record<string, unknown>;
    o.w = r.w; o.h = r.h;
  } catch (e) {
    o.props = { ...p, error: (e as Error).message } as unknown as Record<string, unknown>;
  }
}

