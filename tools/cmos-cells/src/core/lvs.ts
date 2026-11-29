import type { Box, ExtractedTransistor, Extraction } from "./extract.ts";
import type { Circuit } from "./schematic.ts";
import type { Layout } from "./types.ts";

/**
 * Comparaison layout / schéma (LVS).
 *
 * Verdict : on cherche une correspondance exacte entre les transistors du schéma et ceux extraits du layout (type, W,
 * L, grille, source et drain interchangeables), les ports étant reconnus à leurs étiquettes. Les bulks ne sont pas
 * comparés (le layout n'a pas de prises de substrat).
 *
 * Diagnostic quand elle échoue : pour un layout placé depuis le schéma, on sait quel groupe de formes est quel
 * transistor ; on peut donc nommer les liaisons manquantes (avec des fils guides) et les courts-circuits.
 */

export interface LvsIssue {
  kind: "open" | "short" | "device" | "port" | "fault" | "structure";
  message: string;
  shapes: string[];
}

export interface FlyLine { net: string; x1: number; y1: number; x2: number; y2: number }

export interface Lvs {
  match: boolean;
  issues: LvsIssue[];
  flylines: FlyLine[];
}

type SchTr = Circuit["transistors"][number];
const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const kindName = (k: string) => k.toUpperCase();

export function lvs(c: Circuit, x: Extraction, layout: Layout): Lvs {
  const issues: LvsIssue[] = [], flylines: FlyLine[] = [];
  const done = () => ({ match: !issues.length, issues, flylines });
  if (!c.transistors.length) { issues.push({ kind: "structure", message: "Le schéma ne contient aucun transistor.", shapes: [] }); return done(); }
  if (c.erc.some(e => e.level === "error")) issues.push({ kind: "structure", message: "Le schéma a des erreurs (onglet ERC) : corrige-les d'abord.", shapes: [] });
  if (!x.transistors.length) { issues.push({ kind: "device", message: "Aucun transistor dans le layout : utilise « Placer depuis le schéma ».", shapes: [] }); return done(); }
  for (const f of x.faults) issues.push({ kind: "fault", message: f.message, shapes: f.shapes });

  const shapesOfNet = (net: number) => [...new Set(x.conductors.filter(k => k.net === net).map(k => k.shape))];
  // Nœuds physiques du schéma (les bulks seuls n'en font pas partie).
  const used = new Set(c.transistors.flatMap(t => [t.gate, t.drain, t.source]));
  const ports = c.ports.filter(p => used.has(p));
  const labelNets = new Map<string, Set<number>>();
  for (const l of x.labels) (labelNets.get(l.text) ?? labelNets.set(l.text, new Set()).get(l.text)!).add(l.net);
  for (const p of ports) if (!labelNets.has(p)) issues.push({ kind: "port", message: `Port « ${p} » : son étiquette manque dans le layout.`, shapes: [] });
  for (const name of labelNets.keys()) if (!used.has(name) && !c.ports.includes(name)) issues.push({ kind: "port", message: `Étiquette « ${name} » : aucun port de ce nom dans le schéma.`, shapes: [] });

  // Courts-circuits entre ports.
  const byNet = new Map<number, Set<string>>();
  for (const l of x.labels) if (used.has(l.text)) (byNet.get(l.net) ?? byNet.set(l.net, new Set()).get(l.net)!).add(l.text);
  const shorts = new Set<string>();
  const short = (names: string[], net: number) => {
    const sorted = [...names].sort(), key = sorted.join("|");
    if (shorts.has(key)) return;
    shorts.add(key);
    issues.push({ kind: "short", message: `Court-circuit : ${sorted.map(n => `« ${n} »`).join(" et ")} sont reliés.`, shapes: shapesOfNet(net) });
  };
  for (const [net, names] of byNet) if (names.size > 1) short([...names], net);

  if (!issues.length && exactMatch(c.transistors, x.transistors, ports, labelNets)) return done();

  /* ---------- Diagnostic ---------- */
  for (const kind of ["nmos", "pmos"] as const) {
    const a = c.transistors.filter(t => t.kind === kind).length, b = x.transistors.filter(t => t.kind === kind).length;
    if (a !== b) issues.push({ kind: "device", message: `${kindName(kind)} : ${a} dans le schéma, ${b} dans le layout.`, shapes: [] });
  }

  const meta = new Map((layout.devices ?? []).map(d => [d.id, d.left]));
  const found = new Map<string, ExtractedTransistor>();
  for (const t of c.transistors) {
    const e = x.transistors.find(k => k.kind === t.kind && k.groups.includes(t.id));
    if (e && meta.has(t.id)) found.set(t.id, e);
  }
  if (found.size) {
    for (const t of c.transistors) {
      const e = found.get(t.id);
      if (!e) { issues.push({ kind: "device", message: `${t.name} : introuvable dans le layout (déplace-le à nouveau depuis le schéma, ou vérifie sa grille).`, shapes: [] }); continue; }
      if (e.w !== t.w || e.l !== t.l) issues.push({ kind: "device", message: `${t.name} : W/L = ${e.w}/${e.l} λ dans le layout, ${t.w}/${t.l} λ dans le schéma.`, shapes: e.shapes });
    }
    // Chaque nœud du schéma : les endroits du layout qui doivent être reliés.
    interface Piece { layoutNet: number; what: string; x: number; y: number }
    const pieces = new Map<string, Piece[]>();
    const put = (net: string, p: Piece) => (pieces.get(net) ?? pieces.set(net, []).get(net)!).push(p);
    for (const t of c.transistors) {
      const e = found.get(t.id);
      if (!e) continue;
      // Le bout de grille tourné vers le canal de routage.
      put(t.gate, { layoutNet: e.gate, what: `grille de ${t.name}`, x: center(e.channel).x, y: t.kind === "pmos" ? e.gateBox.y + e.gateBox.h : e.gateBox.y });
      const left = meta.get(t.id)!;
      const sides = left === "d" ? [[t.drain, e.a, e.aBox, "drain"], [t.source, e.b, e.bBox, "source"]] as const : [[t.source, e.a, e.aBox, "source"], [t.drain, e.b, e.bBox, "drain"]] as const;
      for (const [net, layoutNet, box, name] of sides) put(net, { layoutNet, what: `${name} de ${t.name}`, ...center(box) });
    }
    for (const l of x.labels) if (used.has(l.text)) put(l.text, { layoutNet: l.net, what: `port ${l.text}`, x: l.x, y: l.y });

    const owners = new Map<number, Set<string>>();
    for (const [net, list] of pieces) for (const p of list) (owners.get(p.layoutNet) ?? owners.set(p.layoutNet, new Set()).get(p.layoutNet)!).add(net);
    for (const [layoutNet, names] of owners) if (names.size > 1) short([...names], layoutNet);

    for (const [net, list] of pieces) {
      const groups = new Map<number, Piece[]>();
      for (const p of list) (groups.get(p.layoutNet) ?? groups.set(p.layoutNet, []).get(p.layoutNet)!).push(p);
      if (groups.size < 2) continue;
      const parts = [...groups.values()];
      issues.push({
        kind: "open",
        message: `Nœud « ${net} » à relier : ${parts.map(g => g.map(p => p.what).join(" + ")).join("  /  ")}.`,
        shapes: [...groups.keys()].flatMap(shapesOfNet)
      });
      // Fils guides : arbre couvrant le plus court entre les morceaux.
      const linked = [...parts[0]!], rest = parts.slice(1);
      while (rest.length) {
        let best = { d: Infinity, i: 0, a: linked[0]!, b: rest[0]![0]! };
        rest.forEach((g, i) => {
          for (const a of linked) for (const b of g) {
            const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
            if (d < best.d) best = { d, i, a, b };
          }
        });
        flylines.push({ net, x1: best.a.x, y1: best.a.y, x2: best.b.x, y2: best.b.y });
        linked.push(...rest.splice(best.i, 1)[0]!);
      }
    }
  }
  if (!issues.length) issues.push({ kind: "structure", message: "Les connexions du layout ne correspondent pas à celles du schéma.", shapes: [] });
  return done();
}

