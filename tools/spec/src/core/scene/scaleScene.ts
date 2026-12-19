import { place } from "../filetree/filetree.ts";
import type { TextFragment } from "../text/layout.ts";
import type { ScenePath } from "../shapes/shapes.ts";

/** Scène agrandie ou réduite d'un facteur k (taille du texte d'un objet qui suit son contenu : tout grandit avec lui). */
export function scaleScene(s: { paths: ScenePath[]; fragments: TextFragment[]; height: number }, k: number): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  if (k === 1) return s;
  return {
    paths: s.paths.map(p => ({ ...p, d: place(p.d, k, 0, 0), width: p.width * k, dash: p.dash && p.dash.map(v => v * k) })),
    fragments: s.fragments.map(f => ({ ...f, x: f.x * k, y: f.y * k, size: f.size * k })),
    height: s.height * k
  };
}
