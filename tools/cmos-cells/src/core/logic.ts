import type { Circuit } from "./schematic.ts";

/**
 * Fonction logique d'un schéma, au niveau « interrupteurs » : un NMOS conduit quand sa grille vaut 1, un PMOS quand
 * elle vaut 0. Un nœud vaut 0 ou 1 s'il est relié à GND ou à VDD (ou à une entrée) par des transistors qui conduisent.
 *
 *   Z  relié à rien : haute impédance
 *   X  inconnu : relié aux deux à la fois, ou commandé par un nœud inconnu (boucle, mémoire)
 *
 * Un niveau est « faible » s'il n'arrive que par des transistors qui le dégradent : un 1 à travers un NMOS (VDD − Vt),
 * un 0 à travers un PMOS (Vt). Ni délais, ni tailles : W et L n'interviennent pas.
 */

export type Bit = 0 | 1;
export type Level = Bit | "X" | "Z";
export interface Net { level: Level; weak: boolean }
export interface State {
  nets: Map<string, Net>;
  /** Un chemin conducteur relie deux niveaux opposés (VDD et GND, le plus souvent). */
  fight: boolean;
}

type Mos = Circuit["transistors"][number];

/** Nœuds atteints depuis `from` ; les nœuds imposés arrêtent le parcours. */
function reach(from: string[], edges: Mos[], driven: Map<string, Bit>): Set<string> {
  const next = new Map<string, string[]>();
  const link = (a: string, b: string) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (const t of edges) { link(t.drain, t.source); link(t.source, t.drain); }
  const seen = new Set(from), todo = [...from];
  while (todo.length) {
    const n = todo.pop()!;
    // Un nœud imposé garde sa valeur : le courant ne le traverse pas vers un autre.
    if (driven.has(n) && !from.includes(n)) continue;
    for (const m of next.get(n) ?? []) if (!seen.has(m)) { seen.add(m); todo.push(m); }
  }
  return seen;
}

/**
 * État du circuit pour ces entrées. `before` : état précédent, d'où repartent les boucles (une bascule garde alors sa
 * valeur) ; sans lui, tout part de l'inconnu.
 */
export function simulate(c: Circuit, inputs: Record<string, Bit>, before?: State): State {
  const driven = new Map<string, Bit>([["VDD", 1], ["GND", 0]]);
  for (const n of c.inputs) if (inputs[n] !== undefined) driven.set(n, inputs[n]);
  const names = new Set([...c.ports, ...c.transistors.flatMap(t => [t.gate, t.drain, t.source])]);
  let nets = new Map<string, Net>();
  for (const n of names) {
    const old = before?.nets.get(n);
    nets.set(n, { level: driven.get(n) ?? (old && old.level !== "Z" ? old.level : "X"), weak: false });
  }
  const high = [...driven].filter(([, v]) => v === 1).map(([n]) => n), low = [...driven].filter(([, v]) => v === 0).map(([n]) => n);
  let fight = false;

  const pass = (): Map<string, Net> => {
    const gate = (t: Mos) => nets.get(t.gate)!.level;
    const on = c.transistors.filter(t => gate(t) === (t.kind === "nmos" ? 1 : 0));
    const maybe = c.transistors.filter(t => gate(t) === "X" || gate(t) === "Z");
    const up = reach(high, on, driven), down = reach(low, on, driven);
    const upMaybe = maybe.length ? reach(high, [...on, ...maybe], driven) : up, downMaybe = maybe.length ? reach(low, [...on, ...maybe], driven) : down;
    // Niveaux francs : le 1 par des PMOS seulement, le 0 par des NMOS seulement.
    const strongUp = reach(high, on.filter(t => t.kind === "pmos"), driven), strongDown = reach(low, on.filter(t => t.kind === "nmos"), driven);
    fight = on.some(t => {
      const a = driven.get(t.drain), b = driven.get(t.source);
      return a !== undefined && b !== undefined && a !== b;
    });
    const out = new Map<string, Net>();
    for (const n of names) {
      const fixed = driven.get(n);
      if (fixed !== undefined) { out.set(n, { level: fixed, weak: false }); continue; }
      if (up.has(n) && down.has(n)) fight = true;
      const level: Level = up.has(n) && !downMaybe.has(n) ? 1 : down.has(n) && !upMaybe.has(n) ? 0 : upMaybe.has(n) || downMaybe.has(n) ? "X" : "Z";
      out.set(n, { level, weak: level === 1 ? !strongUp.has(n) : level === 0 ? !strongDown.has(n) : false });
    }
    return out;
  };

  const limit = 2 * names.size + 4;
  for (let i = 0; ; i++) {
    const next = pass();
    const moved = [...names].filter(n => next.get(n)!.level !== nets.get(n)!.level);
    if (!moved.length) return { nets: next, fight };
    // Oscillation (anneau d'inverseurs, course) : ce qui bouge encore est inconnu, et ne peut plus que le rester.
    if (i >= limit) for (const n of moved) next.set(n, { level: "X", weak: false });
    if (i > 2 * limit) return { nets: next, fight };
    nets = next;
  }
}

export interface TruthRow { inputs: Bit[]; outputs: Net[]; fight: boolean }
export interface TruthTable { inputs: string[]; outputs: string[]; rows: TruthRow[] }

/** Au-delà, la table n'est plus lisible (64 lignes). */
export const MAX_INPUTS = 6;

