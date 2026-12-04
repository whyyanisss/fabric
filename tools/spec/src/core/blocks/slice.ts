import { newPort } from "./catalog.ts";
import { SLICE_COLORS, type BlockProps, type Port } from "./blocks.ts";

/**
 * Bloc d'extraction de bits (« [:] », comme dans Venturi) : une entrée de n bits, des sorties qui en prennent chacune
 * une plage [haut:bas]. La plage est rangée dans le port (`bits`), sa largeur en découle. Le panneau propose des
 * découpages tout faits (parts égales, octets, bit par bit) et complète les bits inutilisés.
 */

export const sliceColor = (i: number) => SLICE_COLORS[i % SLICE_COLORS.length]!;
export const MAX_SLICE_OUTS = 64;

export const isSlice = (p: BlockProps) => p.preset === "slice";

/** Entrée (le premier port d'entrée) et sorties du bloc. */
export function sliceParts(p: BlockProps): { input: Port | null; outs: Port[] } {
  return { input: p.ports.find(x => x.dir === "in") ?? null, outs: p.ports.filter(x => x.dir === "out") };
}

/** Plage d'une sortie : celle enregistrée, sinon les bits de poids faible sur sa largeur. */
export const rangeOf = (pt: Port): [number, number] => pt.bits ?? [pt.width - 1, 0];

/** Plages de bits que n'utilise aucune sortie, du poids fort au poids faible. */
export function unusedRuns(p: BlockProps): [number, number][] {
  const { input, outs } = sliceParts(p), n = input?.width ?? 0, used = new Array<boolean>(n).fill(false);
  for (const o of outs) { const [h, l] = rangeOf(o); for (let b = Math.max(0, l); b <= Math.min(n - 1, h); b++) used[b] = true; }
  const runs: [number, number][] = [];
  for (let b = n - 1; b >= 0; b--) {
    if (used[b]) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === b + 1) last[1] = b; else runs.push([b, b]);
  }
  return runs;
}

const out = (name: string, hi: number, lo: number): Port => newPort({ name, dir: "out", width: hi - lo + 1, side: "right", bits: [hi, lo] });
const withOuts = (p: BlockProps, outs: Port[]): BlockProps => ({ ...p, ports: [...p.ports.filter(x => x.dir !== "out"), ...outs] });
const width = (p: BlockProps) => sliceParts(p).input?.width ?? 8;
/** Sorties rangées du poids fort au poids faible (ordre des ports sur le bord droit, de haut en bas). */
const sorted = (outs: Port[]) => [...outs].sort((a, b) => rangeOf(b)[0] - rangeOf(a)[0]);

/** Largeur de l'entrée ; les sorties sont ramenées dans les bits qui restent (celles qui en sortent sont retirées). */
export function setInputWidth(p: BlockProps, n: number): BlockProps {
  const w = Math.max(1, Math.min(4096, Math.round(n)));
  const ports = p.ports.map(x => (x.dir === "in" && x === sliceParts(p).input ? { ...x, width: w } : x));
  const outs = ports.filter(x => x.dir === "out").flatMap(o => {
    const [h, l] = rangeOf(o);
    if (l > w - 1) return [];
    const hi = Math.min(h, w - 1);
    return [{ ...o, bits: [hi, l] as [number, number], width: hi - l + 1 }];
  });
  return { ...p, ports: [...ports.filter(x => x.dir !== "out"), ...outs] };
}

/** Change la plage d'une sortie (bornes remises dans l'entrée, haut ≥ bas). */
export function setOutRange(p: BlockProps, id: string, hi: number, lo: number): BlockProps {
  const n = width(p), h = Math.max(0, Math.min(n - 1, Math.round(hi))), l = Math.max(0, Math.min(n - 1, Math.round(lo)));
  const a = Math.max(h, l), b = Math.min(h, l);
  return { ...p, ports: p.ports.map(x => (x.id === id ? { ...x, bits: [a, b], width: a - b + 1 } : x)) };
}

const freshName = (p: BlockProps, base: string) => {
  const names = new Set(p.ports.map(x => x.name));
  let i = 0;
  while (names.has(`${base}${i}`)) i++;
  return `${base}${i}`;
};

/** « + sortie » : la première plage inutilisée (poids fort d'abord), sinon le bit 0. */
export function addOutput(p: BlockProps): BlockProps {
  const r = unusedRuns(p)[0] ?? [0, 0];
  return withOuts(p, sorted([...sliceParts(p).outs, out(freshName(p, "s"), r[0], r[1])]));
}

/** Découpage en k parts égales (la plus haute prend le reste) ; s0 = bits de poids faible. */
export function equalParts(p: BlockProps, k: number): BlockProps {
  const n = width(p), parts = Math.max(1, Math.min(n, MAX_SLICE_OUTS, Math.round(k))), size = Math.floor(n / parts), outs: Port[] = [];
  for (let i = 0; i < parts; i++) {
    const lo = i * size, hi = i === parts - 1 ? n - 1 : lo + size - 1;
    outs.push(out(`s${i}`, hi, lo));
  }
  return withOuts(p, sorted(outs));
}

/** Octets : b0 = bits 7..0, b1 = 15..8… (le dernier peut être incomplet). */
export function bytes(p: BlockProps): BlockProps {
  const n = width(p), outs: Port[] = [];
  for (let lo = 0, i = 0; lo < n && i < MAX_SLICE_OUTS; lo += 8, i++) outs.push(out(`b${i}`, Math.min(n - 1, lo + 7), lo));
  return withOuts(p, sorted(outs));
}

/** Bit par bit : une sortie par bit (64 au plus). */
export function bitByBit(p: BlockProps): BlockProps {
  const n = Math.min(width(p), MAX_SLICE_OUTS), outs: Port[] = [];
  for (let b = 0; b < n; b++) outs.push(out(`b${b}`, b, b));
  return withOuts(p, sorted(outs));
}

/** Une sortie de plus pour chaque plage de bits inutilisée. */
export function fillRest(p: BlockProps): BlockProps {
  let q = p;
  for (const [h, l] of unusedRuns(p)) q = withOuts(q, [...sliceParts(q).outs, out(freshName(q, "r"), h, l)]);
  return withOuts(q, sorted(sliceParts(q).outs));
}

/** Sorties qui se recouvrent (signalées dans le panneau). */
export function overlaps(p: BlockProps): string[] {
  const o = sliceParts(p).outs, msgs: string[] = [];
  for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) {
    const [a1, b1] = rangeOf(o[i]!), [a2, b2] = rangeOf(o[j]!);
    if (Math.min(a1, a2) >= Math.max(b1, b2)) msgs.push(`${o[i]!.name} et ${o[j]!.name} se recouvrent`);
  }
  return msgs;
}

/** Expression Verilog d'une sortie : `a[7:4]`, `a[3]`. */
export function sliceExpr(p: BlockProps, pt: Port): string {
  const [h, l] = rangeOf(pt), src = sliceParts(p).input?.name ?? "a";
  return h === l ? `${src}[${h}]` : `${src}[${h}:${l}]`;
}
