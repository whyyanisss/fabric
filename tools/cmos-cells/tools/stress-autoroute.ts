// Fiabilité du layout automatique sur des portes CMOS tirées au hasard (tirage reproductible).
//   node tools/stress-autoroute.ts [nombre] [étages max]
import { readFileSync } from "node:fs";
import { autoLayout } from "../src/core/autoroute.ts";
import { circuit, type DeviceKind } from "../src/core/schematic.ts";
import type { Rules } from "../src/core/types.ts";
import { netSchematic } from "../test/circuits.ts";

const rules = JSON.parse(readFileSync(new URL("../rules/demo.rules.json", import.meta.url), "utf8")) as Rules;
const count = Number(process.argv[2] ?? 60), stages = Number(process.argv[3] ?? 3);
let seed = 7;
const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

type Expr = string | { op: "and" | "or"; args: Expr[] };
const expr = (vars: string[]): Expr => {
  if (vars.length === 1) return vars[0]!;
  const cut = 1 + rnd(vars.length - 1);
  return { op: rnd(2) ? "and" : "or", args: [expr(vars.slice(0, cut)), expr(vars.slice(cut))] };
};

const results = new Map<number, { ok: number; total: number; ms: number }>();
let fresh = 0;
for (let i = 0; i < count; i++) {
  const list: [DeviceKind, string, string, string][] = [];
  const inputs = ["A", "B", "C", "D", "E", "F"].slice(0, 2 + rnd(3));
  const signals = [...inputs], levels = 1 + rnd(stages);
  for (let k = 0; k < levels; k++) {
    const out = k === levels - 1 ? "Y" : `g${k}`;
    const vars = [...signals].sort(() => rnd(3) - 1).slice(0, 2 + rnd(Math.min(3, signals.length - 1)));
    // Réseau série-parallèle : `and` en série côté N, en parallèle côté P (et inversement pour `or`).
    const net = (e: Expr, kind: DeviceKind, top: string, bottom: string) => {
      if (typeof e === "string") { list.push([kind, e, top, bottom]); return; }
      const series = (e.op === "and") === (kind === "nmos");
      if (!series) { for (const a of e.args) net(a, kind, top, bottom); return; }
      let from = top;
      e.args.forEach((a, j) => { const to = j === e.args.length - 1 ? bottom : `m${++fresh}`; net(a, kind, from, to); from = to; });
    };
    const e = expr(vars);
    net(e, "pmos", "VDD", out);
    net(e, "nmos", out, "GND");
    signals.push(out);
  }
  const s = netSchematic(list, inputs, ["Y"]);
  const c = circuit(s);
  if (c.erc.some(x => x.level === "error")) continue;
  const start = performance.now(), r = autoLayout(c, rules, "R"), ms = performance.now() - start;
  const size = Math.ceil(list.length / 8) * 8;
  const e = results.get(size) ?? { ok: 0, total: 0, ms: 0 };
  e.total++;
  e.ok += Number(r.complete);
  e.ms = Math.max(e.ms, ms);
  results.set(size, e);
  if (process.argv.includes("--each")) console.log(`  ${list.length} transistors : ${r.complete ? "complet" : `${r.unrouted.length} nœud(s) à finir`} en ${(ms / 1000).toFixed(1)} s`);
}
for (const [size, r] of [...results].sort((a, b) => a[0] - b[0]))
  console.log(`≤ ${size} transistors : ${r.ok}/${r.total} complets, au pire ${(r.ms / 1000).toFixed(1)} s`);
