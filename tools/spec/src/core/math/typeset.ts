import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor, type LiteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js";
import "mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js";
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
      InputJax: new TeX({ packages: ["base", "ams", "newcommand", "noundefined"], formatError: (_: unknown, err: Error) => { throw err; } }),
      OutputJax: new SVG({ fontCache: "none" })
    });
    engine = { adaptor, doc };
  }
  return engine;
}

/**
 * Compose une formule. Unités MathJax : 1000 par em ; un em vaut le corps (`size` pt). Lève une erreur lisible
 * si le TeX est invalide (commande inconnue, accolade manquante).
 */
export function typeset(tex: string, display: boolean, size = DEFAULT_MATH_SIZE): MathRender {
  const { adaptor, doc } = jax();
  let node: unknown;
  try {
    node = doc.convert(tex, { display });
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
  // Parcours de l'arbre : composition des transformations, chemins et rectangles.
  const walk = (n: unknown, m: Matrix) => {
    const kind = adaptor.kind(n as never);
    if (kind === "#text" || kind === "#comment") return;
    const here = multiply(m, parseTransform(adaptor.getAttribute(n as never, "transform") as string | null));
    if (kind === "path") {
      const pd = adaptor.getAttribute(n as never, "d") as string | null;
      if (pd) d += normalizePath(pd, here);
    } else if (kind === "rect") {
      const g = (a: string) => Number(adaptor.getAttribute(n as never, a) ?? 0);
      d += rectPath(g("x"), g("y"), g("width"), g("height"), here);
    }
    for (const c of adaptor.childNodes(n as never) as unknown[]) walk(c, here);
  };
  // Repère final : unités MathJax → mm, origine au coin haut-gauche de la boîte.
  const root: Matrix = multiply([k, 0, 0, k, -minX * k, -minY * k], IDENTITY);
  for (const c of adaptor.childNodes(svg) as unknown[]) walk(c, root);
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

