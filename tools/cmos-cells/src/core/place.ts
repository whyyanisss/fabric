import type { Circuit } from "./schematic.ts";
import type { Label, Layer, Layout, PlacedDevice, Rules, Shape } from "./types.ts";

/**
 * Placement assisté : pose les transistors du schéma, sans les relier.
 *
 *   rail VDD ─ rangée PMOS (caisson N) ─ canal de routage avec les plots des ports ─ rangée NMOS ─ rail GND
 *
 * Dans chaque rangée, les transistors qui ont un nœud commun partagent leur diffusion quand c'est possible (chemin
 * d'Euler) ; un nœud qui ne sert qu'à deux transistors ainsi voisins n'a pas de contact. Les formes d'un transistor
 * forment un groupe, déplaçable d'un bloc. Tout le câblage reste à faire : lvs.ts le vérifie.
 */

type Tr = Circuit["transistors"][number];
export interface Placed { t: Tr; left: "d" | "s" }

const netOf = (p: Placed, side: "left" | "right"): string =>
  (side === "left" ? p.left : p.left === "d" ? "s" : "d") === "d" ? p.t.drain : p.t.source;

/**
 * Ordre d'une rangée : le moins de coupures de diffusion possible, puis des grilles dans l'ordre de `gates` (pour
 * aligner les deux rangées). Recherche bornée : le meilleur ordre trouvé est gardé.
 */
export function orderRow(row: Tr[], rail: string, gates: string[] = []): Placed[] {
  let best: Placed[] = [], bestCost = Infinity, budget = 40_000;
  const used = new Set<Tr>(), path: Placed[] = [];
  const walk = (cost: number) => {
    if (cost >= bestCost) return;
    if (path.length === row.length) { bestCost = cost; best = [...path]; return; }
    // Budget épuisé : on termine quand même le premier ordre complet.
    if (budget-- < 0 && best.length) return;
    const prev = path[path.length - 1];
    const options: { p: Placed; c: number }[] = [];
    for (const t of row) {
      if (used.has(t)) continue;
      for (const left of ["s", "d"] as const) {
        const p = { t, left };
        let c = 0;
        if (prev) c += netOf(prev, "right") === netOf(p, "left") ? 0 : 100;
        else c += netOf(p, "left") === rail ? 0 : 2;
        if (gates.length && gates[path.length] !== t.gate) c += 1;
        options.push({ p, c });
      }
    }
    options.sort((a, b) => a.c - b.c);
    for (const { p, c } of options) {
      used.add(p.t);
      path.push(p);
      walk(cost + c);
      path.pop();
      used.delete(p.t);
      if (budget < 0 && best.length) return;
    }
  };
  walk(0);
  return best;
}

/** Chaînes de diffusion continue d'une rangée ordonnée. */
function chains(row: Placed[]): Placed[][] {
  const out: Placed[][] = [];
  for (const p of row) {
    const chain = out[out.length - 1];
    if (chain && netOf(chain[chain.length - 1]!, "right") === netOf(p, "left")) chain.push(p);
    else out.push([p]);
  }
  return out;
}