/** Table de vérité (chaque ligne part de l'inconnu), ou null s'il n'y a rien à calculer. */
export function truthTable(c: Circuit): TruthTable | null {
  const { inputs, outputs } = c;
  if (!c.transistors.length || !outputs.length || !inputs.length || inputs.length > MAX_INPUTS) return null;
  const rows: TruthRow[] = [];
  for (let k = 0; k < 1 << inputs.length; k++) {
    const bits = inputs.map((_, i) => ((k >> (inputs.length - 1 - i)) & 1) as Bit);
    const s = simulate(c, Object.fromEntries(inputs.map((n, i) => [n, bits[i]!])));
    rows.push({ inputs: bits, outputs: outputs.map(o => s.nets.get(o) ?? { level: "Z", weak: false }), fight: s.fight });
  }
  return { inputs, outputs, rows };
}

/* ---------- Expression ---------- */

/** Produit de variables : `mask` = variables présentes, `value` = leur valeur (bit de poids fort : première entrée). */
interface Term { mask: number; value: number }

/** Somme de produits réduite (Quine–McCluskey ; couverture : impliquants essentiels, puis le plus couvrant). */
function minimize(ones: number[], n: number): Term[] {
  const full = (1 << n) - 1;
  let level = ones.map((v): Term => ({ mask: full, value: v }));
  const primes = new Map<string, Term>();
  while (level.length) {
    const next = new Map<string, Term>(), used = new Set<Term>();
    for (let i = 0; i < level.length; i++) for (let j = i + 1; j < level.length; j++) {
      const a = level[i]!, b = level[j]!, d = a.value ^ b.value;
      if (a.mask !== b.mask || !d || d & (d - 1)) continue;
      used.add(a).add(b);
      const t = { mask: a.mask & ~d, value: a.value & ~d };
      next.set(`${t.mask},${t.value}`, t);
    }
    for (const t of level) if (!used.has(t)) primes.set(`${t.mask},${t.value}`, t);
    level = [...next.values()];
  }
  const covers = (t: Term, v: number) => (v & t.mask) === t.value;
  const list = [...primes.values()], picked = new Set<Term>();
  for (const v of ones) { const only = list.filter(t => covers(t, v)); if (only.length === 1) picked.add(only[0]!); }
  let left = ones.filter(v => ![...picked].some(t => covers(t, v)));
  while (left.length) {
    const gain = (t: Term) => left.filter(v => covers(t, v)).length;
    const best = list.reduce((a, b) => (gain(b) > gain(a) ? b : a));
    picked.add(best);
    left = left.filter(v => !covers(best, v));
  }
  return [...picked].sort((a, b) => b.mask - a.mask || b.value - a.value);
}

export interface Expression {
  /** Vrai : la somme de produits est celle du complément (« Y = ¬(A·B) »), plus courte. */
  not: boolean;
  /** Chaque produit : ses variables, complémentées ou non. Aucun produit : 0 ; un produit vide : 1. */
  terms: { name: string; not: boolean }[][];
  /** Nom usuel (NAND2, XOR2…), s'il y en a un. */
  gate: string | null;
}

const parity = (v: number) => { let p = 0; for (let x = v; x; x >>= 1) p ^= x & 1; return p; };

/** Expression réduite de la sortie `k` ; null si elle n'est pas toujours 0 ou 1. */
export function expression(t: TruthTable, k: number): Expression | null {
  const bits = t.rows.map(r => r.outputs[k]!.level);
  if (!bits.every(b => b === 0 || b === 1)) return null;
  const n = t.inputs.length, all = bits.map((_, i) => i), last = all.length - 1;
  const ones = all.filter(i => bits[i] === 1), zeros = all.filter(i => bits[i] === 0);
  const plain = minimize(ones, n), inverse = minimize(zeros, n);
  const size = (l: Term[]) => l.reduce((s, m) => s + t.inputs.filter((_, i) => m.mask >> (n - 1 - i) & 1).length, 0);
  // À longueur égale, le complément n'est retenu que s'il évite des variables complémentées.
  const bars = (l: Term[]) => l.reduce((s, m) => s + t.inputs.filter((_, i) => (m.mask >> (n - 1 - i) & 1) && !(m.value >> (n - 1 - i) & 1)).length, 0);
  const cost = (l: Term[], extra: number) => size(l) * 4 + bars(l) + extra;
  const not = ones.length > 0 && zeros.length > 0 && cost(inverse, 1) < cost(plain, 0);
  const terms = (not ? inverse : plain).map(m => t.inputs.flatMap((name, i) => (m.mask >> (n - 1 - i) & 1 ? [{ name, not: !(m.value >> (n - 1 - i) & 1) }] : [])));
  const is = (f: (i: number) => boolean) => all.every(i => (bits[i] === 1) === f(i));
  const gate = n === 1 ? (is(i => i === 0) ? "INV" : is(i => i === 1) ? "BUF" : null)
    : is(i => i !== last) ? `NAND${n}` : is(i => i === 0) ? `NOR${n}` : is(i => i === last) ? `AND${n}` : is(i => i !== 0) ? `OR${n}`
    : is(i => parity(i) === 1) ? `XOR${n}` : is(i => parity(i) === 0) ? `XNOR${n}` : null;
  return { not, terms, gate };
}

/** Expression en texte simple : « ¬(A·B + C) ». */
export function expressionText(e: Expression): string {
  const sum = !e.terms.length ? "0" : e.terms.map(p => p.map(v => (v.not ? `¬${v.name}` : v.name)).join("·") || "1").join(" + ");
  return !e.not ? sum : e.terms.length === 1 && e.terms[0]!.length === 1 ? `¬${sum}` : `¬(${sum})`;
}

/** Table en texte tabulé, à coller dans un tableau. */
export const tableText = (t: TruthTable): string =>
  [[...t.inputs, ...t.outputs], ...t.rows.map(r => [...r.inputs, ...r.outputs.map(o => o.level)])].map(r => r.join("\t")).join("\n") + "\n";