/** Recherche par retour arrière d'une correspondance exacte des transistors et des nœuds. */
function exactMatch(schematic: SchTr[], layout: ExtractedTransistor[], ports: string[], labelNets: Map<string, Set<number>>): boolean {
  if (schematic.length !== layout.length) return false;
  const to = new Map<string, number>(), from = new Map<number, string>();
  for (const p of ports) {
    const nets = labelNets.get(p);
    if (!nets || nets.size !== 1) return false;
    const n = [...nets][0]!;
    if (from.has(n)) return false;
    to.set(p, n);
    from.set(n, p);
  }
  const usedL = new Set<number>(), usedS = new Set<number>();
  let budget = 200_000;
  const bind = (net: string, n: number, undo: string[]): boolean => {
    const cur = to.get(net);
    if (cur !== undefined) return cur === n;
    if (from.has(n)) return false;
    to.set(net, n);
    from.set(n, net);
    undo.push(net);
    return true;
  };
  const search = (count: number): boolean => {
    if (count === schematic.length) return true;
    if (budget-- < 0) return false;
    // Le transistor le plus contraint d'abord.
    let pick = -1, score = -1;
    schematic.forEach((t, i) => {
      if (usedS.has(i)) return;
      const s = [t.gate, t.drain, t.source].filter(n => to.has(n)).length;
      if (s > score) { score = s; pick = i; }
    });
    const t = schematic[pick]!;
    usedS.add(pick);
    for (let j = 0; j < layout.length; j++) {
      const e = layout[j]!;
      if (usedL.has(j) || e.kind !== t.kind || e.w !== t.w || e.l !== t.l) continue;
      for (const [d, s] of e.a === e.b ? [[e.a, e.b]] : [[e.a, e.b], [e.b, e.a]]) {
        const undo: string[] = [];
        if (bind(t.gate, e.gate, undo) && bind(t.drain, d!, undo) && bind(t.source, s!, undo)) {
          usedL.add(j);
          if (search(count + 1)) return true;
          usedL.delete(j);
        }
        for (const net of undo) { from.delete(to.get(net)!); to.delete(net); }
      }
    }
    usedS.delete(pick);
    return false;
  };
  return search(0);
}
