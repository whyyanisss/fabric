import type { SpecDocument, SpecObject } from "../model/types.ts";
import type { FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { boundsOf } from "../model/objectOps.ts";
import { blockScene } from "../blocks/blocks.ts";
import { stateScene } from "../fsm/fsm.ts";
import { connectorProps, connectorScene, type ConnectorProps } from "./connectors.ts";

/**
 * Textes des fils sans chevauchement. La largeur de bus et l'étiquette (ou la condition d'une transition) de chaque
 * fil sont essayées à leur place normale, puis décalées de 1,5 à 6 mm dans huit directions : la première place libre
 * est retenue (ni nom de port, ni texte d'un autre fil, ni objet, ni autre fil). Le décalage est enregistré dans le
 * fil (`nudge`) : l'écran et les exports donnent le même dessin. Les objets tournés sont ignorés (ils gardent leur
 * boîte englobante comme obstacle).
 */

interface Rect { x: number; y: number; w: number; h: number }
const hit = (a: Rect, b: Rect, m = 0.15) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;

function textRect(f: TextFragment, fonts: FontSet, ox: number, oy: number): Rect {
  const m = fonts[f.font], k = f.size / m.unitsPerEm, w = m.advance(f.text) * k, asc = m.ascent * k, desc = Math.abs(m.descent) * k;
  return { x: ox + f.x, y: oy + f.y - asc, w, h: asc + desc };
}

/** Segments d'un fil (repère de la page), en rectangles fins. */
function wireRects(o: SpecObject): Rect[] {
  const pts = connectorProps(o).points ?? [], out: Rect[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
    out.push({ x: o.x + Math.min(ax, bx) - 0.2, y: o.y + Math.min(ay, by) - 0.2, w: Math.abs(bx - ax) + 0.4, h: Math.abs(by - ay) + 0.4 });
  }
  return out;
}

const STEPS = [1.5, 3, 4.5, 6];
const DIRS: [number, number][] = [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]];
const CANDIDATES: [number, number][] = [[0, 0], ...STEPS.flatMap(s => DIRS.map(([dx, dy]): [number, number] => [dx * s, dy * s]))];

/** Recalcule les décalages des textes des fils de tout le document ; renvoie le nombre de fils modifiés. */
export function declutterConnectors(doc: SpecDocument, fonts: FontSet): number {
  let changed = 0;
  for (const page of doc.pages) {
    const objs = page.order.map(id => doc.objects[id]).filter((o): o is SpecObject => !!o && !o.hidden);
    const wires = objs.filter(o => o.type === "connector");
    if (!wires.some(w => { const p = connectorProps(w); return p.label || (p.bus ?? 1) > 1 || p.nudge; })) continue;
    // Obstacles fixes : objets (boîte), noms des ports et textes des états (souvent hors de la boîte).
    const solid: Rect[] = [];
    for (const o of objs) {
      if (o.type === "connector") continue;
      solid.push(boundsOf(o));
      if (o.rot) continue;
      const frags = o.type === "block" ? blockScene(o, fonts).fragments : o.type === "state" ? stateScene(o, fonts).fragments : [];
      for (const f of frags) solid.push(textRect(f, fonts, o.x, o.y));
    }
    const segs = new Map(wires.map(w => [w.id, wireRects(w)]));
    const placed: Rect[] = [];
    for (const w of wires) {
      const p = connectorProps(w);
      const sc = connectorScene({ ...w, props: { ...w.props, nudge: undefined } }, fonts);
      const others = wires.filter(x => x !== w).flatMap(x => segs.get(x.id)!);
      const next: NonNullable<ConnectorProps["nudge"]> = {};
      for (const role of ["bus", "label"] as const) {
        const frag = sc.fragments.find(f => f.role === role);
        if (!frag) continue;
        const r0 = textRect(frag, fonts, w.x, w.y);
        const near = (r: Rect) => solid.concat(others, placed).filter(o => hit(o, { x: r.x - 7, y: r.y - 7, w: r.w + 14, h: r.h + 14 }, 0));
        const obstacles = near(r0);
        let best: [number, number] = [0, 0];
        for (const [dx, dy] of CANDIDATES) {
          const r = { x: r0.x + dx, y: r0.y + dy, w: r0.w, h: r0.h };
          if (!obstacles.some(o => hit(o, r))) { best = [dx, dy]; break; }
        }
        if (best[0] || best[1]) next[role] = best;
        placed.push({ x: r0.x + best[0], y: r0.y + best[1], w: r0.w, h: r0.h });
      }
      const nudge = Object.keys(next).length ? next : undefined;
      if (JSON.stringify(nudge) !== JSON.stringify(p.nudge)) {
        const props = { ...w.props, nudge };
        if (!nudge) delete props.nudge;
        w.props = props;
        changed++;
      }
    }
  }
  return changed;
}
