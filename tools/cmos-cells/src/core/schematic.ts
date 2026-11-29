import type { Topology, Transistor } from "./types.ts";

/**
 * Schéma en transistors, saisi par l'utilisateur. Coordonnées en pas de grille (entiers).
 *
 * Connexion : deux points qui coïncident, ou un point (sommet de fil, borne, port) posé sur un segment. Deux fils qui
 * se croisent sans sommet commun ne sont PAS reliés. Les symboles de même nom (VDD, GND, ports, étiquettes) désignent
 * le même nœud, sans fil.
 */

export interface Point { x: number; y: number }
export type DeviceKind = "nmos" | "pmos";
export type Rotation = 0 | 90 | 180 | 270;

export interface Device {
  id: string;
  kind: DeviceKind;
  name: string;
  x: number;
  y: number;
  rot: Rotation;
  flip: boolean;
  /** λ */
  w: number;
  l: number;
}

export type PinKind = "vdd" | "gnd" | "input" | "output" | "label";
export interface Pin { id: string; kind: PinKind; name: string; x: number; y: number }
export interface Wire { id: string; points: Point[] }
export interface Schematic { devices: Device[]; pins: Pin[]; wires: Wire[] }

export const emptySchematic = (): Schematic => ({ devices: [], pins: [], wires: [] });

/* ---------- Géométrie des symboles ---------- */

export type Terminal = "g" | "d" | "s";

/** Symétrie (axe vertical) puis rotation, autour de l'origine. */
export function transform(p: Point, rot: Rotation, flip: boolean): Point {
  let x = flip ? -p.x : p.x, y = p.y;
  for (let r = 0; r < rot; r += 90) [x, y] = [-y, x];
  return { x: x + 0, y: y + 0 };
}

/** Bornes d'un transistor : grille à gauche ; en haut le drain d'un NMOS ou la source d'un PMOS. */
export function terminals(d: Device): Record<Terminal, Point> {
  const at = (x: number, y: number) => {
    const p = transform({ x, y }, d.rot, d.flip);
    return { x: d.x + p.x, y: d.y + p.y };
  };
  const top = at(1, -2), bottom = at(1, 2);
  return { g: at(-2, 0), d: d.kind === "nmos" ? top : bottom, s: d.kind === "nmos" ? bottom : top };
}

/** Le point est-il sur le segment (extrémités comprises) ? */
export const onSegment = (p: Point, a: Point, b: Point): boolean =>
  (b.x - a.x) * (p.y - a.y) === (b.y - a.y) * (p.x - a.x)
  && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);

/* ---------- Extraction des nœuds ---------- */

export interface ErcMessage {
  level: "error" | "warning";
  message: string;
  /** Éléments en cause. */
  items: string[];
}

export interface Circuit {
  /** Entrées, sortie(s), VDD, GND, puis bulks supplémentaires. */
  ports: string[];
  inputs: string[];
  outputs: string[];
  transistors: (Transistor & { id: string })[];
  erc: ErcMessage[];
  /** Nom du nœud en un point du dessin (borne, port, sommet de fil). */
  netAt(p: Point): string | undefined;
}