/** `extra` : hauteur ajoutée au canal de routage (λ). */
export function place(c: Circuit, r: Rules, cell: string, extra = 0): Layout {
  const T = r.transistor, cw = r.layers.contact.width, cs = r.layers.contact.spacing;
  const pad = cw + 2 * T.metalOverContact, rail = r.cell.railWidth;
  const shapes: Shape[] = [], labels: Label[] = [], devices: PlacedDevice[] = [];
  let seq = 0;
  const add = (layer: Layer, x: number, y: number, w: number, h: number, group?: string, net?: string) => {
    if (w > 0 && h > 0) shapes.push({ id: `s${++seq}`, layer, x, y, w, h, ...(net ? { net } : {}), ...(group ? { group } : {}) });
  };

  const uses = new Map<string, number>();
  for (const t of c.transistors) for (const n of [t.gate, t.drain, t.source]) uses.set(n, (uses.get(n) ?? 0) + 1);
  for (const p of c.ports) uses.set(p, (uses.get(p) ?? 0) + 1);

  const N = orderRow(c.transistors.filter(t => t.kind === "nmos"), "GND");
  const P = orderRow(c.transistors.filter(t => t.kind === "pmos"), "VDD", N.map(p => p.t.gate));

  const x0 = Math.max(T.wellOverDiff, r.cell.edgeMargin + pad + r.layers.metal1.spacing);
  const nets = new Set(c.transistors.flatMap(t => [t.gate, t.drain, t.source]).filter(n => n !== "VDD" && n !== "GND"));
  const track = r.layers.metal1.width + r.layers.metal1.spacing + 1;
  const sidePorts = Math.max(c.inputs.length, c.outputs.length);
  const channel = extra + Math.max(24, nets.size * track + 2 * T.wellOverDiff, sidePorts * (pad + r.layers.metal1.spacing + 1) + 2 * T.wellOverDiff);
  const pHeight = Math.max(T.minW, ...P.map(p => p.t.w)), nHeight = Math.max(T.minW, ...N.map(p => p.t.w));
  const yP = rail + r.cell.railToDiff;
  const yN = yP + pHeight + channel;
  const gndTop = yN + nHeight + r.cell.railToDiff;

  const gap = Math.max(r.layers.pdiff.spacing, r.layers.ndiff.spacing, r.layers.metal1.spacing);
  const endWidth = T.diffOverContact + cw + T.contactToGate;
  const inner = Math.max(r.layers.poly.spacing, r.layers.pdiff.width, r.layers.ndiff.width);

  /** Pose une rangée et renvoie son bord droit. */
  const lay = (row: Placed[], kind: "pmos" | "nmos"): number => {
    const top = (h: number) => (kind === "pmos" ? yP : yN + nHeight - h);
    let x = x0;
    for (const chain of chains(row)) {
      const n = chain.length;
      // Zones de diffusion : une avant chaque grille, une après la dernière.
      const zones: { x: number; width: number; net: string; contact: boolean }[] = [];
      const gates: number[] = [];
      for (let k = 0; k <= n; k++) {
        const net = k < n ? netOf(chain[k]!, "left") : netOf(chain[n - 1]!, "right");
        const end = k === 0 || k === n;
        const contact = end || (uses.get(net) ?? 0) > 2;
        const width = end ? endWidth : contact ? 2 * T.contactToGate + cw : inner;
        zones.push({ x, width, net, contact });
        x += width;
        if (k < n) { gates.push(x); x += chain[k]!.t.l; }
      }
      chain.forEach((p, k) => {
        const a = zones[k]!, b = zones[k + 1]!, y = top(p.t.w);
        add(kind === "pmos" ? "pdiff" : "ndiff", a.x, y, b.x + b.width - a.x, p.t.w, p.t.id);
        add("poly", gates[k]!, y - T.polyExtension, p.t.l, p.t.w + 2 * T.polyExtension, p.t.id, p.t.gate);
        devices.push({ id: p.t.id, left: p.left });
      });
      zones.forEach((z, k) => {
        if (!z.contact) return;
        const before = chain[k - 1], after = chain[k];
        // Hauteur commune aux transistors qui touchent la zone.
        const h = Math.min(...[before, after].filter((p): p is Placed => !!p).map(p => p.t.w));
        const avail = h - 2 * T.diffOverContact, count = Math.max(1, Math.floor((avail + cs) / (cw + cs)));
        const span = count * cw + (count - 1) * cs, cy = top(h) + T.diffOverContact + Math.max(0, Math.floor((avail - span) / 2));
        const cx = !before ? z.x + T.diffOverContact : !after ? z.x + z.width - T.diffOverContact - cw : z.x + Math.floor((z.width - cw) / 2);
        const owner = (before ?? after)!.t.id;
        for (let i = 0; i < count; i++) add("contact", cx, cy + i * (cw + cs), cw, cw, owner, z.net);
        add("metal1", cx - T.metalOverContact, cy - T.metalOverContact, pad, span + 2 * T.metalOverContact, owner, z.net);
      });
      x += gap;
    }
    return x - gap;
  };

  const right = Math.max(x0 + 2 * pad, ...[lay(P, "pmos"), lay(N, "nmos")]);
  const width = right + Math.max(T.wellOverDiff, r.layers.metal1.spacing + pad + r.cell.edgeMargin);
  const height = gndTop + rail;
  add("metal1", 0, 0, width, rail, "port:VDD", "VDD");
  add("metal1", 0, gndTop, width, rail, "port:GND", "GND");
  if (P.length) add("nwell", 0, 0, width, yP + pHeight + T.wellOverDiff);
  labels.push({ text: "VDD", x: 2, y: rail / 2, port: true, group: "port:VDD" }, { text: "GND", x: 2, y: gndTop + rail / 2, port: true, group: "port:GND" });

  // Plots des ports : entrées au bord gauche, sorties au bord droit, centrés dans le canal.
  const pads = (names: string[], px: number) => {
    const space = r.layers.metal1.spacing + 1, total = names.length * (pad + space) - space;
    let y = yP + pHeight + Math.floor((channel - total) / 2);
    for (const name of names) {
      add("metal1", px, y, pad, pad, `port:${name}`, name);
      labels.push({ text: name, x: px + pad / 2, y: y + pad / 2, port: true, group: `port:${name}` });
      y += pad + space;
    }
  };
  pads(c.inputs, r.cell.edgeMargin);
  pads(c.outputs, width - r.cell.edgeMargin - pad);

  return { format: "layout-lambda", version: 1, cell, lambda_um: r.lambda_um, width, height, shapes, labels, devices };
}
