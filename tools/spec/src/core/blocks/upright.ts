import { connectorProps, isFree, resolveEnd } from "../connectors/connectors.ts";
import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { analogPlaces, orientAnalog, type Turn } from "./analog.ts";
import { blockProps } from "./blocks.ts";

/**
 * Redressement automatique des composants analogiques : chacun se tourne (ou se retourne) seul pour que ses bornes
 * câblées regardent leurs fils. Sans lui, il faudrait faire pivoter chaque résistance, chaque transistor à la main
 * après avoir tiré les fils.
 *
 * Critère : la somme des distances (en L) entre chaque borne câblée et l'autre bout de son fil. À longueur égale, on
 * préfère la position d'origine (sans quart de tour ni miroir), d'où « redresser » : le composant revient droit dès que
 * rien ne le justifie autrement. La case « Redressement automatique » du panneau (`pinned`) le coupe pour un composant.
 * Tourner ou retourner à la main n'y change rien : le composant reprend aussitôt la meilleure orientation.
 */

/** Symboles qui ne se tournent jamais : la masse pend, l'alimentation se dresse. */
const UPRIGHT_ONLY = new Set(["ground", "vdd", "vee"]);
/** Coût d'un quart de tour, d'un miroir (mm) : de quoi départager deux orientations de même longueur de fil. */
const TURN_COST = 0.3, FLIP_COST = 0.3;
const TURNS: Turn[] = [0, 90, 180, 270];

const movable = (o: SpecObject | undefined): o is SpecObject => {
  if (!o || o.type !== "block" || o.locked || o.rot !== 0) return false;
  const p = blockProps(o);
  return !!p.symbol && !p.pinned && !UPRIGHT_ONLY.has(p.symbol);
};

const penalty = (turn: Turn, flip: boolean) => Math.min(turn / 90, 4 - turn / 90) % 4 * TURN_COST + (flip ? FLIP_COST : 0);

/** Redresse les composants du document ; renvoie le nombre de composants tournés. */
export function uprightAnalog(doc: SpecDocument): number {
  const connectors = Object.values(doc.objects).filter(o => o.type === "connector");
  if (!connectors.length) return 0;
  const get = (id: Id) => doc.objects[id];
  let changed = 0;
  for (let pass = 0; pass < 3; pass++) {
    // Bornes câblées de chaque composant : port → autres bouts de ses fils (repère de la page).
    const wired = new Map<Id, Map<string, { x: number; y: number }[]>>();
    for (const c of connectors) {
      const cp = connectorProps(c);
      for (const [mine, other] of [[cp.from, cp.to], [cp.to, cp.from]] as const) {
        if (isFree(mine) || !("port" in mine) || !movable(get(mine.obj))) continue;
        if (!isFree(other) && "obj" in other && other.obj === mine.obj) continue;
        const at = resolveEnd(get, other);
        if (!at) continue;
        const ports = wired.get(mine.obj) ?? new Map();
        ports.set(mine.port, [...(ports.get(mine.port) ?? []), { x: at.x, y: at.y }]);
        wired.set(mine.obj, ports);
      }
    }
    let moved = 0;
    for (const [id, ports] of wired) {
      const o = doc.objects[id]!, p = blockProps(o);
      const cost = (turn: Turn, flip: boolean): number => {
        const probe: SpecObject = { ...o, props: { ...o.props } };
        orientAnalog(probe, turn, flip);
        let d = penalty(turn, flip);
        for (const pl of analogPlaces(probe)) {
          for (const t of ports.get(pl.port.id) ?? []) d += Math.abs(probe.x + pl.x - t.x) + Math.abs(probe.y + pl.y - t.y);
        }
        return d;
      };
      const here = cost((p.turn ?? 0) as Turn, !!p.flip);
      let best: { turn: Turn; flip: boolean; d: number } | null = null;
      // Transistors, amplificateurs : ils ne se couchent pas (la grille reste à gauche ou à droite), ils se retournent.
      const upright = p.ports.length >= 3;
      for (const flip of [false, true]) for (const turn of TURNS) {
        if (upright && turn % 180) continue;
        const d = cost(turn, flip);
        if (!best || d < best.d - 1e-9) best = { turn, flip, d };
      }
      if (best && best.d < here - 1e-6 && (best.turn !== (p.turn ?? 0) || best.flip !== !!p.flip)) {
        orientAnalog(o, best.turn, best.flip);
        moved++;
      }
    }
    changed += moved;
    if (!moved) break;
  }
  return changed;
}