export function circuit(s: Schematic, bulk: { n: string; p: string } = { n: "GND", p: "VDD" }): Circuit {
  const parent = new Map<string, string>();
  const key = (p: Point) => `${p.x},${p.y}`;
  const find = (k: string): string => {
    let r = k;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(k, r);
    if (!parent.has(r)) parent.set(r, r);
    return r;
  };
  const union = (a: string, b: string) => { parent.set(find(a), find(b)); };
  const erc: ErcMessage[] = [];

  const points: Point[] = [];
  for (const w of s.wires) {
    points.push(...w.points);
    for (let i = 1; i < w.points.length; i++) union(key(w.points[i - 1]!), key(w.points[i]!));
  }
  for (const d of s.devices) points.push(...Object.values(terminals(d)));
  points.push(...s.pins);
  for (const p of points) {
    find(key(p));
    for (const w of s.wires)
      for (let i = 1; i < w.points.length; i++)
        if (onSegment(p, w.points[i - 1]!, w.points[i]!)) union(key(p), key(w.points[i]!));
  }
  // Mêmes noms → même nœud.
  const byName = new Map<string, string>();
  const nameOf = (p: Pin) => (p.kind === "vdd" ? "VDD" : p.kind === "gnd" ? "GND" : p.name.trim());
  for (const p of s.pins) {
    const n = nameOf(p);
    if (!n) { erc.push({ level: "error", message: "Un port n'a pas de nom.", items: [p.id] }); continue; }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) erc.push({ level: "error", message: `Nom « ${n} » : identifiant SPICE attendu (lettre ou _, puis lettres, chiffres, _).`, items: [p.id] });
    const prev = byName.get(n);
    if (prev) union(prev, key(p));
    else byName.set(n, key(p));
  }

  // Noms des nœuds.
  const names = new Map<string, string>();
  const conflicts = new Set<string>();
  const rank = (n: string) => (n === "VDD" || n === "GND" ? 0 : 1);
  for (const p of [...s.pins].sort((a, b) => rank(nameOf(a)) - rank(nameOf(b)))) {
    const n = nameOf(p);
    if (!n) continue;
    const root = find(key(p)), cur = names.get(root);
    if (!cur) names.set(root, n);
    else if (cur !== n && !conflicts.has(`${cur}|${n}`)) {
      conflicts.add(`${cur}|${n}`);
      erc.push({ level: "error", message: `Court-circuit dans le schéma : « ${cur} » et « ${n} » sont reliés.`, items: s.pins.filter(q => [cur, n].includes(nameOf(q))).map(q => q.id) });
    }
  }
  let auto = 0;
  const netAt = (p: Point): string | undefined => {
    const k = key(p);
    if (!parent.has(k)) return undefined;
    const root = find(k);
    let n = names.get(root);
    if (!n) {
      do n = `n${++auto}`; while (byName.has(n));
      names.set(root, n);
    }
    return n;
  };

  const transistors = s.devices.map(d => {
    const t = terminals(d);
    return { id: d.id, name: d.name, kind: d.kind, gate: netAt(t.g)!, drain: netAt(t.d)!, source: netAt(t.s)!, bulk: d.kind === "nmos" ? bulk.n : bulk.p, w: d.w, l: d.l };
  });

  // Contrôles électriques.
  const used = new Map<string, number>();
  for (const t of transistors) for (const n of [t.gate, t.drain, t.source]) used.set(n, (used.get(n) ?? 0) + 1);
  const pinned = new Set(s.pins.map(nameOf));
  const seen = new Set<string>();
  for (const t of transistors) {
    if (seen.has(t.name.toLowerCase())) erc.push({ level: "error", message: `Deux transistors s'appellent « ${t.name} ».`, items: [t.id] });
    seen.add(t.name.toLowerCase());
    if (!/^M\w*$/i.test(t.name)) erc.push({ level: "error", message: `« ${t.name} » : le nom d'un transistor SPICE commence par M.`, items: [t.id] });
    if (!(Number.isInteger(t.w) && t.w > 0 && Number.isInteger(t.l) && t.l > 0)) erc.push({ level: "error", message: `${t.name} : W et L doivent être des entiers positifs (λ).`, items: [t.id] });
    for (const [n, label] of [[t.gate, "la grille"], [t.drain, "le drain"], [t.source, "la source"]] as const) {
      if (used.get(n) === 1 && !pinned.has(n)) erc.push({ level: "error", message: `${t.name} : ${label} n'est reliée à rien.`, items: [t.id] });
    }
    if (t.drain === t.source) erc.push({ level: "warning", message: `${t.name} : drain et source sont reliés ensemble.`, items: [t.id] });
  }
  for (const p of s.pins) {
    const n = nameOf(p);
    if (n && p.kind !== "label" && !used.has(n)) erc.push({ level: "warning", message: `Le port « ${n} » n'est relié à aucun transistor.`, items: [p.id] });
  }

  const unique = (kind: PinKind) => [...new Set(s.pins.filter(p => p.kind === kind).map(nameOf).filter(Boolean))];
  const outputs = unique("output").filter(n => n !== "VDD" && n !== "GND");
  const inputs = unique("input").filter(n => n !== "VDD" && n !== "GND" && !outputs.includes(n));
  if (transistors.length && !outputs.length) erc.push({ level: "warning", message: "Aucune sortie : ajoute un port de sortie.", items: [] });
  const ports = [...inputs, ...outputs, "VDD", "GND"];
  for (const b of [bulk.n, bulk.p]) if (!ports.includes(b)) ports.push(b);
  return { ports, inputs, outputs, transistors, erc, netAt };
}

/* ---------- Modèles de départ ---------- */

/**
 * Schéma d'une cellule type (INV, NAND, NOR, TGATE) à partir de sa topologie : réseau P en haut, réseau N en bas,
 * piles en série verticales, branches parallèles côte à côte.
 */
