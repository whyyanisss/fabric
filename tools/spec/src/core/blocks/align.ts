import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { blockProps, portPlaces, portRange, type Port } from "./blocks.ts";
import { connectorProps, resolveEnd } from "../connectors/connectors.ts";

/**
 * Fils droits : aligner les ports reliés pour éviter les coudes inutiles. Deux moyens, au choix du concepteur :
 * - déplacer les PORTS d'un bloc en face des extrémités qui leur font face (le bloc ne bouge pas) ;
 * - déplacer le BLOC (verticalement ou horizontalement) pour redresser le plus grand nombre de ses fils.
 * Seuls les fils dont l'autre extrémité est en face du port comptent (à gauche d'un port gauche, etc.).
 */

const r2 = (v: number) => Math.round(v * 100) / 100;
const MIN_GAP = 2; // écart minimal entre deux ports d'un même côté (mm)

interface Link { port: Port; other: { x: number; y: number }; wire: SpecObject }

/** Fils reliés aux ports d'un bloc (non tourné), avec la position de leur autre extrémité si elle lui fait face. */
function facingLinks(doc: SpecDocument, o: SpecObject, onlyWire?: Id): Link[] {
  if (o.rot) return [];
  const get = (id: Id) => doc.objects[id], places = portPlaces(o), out: Link[] = [];
  for (const c of Object.values(doc.objects)) {
    if (c.type !== "connector" || c.page !== o.page || (onlyWire && c.id !== onlyWire)) continue;
    const cp = connectorProps(c);
    for (const [mine, theirs] of [[cp.from, cp.to], [cp.to, cp.from]] as const) {
      if (!mine || !("obj" in mine) || mine.obj !== o.id || !("port" in mine)) continue;
      const pl = places.find(q => q.port.id === mine.port), e = resolveEnd(get, theirs);
      if (!pl || !e) continue;
      const px = o.x + pl.x, py = o.y + pl.y;
      const faces = pl.port.side === "left" ? e.x < px - 1e-6 : pl.port.side === "right" ? e.x > px + 1e-6 : pl.port.side === "top" ? e.y < py - 1e-6 : e.y > py + 1e-6;
      if (faces) out.push({ port: pl.port, other: { x: e.x, y: e.y }, wire: c });
    }
  }
  return out;
}

/** Positions voulues pour les ports d'un bloc (ceux qu'on peut aligner sans sortir du côté ni toucher un voisin). */
function targets(o: SpecObject, links: Link[]): Map<string, number> {
  const p = blockProps(o), places = portPlaces(o), want = new Map<string, number>();
  for (const l of links) {
    if (want.has(l.port.id)) continue; // un port relié à plusieurs fils : le premier décide
    const vertical = l.port.side === "left" || l.port.side === "right";
    const v = r2(vertical ? l.other.y - o.y : l.other.x - o.x), [lo, hi] = portRange(o, l.port.side);
    if (v < lo - 1e-6 || v > hi + 1e-6) continue;
    want.set(l.port.id, v);
  }
  // Pas deux ports d'un même côté à moins de 2 mm (les ports non alignés gardent leur place).
  for (const side of ["left", "right", "top", "bottom"] as const) {
    const pos = (pt: Port) => want.get(pt.id) ?? (side === "left" || side === "right" ? places.find(q => q.port.id === pt.id)!.y : places.find(q => q.port.id === pt.id)!.x);
    const list = p.ports.filter(pt => pt.side === side);
    for (const pt of list) {
      if (!want.has(pt.id)) continue;
      if (list.some(q => q !== pt && Math.abs(pos(q) - pos(pt)) < MIN_GAP - 1e-6 && (!want.has(q.id) || q.id < pt.id))) want.delete(pt.id);
    }
  }
  return want;
}

/** Positions qui rendraient droits les fils des ports d'un bloc (aimant quand on glisse un port à la main). */
export function alignTargets(doc: SpecDocument, blockId: Id): Map<string, number> {
  const o = doc.objects[blockId];
  return o && o.type === "block" ? targets(o, facingLinks(doc, o)) : new Map();
}

/** Aligne les ports d'un bloc sur les fils qui leur font face ; renvoie le nombre de ports déplacés. */
export function alignPorts(doc: SpecDocument, blockId: Id, onlyWire?: Id): number {
  const o = doc.objects[blockId];
  if (!o || o.type !== "block" || blockProps(o).symbol) return 0; // les bornes d'un symbole sont fixes
  const want = targets(o, facingLinks(doc, o, onlyWire));
  if (!want.size) return 0;
  let n = 0;
  const places = portPlaces(o);
  const ports = blockProps(o).ports.map(pt => {
    const v = want.get(pt.id), pl = places.find(q => q.port.id === pt.id);
    if (v === undefined || !pl) return pt;
    // Déjà en face : rien à fixer (le port garde sa répartition automatique).
    if (Math.abs((pt.side === "left" || pt.side === "right" ? pl.y : pl.x) - v) < 0.01) return pt;
    n++;
    return { ...pt, at: v };
  });
  if (n) o.props = { ...o.props, ports };
  return n;
}

/**
 * Déplacement du bloc qui redresse le plus de fils : le décalage vertical (ports gauche / droite) ou horizontal
 * (ports haut / bas) le plus fréquent, le plus petit à égalité. null si aucun fil ne lui fait face.
 */
export function blockShift(doc: SpecDocument, blockId: Id): { dx: number; dy: number; count: number } | null {
  const o = doc.objects[blockId];
  if (!o || o.type !== "block") return null;
  const places = portPlaces(o), votes = new Map<string, { dx: number; dy: number; count: number }>();
  for (const l of facingLinks(doc, o)) {
    const pl = places.find(q => q.port.id === l.port.id)!, vertical = l.port.side === "left" || l.port.side === "right";
    const d = vertical ? { dx: 0, dy: r2(l.other.y - (o.y + pl.y)) } : { dx: r2(l.other.x - (o.x + pl.x)), dy: 0 };
    if (!d.dx && !d.dy) continue;
    const k = `${d.dx}:${d.dy}`, v = votes.get(k) ?? { ...d, count: 0 };
    v.count++;
    votes.set(k, v);
  }
  let best: { dx: number; dy: number; count: number } | null = null;
  for (const v of votes.values()) if (!best || v.count > best.count || (v.count === best.count && Math.abs(v.dx) + Math.abs(v.dy) < Math.abs(best.dx) + Math.abs(best.dy))) best = v;
  return best;
}

/** Redresse un fil : le port d'arrivée s'aligne sur le départ, sinon le port de départ sur l'arrivée. */
export function straightenWire(doc: SpecDocument, wireId: Id): boolean {
  const c = doc.objects[wireId];
  if (!c || c.type !== "connector") return false;
  const cp = connectorProps(c);
  for (const end of [cp.to, cp.from]) if (end && "port" in end && alignPorts(doc, end.obj, wireId)) return true;
  return false;
}

/** Revient à la répartition automatique des ports d'un bloc ; renvoie le nombre de ports concernés. */
export function resetPorts(o: SpecObject): number {
  const p = blockProps(o), n = p.ports.filter(pt => pt.at !== undefined).length;
  if (n) o.props = { ...o.props, ports: p.ports.map(({ at: _a, ...pt }) => pt) };
  return n;
}