export function templateSchematic(t: Topology): Schematic {
  const s = emptySchematic();
  let seq = 0;
  const wire = (...points: [number, number][]) => s.wires.push({ id: `w${++seq}`, points: points.map(([x, y]) => ({ x, y })) });
  const pin = (kind: PinKind, name: string, x: number, y: number) => s.pins.push({ id: `p${++seq}`, kind, name, x, y });
  const dev = (tr: Transistor, x: number, y: number, rot: Rotation = 0): Device => {
    const d: Device = { id: `d${++seq}`, kind: tr.kind, name: tr.name, x, y, rot, flip: false, w: tr.w, l: tr.l };
    s.devices.push(d);
    return d;
  };
  const P = t.transistors.filter(m => m.kind === "pmos"), N = t.transistors.filter(m => m.kind === "nmos");
  const isTgate = t.inputs.includes("CMD");
  // Les ports d'entrée sont d'abord posés dans l'ordre du sous-circuit.
  const gate = (d: Device, name: string) => {
    const g = terminals(d).g;
    wire([g.x - 2, g.y], [g.x, g.y]);
    pin("input", name, g.x - 2, g.y);
  };

  if (isTgate) {
    const p = dev(P[0]!, 10, 6, 90), n = dev(N[0]!, 10, 16, 270);
    wire([8, 7], [5, 7], [5, 15], [8, 15]);
    wire([12, 7], [15, 7], [15, 15], [12, 15]);
    pin("input", "A", 2, 11);
    wire([2, 11], [5, 11]);
    pin("output", "Y", 18, 11);
    wire([15, 11], [18, 11]);
    const gn = terminals(n).g, gp = terminals(p).g;
    wire([gn.x, gn.y], [gn.x, gn.y + 2]);
    pin("input", "CMD", gn.x, gn.y + 2);
    wire([gp.x, gp.y - 2], [gp.x, gp.y]);
    pin("input", "CMD_bar", gp.x, gp.y - 2);
    return s;
  }

  // Écart entre branches parallèles : la place du port de grille après le nom du transistor voisin.
  const STEP = 12, count = P.length;
  const pSeries = count > 1 && P.filter(m => m.source === "VDD" || m.drain === "VDD").length === 1;
  const nSeries = count > 1 && N.filter(m => m.source === "GND" || m.drain === "GND").length === 1;
  const width = STEP * (count - 1);
  const center = 8 + Math.floor(width / 2);

  // Réseau P : y de 4 à `pBottom`.
  const pDevices = P.map((m, i) => (pSeries ? dev(m, center, 6 + 4 * i) : dev(m, 8 + STEP * i, 6)));
  const pBottom = pSeries ? 8 + 4 * (count - 1) : 8;
  const outY = pBottom + 3;
  const nTop = outY + 3;
  // Réseau N : en série, la grille la plus proche de GND (A) est en bas.
  const nDevices = N.map((m, i) => (nSeries ? dev(m, center, nTop + 2 + 4 * (count - 1 - i)) : dev(m, 8 + STEP * i, nTop + 2)));
  const nBottom = nSeries ? nTop + 4 + 4 * (count - 1) : nTop + 4;

  t.inputs.forEach(name => {
    pDevices.forEach((d, i) => { if (P[i]!.gate === name) gate(d, name); });
    nDevices.forEach((d, i) => { if (N[i]!.gate === name) gate(d, name); });
  });

  // Rail VDD.
  const pTops = pSeries ? [center + 1] : pDevices.map(d => d.x + 1);
  for (const x of pTops) wire([x, 2], [x, 4]);
  if (pTops.length > 1) wire([pTops[0]!, 2], [pTops[pTops.length - 1]!, 2]);
  pin("vdd", "VDD", pTops[0]!, 2);
  // Rail GND.
  const nBottoms = nSeries ? [center + 1] : nDevices.map(d => d.x + 1);
  for (const x of nBottoms) wire([x, nBottom], [x, nBottom + 2]);
  if (nBottoms.length > 1) wire([nBottoms[0]!, nBottom + 2], [nBottoms[nBottoms.length - 1]!, nBottom + 2]);
  pin("gnd", "GND", nBottoms[0]!, nBottom + 2);
  // Nœud de sortie.
  const upper = pSeries ? [center + 1] : pDevices.map(d => d.x + 1);
  const lower = nSeries ? [center + 1] : nDevices.map(d => d.x + 1);
  for (const x of upper) wire([x, pBottom], [x, outY]);
  for (const x of lower) wire([x, outY], [x, nTop]);
  const all = [...upper, ...lower], right = Math.max(...all) + 4;
  wire([Math.min(...all), outY], [right, outY]);
  pin("output", t.output, right, outY);
  return s;
}

/* ---------- Retouches ---------- */

/**
 * Déplace des éléments sans rompre leurs liaisons : les extrémités de fils posées sur leurs bornes les suivent (les
 * fils restent à angle droit) ; une borne qui touchait directement un élément resté en place reçoit un fil.
 */
export function moveItems(s: Schematic, ids: Set<string>, dx: number, dy: number): Schematic {
  if (!dx && !dy) return s;
  const key = (p: Point) => `${p.x},${p.y}`;
  const anchors = new Map<string, Point>(), fixed = new Set<string>();
  for (const d of s.devices) for (const p of Object.values(terminals(d))) if (ids.has(d.id)) anchors.set(key(p), p); else fixed.add(key(p));
  for (const p of s.pins) if (ids.has(p.id)) anchors.set(key(p), p); else fixed.add(key(p));
  const still = s.wires.filter(w => !ids.has(w.id));
  const passes = (p: Point) => still.some(w => w.points.some((b, i) => {
    const a = w.points[i - 1];
    // Un segment qui passe par le point, ailleurs qu'à une extrémité du fil (les extrémités, elles, suivent).
    return !!a && onSegment(p, a, b) && ![w.points[0]!, w.points[w.points.length - 1]!].some(e => key(e) === key(p));
  }));
  const shift = <T extends Point>(p: T): T => ({ ...p, x: p.x + dx, y: p.y + dy });
  const bridges: Wire[] = [];
  const taken = new Set([...s.devices, ...s.pins, ...s.wires].map(i => i.id));
  let n = 1;
  for (const [k, p] of anchors) {
    if (!fixed.has(k) && !passes(p)) continue;
    while (taken.has(`w${n}`)) n++;
    taken.add(`w${n}`);
    bridges.push({ id: `w${n}`, points: orthogonal([p, shift(p)]) });
  }
  const wires = s.wires.map(w => {
    if (ids.has(w.id)) return { ...w, points: w.points.map(shift) };
    const last = w.points.length - 1;
    const moved = w.points.map((p, i) => ((i === 0 || i === last) && anchors.has(key(p)) ? shift(p) : p));
    return { ...w, points: orthogonal(moved) };
  });
  return {
    devices: s.devices.map(d => (ids.has(d.id) ? shift(d) : d)),
    pins: s.pins.map(p => (ids.has(p.id) ? shift(p) : p)),
    wires: [...wires.filter(w => w.points.length > 1), ...bridges]
  };
}

/** Insère un coude dans chaque segment en biais et retire les points inutiles. */
export function orthogonal(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const q = out[out.length - 1];
    if (q && q.x !== p.x && q.y !== p.y) out.push({ x: p.x, y: q.y });
    out.push(p);
  }
  return out.filter((p, i) => {
    const a = out[i - 1], b = out[i + 1];
    if (a && a.x === p.x && a.y === p.y) return false;
    return !(a && b && ((a.x === p.x && p.x === b.x && (p.y - a.y) * (b.y - p.y) > 0) || (a.y === p.y && p.y === b.y && (p.x - a.x) * (b.x - p.x) > 0)));
  });
}

/** Premier nom libre : MN1, MN2… */
export function nextName(s: Schematic, kind: DeviceKind): string {
  const prefix = kind === "nmos" ? "MN" : "MP";
  const used = new Set(s.devices.map(d => d.name.toUpperCase()));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function nextId(s: Schematic, prefix: "d" | "p" | "w"): string {
  const used = new Set([...s.devices, ...s.pins, ...s.wires].map(i => i.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** Vérifie la forme d'un schéma lu dans un fichier. */
export function validSchematic(o: unknown): o is Schematic {
  const s = o as Partial<Schematic> | null;
  const int = (v: unknown) => Number.isInteger(v);
  return !!s && Array.isArray(s.devices) && Array.isArray(s.pins) && Array.isArray(s.wires)
    && s.devices.every(d => typeof d.id === "string" && (d.kind === "nmos" || d.kind === "pmos") && typeof d.name === "string" && int(d.x) && int(d.y) && [0, 90, 180, 270].includes(d.rot) && Number.isFinite(d.w) && Number.isFinite(d.l))
    && s.pins.every(p => typeof p.id === "string" && ["vdd", "gnd", "input", "output", "label"].includes(p.kind) && typeof p.name === "string" && int(p.x) && int(p.y))
    && s.wires.every(w => typeof w.id === "string" && Array.isArray(w.points) && w.points.every(p => int(p.x) && int(p.y)));
}
