import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import type { RtDoc, RtMark } from "../text/richtext.ts";
import type { Merge, TableProps } from "../tables/tables.ts";
import { connectorProps, endObject } from "../connectors/connectors.ts";
import { outputLines, splitTransition, stateProps } from "./fsm.ts";

/**
 * Une machine à états vue comme un tout : les états reliés par des transitions (composante connexe), dans un ordre
 * de lecture logique (état initial, puis parcours en largeur). Sert à la vérifier, à en tirer ses tableaux
 * (transitions, sorties) et un squelette Verilog.
 */

export interface FsmTransition { o: SpecObject; from: SpecObject; to: SpecObject; cond: string; action: string }
export interface Machine { states: SpecObject[]; transitions: FsmTransition[] }

/** Condition « toujours vraie » : vide, `1`, `else`, `sinon`, `true`. */
export const isDefault = (cond: string) => /^\s*(|1|1'b1|else|sinon|true|toujours)\s*$/i.test(cond);

/** Transitions entre états de la page (fils dont les deux bouts sont des états). */
function transitionsOf(doc: SpecDocument, page: Id): FsmTransition[] {
  const out: FsmTransition[] = [];
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "connector" || o.page !== page) continue;
    const c = connectorProps(o), a = endObject(c.from), b = endObject(c.to);
    const from = a ? doc.objects[a] : undefined, to = b ? doc.objects[b] : undefined;
    if (from?.type !== "state" || to?.type !== "state") continue;
    const { cond, action } = splitTransition(c.label);
    out.push({ o, from, to, cond: cond.trim(), action: action.trim() });
  }
  return out;
}

/** Ordre de lecture d'une page (haut en bas, gauche à droite, par bandes de 5 mm). */
const reading = (a: SpecObject, b: SpecObject) => Math.round(a.y / 5) - Math.round(b.y / 5) || a.x - b.x;

/** Machine(s) contenant les états `seeds` (les états d'une sélection) ; vide s'il n'y en a aucun. */
export function machineOf(doc: SpecDocument, seeds: Id[]): Machine {
  const first = seeds.map(id => doc.objects[id]).find(o => o?.type === "state");
  if (!first) return { states: [], transitions: [] };
  const all = transitionsOf(doc, first.page);
  const adj = new Map<Id, Id[]>();
  const link = (a: Id, b: Id) => { const l = adj.get(a) ?? []; l.push(b); adj.set(a, l); };
  for (const t of all) { link(t.from.id, t.to.id); link(t.to.id, t.from.id); }
  // Composante connexe (sans tenir compte du sens).
  const inMachine = new Set<Id>(), stack = seeds.filter(id => doc.objects[id]?.type === "state" && doc.objects[id]!.page === first.page);
  while (stack.length) { const id = stack.pop()!; if (inMachine.has(id)) continue; inMachine.add(id); stack.push(...(adj.get(id) ?? [])); }
  const members = [...inMachine].map(id => doc.objects[id]!).sort(reading);
  // Ordre : initial(aux), puis largeur d'abord en suivant le sens des transitions ; le reste en ordre de lecture.
  const transitions = all.filter(t => inMachine.has(t.from.id));
  const out = new Map<Id, SpecObject[]>();
  for (const t of transitions) { const l = out.get(t.from.id) ?? []; if (!l.includes(t.to)) l.push(t.to); out.set(t.from.id, l); }
  for (const l of out.values()) l.sort(reading);
  const order: SpecObject[] = [], seen = new Set<Id>();
  const queue = members.filter(s => stateProps(s).initial);
  const visit = (s: SpecObject) => { if (!seen.has(s.id)) { seen.add(s.id); order.push(s); } };
  for (let i = 0; i < queue.length; i++) { const s = queue[i]!; if (seen.has(s.id)) continue; visit(s); queue.push(...(out.get(s.id) ?? [])); }
  for (const s of members) visit(s);
  const rank = new Map(order.map((s, i) => [s.id, i]));
  // Transitions dans l'ordre des états, conditions avant le cas par défaut.
  transitions.sort((a, b) => rank.get(a.from.id)! - rank.get(b.from.id)! || Number(isDefault(a.cond)) - Number(isDefault(b.cond)) || rank.get(a.to.id)! - rank.get(b.to.id)!);
  return { states: order, transitions };
}

/* ---------- Vérification ---------- */

export interface Issue { level: "error" | "warn"; msg: string; ids: Id[] }

const names = (l: SpecObject[]) => l.map(s => stateProps(s).name || "(sans nom)").join(", ");

/** Défauts d'une machine : état initial, noms, états inaccessibles ou sans issue, transitions ambiguës. */
export function checkMachine(m: Machine): Issue[] {
  const is: Issue[] = [];
  if (!m.states.length) return is;
  const init = m.states.filter(s => stateProps(s).initial);
  if (!init.length) is.push({ level: "error", msg: "Aucun état initial", ids: [] });
  else if (init.length > 1) is.push({ level: "error", msg: `Plusieurs états initiaux : ${names(init)}`, ids: init.map(s => s.id) });
  const byName = new Map<string, SpecObject[]>();
  for (const s of m.states) { const n = stateProps(s).name.trim(); byName.set(n, [...(byName.get(n) ?? []), s]); }
  for (const [n, l] of byName) {
    if (!n) is.push({ level: "error", msg: "État sans nom", ids: l.map(s => s.id) });
    else if (l.length > 1) is.push({ level: "error", msg: `Nom en double : ${n} (×${l.length})`, ids: l.map(s => s.id) });
  }
  if (init.length) {
    const reached = new Set<Id>(init.map(s => s.id)), queue = [...init];
    while (queue.length) { const s = queue.pop()!; for (const t of m.transitions) if (t.from === s && !reached.has(t.to.id)) { reached.add(t.to.id); queue.push(t.to); } }
    const lost = m.states.filter(s => !reached.has(s.id));
    if (lost.length) is.push({ level: "warn", msg: `Inaccessible${lost.length > 1 ? "s" : ""} : ${names(lost)}`, ids: lost.map(s => s.id) });
  }
  const dead = m.states.filter(s => !stateProps(s).final && !m.transitions.some(t => t.from === s && t.to !== s));
  if (dead.length && m.states.length > 1) is.push({ level: "warn", msg: `Sans issue : ${names(dead)}`, ids: dead.map(s => s.id) });
  for (const s of m.states) {
    const outs = m.transitions.filter(t => t.from === s), n = stateProps(s).name;
    const dflt = outs.filter(t => isDefault(t.cond));
    if (dflt.length > 1) is.push({ level: "error", msg: `${n} : ${dflt.length} transitions sans condition`, ids: dflt.map(t => t.o.id) });
    const seen = new Map<string, FsmTransition>();
    for (const t of outs) {
      if (isDefault(t.cond)) continue;
      const k = t.cond.replace(/\s+/g, "");
      const o = seen.get(k);
      if (o && o.to !== t.to) is.push({ level: "error", msg: `${n} : « ${t.cond} » mène à deux états`, ids: [o.o.id, t.o.id] });
      seen.set(k, t);
    }
  }
  return is;
}

/* ---------- Sorties ---------- */

/** Une ligne de sortie : `busy` (= 1) ou `sel = 2` / `sel <= 2`. */
export function parseOutput(line: string): { signal: string; value: string } {
  const m = /^\s*([A-Za-z_][\w.[\]:]*)\s*(?:<=|:=|=)\s*(.+?)\s*;?\s*$/.exec(line);
  return m ? { signal: m[1]!, value: m[2]! } : { signal: line.trim().replace(/;$/, ""), value: "1" };
}

/** Signaux de sortie de Moore de la machine, dans l'ordre d'apparition. */
export function mooreSignals(m: Machine): string[] {
  const out: string[] = [];
  for (const s of m.states) for (const l of outputLines(stateProps(s))) { const { signal } = parseOutput(l); if (!out.includes(signal)) out.push(signal); }
  return out;
}

/** Signaux de sortie de Mealy (actions des transitions, séparées par `,` ou `;`). */
export function mealySignals(m: Machine): string[] {
  const out: string[] = [];
  for (const t of m.transitions) for (const a of actionsOf(t)) { const { signal } = parseOutput(a); if (!out.includes(signal)) out.push(signal); }
  return out;
}

const actionsOf = (t: FsmTransition) => t.action.split(/[;,]/).map(s => s.trim()).filter(Boolean);

/* ---------- Tableaux ---------- */

const para = (s: string, marks?: RtMark[]): RtDoc => (s ? { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s, ...(marks ? { marks } : {}) }] }] } : { type: "doc", content: [{ type: "paragraph" }] });
const head = (s: string) => ({ text: para(s, [{ type: "strong" }]) });
const code = (s: string) => ({ text: para(s, s ? [{ type: "code" }] : undefined) });
const txt = (s: string) => ({ text: para(s) });
/** Largeur (mm) d'une colonne de code d'après son texte le plus long. */
const colW = (texts: string[], min: number) => Math.min(70, Math.max(min, Math.ceil(Math.max(0, ...texts.map(t => t.length)) * 1.75 + 6)));

/** Tableau des transitions : état, condition, état suivant, action (cellules de l'état fusionnées). */
export function transitionTable(m: Machine): TableProps {
  const rows: { s: SpecObject; cells: ReturnType<typeof txt>[] }[] = [];
  for (const s of m.states) {
    const outs = m.transitions.filter(t => t.from === s), name = stateProps(s).name;
    if (!outs.length) { rows.push({ s, cells: [code(name), txt("—"), code(name), txt("")] }); continue; }
    for (const t of outs) {
      const cond = isDefault(t.cond) ? (outs.length > 1 ? "sinon" : "toujours") : t.cond;
      rows.push({ s, cells: [code(name), isDefault(t.cond) ? txt(cond) : code(cond), code(stateProps(t.to).name), t.action ? code(t.action) : txt("")] });
    }
  }
  const merges: Merge[] = [];
  for (let i = 0; i < rows.length;) {
    let j = i; while (j + 1 < rows.length && rows[j + 1]!.s === rows[i]!.s) j++;
    if (j > i) merges.push({ r: i + 1, c: 0, rs: j - i + 1, cs: 1 });
    i = j + 1;
  }
  const stateNames = m.states.map(s => stateProps(s).name);
  return {
    cols: [colW(stateNames, 22), colW(m.transitions.map(t => t.cond), 34), colW(stateNames, 24), colW(m.transitions.map(t => t.action), 26)],
    headerRows: 1, borders: "all", template: "fsm-transitions",
    cells: [["État", "Condition", "État suivant", "Action"].map(head), ...rows.map(r => r.cells)],
    ...(merges.length ? { merges } : {})
  };
}

/** Tableau des sorties de Moore : un état par ligne, un signal par colonne (0 quand la sortie n'est pas active). */
export function outputTable(m: Machine): TableProps | null {
  const sigs = mooreSignals(m);
  if (!sigs.length) return null;
  const val = (s: SpecObject, sig: string) => outputLines(stateProps(s)).map(parseOutput).find(o => o.signal === sig)?.value ?? "0";
  const rows = m.states.map(s => [code(stateProps(s).name), ...sigs.map(g => ({ ...code(val(s, g)), align: "center" as const }))]);
  return {
    cols: [colW(m.states.map(s => stateProps(s).name), 22), ...sigs.map(g => colW([g, ...m.states.map(s => val(s, g))], 14))],
    headerRows: 1, borders: "all", template: "fsm-outputs",
    cells: [[head("État"), ...sigs.map(g => ({ text: para(g, [{ type: "strong" }, { type: "code" }]), align: "center" as const }))], ...rows]
  };
}

/* ---------- Verilog ---------- */

const KEYWORDS = new Set("always and assign begin case default else end endcase endmodule if initial inout input module negedge or output parameter localparam posedge reg wire not xor nand nor logic".split(" "));

/** Identifiant Verilog valide tiré d'un nom libre (« S 0 » → S_0, « 1st » → S_1st). */
export function vIdent(s: string): string {
  let v = s.trim().replace(/[^A-Za-z0-9_]/g, "_").replace(/_+/g, "_");
  if (!v || /^\d/.test(v)) v = `S_${v}`;
  return KEYWORDS.has(v) ? `${v}_st` : v;
}

/** Identifiants d'une expression (littéraux dimensionnés et nombres exclus). */
const identifiers = (e: string) => [...e.replace(/\d*'[sS]?[bodhBODH][0-9a-fA-F_xzXZ?]+/g, " ").matchAll(/\b[A-Za-z_][\w]*\b/g)].map(m => m[0]).filter(w => !KEYWORDS.has(w));

/** Largeur d'un signal d'après les valeurs qu'il prend (nombres seulement ; 1 bit sinon). */
function widthOf(values: string[]): number {
  let max = 1;
  for (const v of values) {
    const n = /^\d+$/.test(v) ? Number(v) : /^\d*'[bB]([01_]+)$/.test(v) ? parseInt(v.replace(/^\d*'[bB]/, "").replace(/_/g, ""), 2) : /^\d*'[hH]([0-9a-fA-F_]+)$/.test(v) ? parseInt(v.replace(/^\d*'[hH]/, "").replace(/_/g, ""), 16) : 0;
    max = Math.max(max, n);
  }
  return Math.max(1, Math.ceil(Math.log2(max + 1)));
}

const lit = (w: number, v: string) => (w === 1 && /^[01]$/.test(v) ? `1'b${v}` : /^\d+$/.test(v) ? `${w}'d${v}` : v);

/**
 * Squelette Verilog de la machine (style deux processus) : registre d'état à reset asynchrone actif bas, logique
 * d'état suivant (`case`), sorties de Moore et de Mealy combinatoires à 0 par défaut. Les entrées sont déduites des
 * conditions (1 bit) : à relire.
 */
export function machineVerilog(m: Machine, module = "fsm"): string {
  const id = new Map<SpecObject, string>(), used = new Set<string>();
  for (const s of m.states) { let v = vIdent(stateProps(s).name), k = 2; while (used.has(v)) v = `${vIdent(stateProps(s).name)}_${k++}`; used.add(v); id.set(s, v); }
  const W = Math.max(1, Math.ceil(Math.log2(Math.max(2, m.states.length))));
  const init = m.states.find(s => stateProps(s).initial) ?? m.states[0];
  const moore = mooreSignals(m), mealy = mealySignals(m).filter(s => !moore.includes(s));
  const values = new Map<string, string[]>();
  const note = (sig: string, v: string) => values.set(sig, [...(values.get(sig) ?? []), v]);
  for (const s of m.states) for (const l of outputLines(stateProps(s))) { const o = parseOutput(l); note(o.signal, o.value); }
  for (const t of m.transitions) for (const a of actionsOf(t)) { const o = parseOutput(a); note(o.signal, o.value); }
  const widths = new Map([...moore, ...mealy].map(s => [s, widthOf(values.get(s) ?? [])]));
  const outs = new Set([...moore, ...mealy]);
  const inputs: string[] = [];
  const exprs = [...m.transitions.map(t => (isDefault(t.cond) ? "" : t.cond)), ...[...values.values()].flat()];
  for (const e of exprs) for (const w of identifiers(e)) if (!outs.has(w) && !used.has(w) && !["clk", "rst_n", "state", "next"].includes(w) && !inputs.includes(w)) inputs.push(w);
  // Largeur d'une entrée comparée à une constante (« cnt == 3 » : 2 bits).
  const inW = new Map<string, number>();
  for (const e of exprs) for (const c of e.matchAll(/([A-Za-z_]\w*)\s*(?:===?|!==?|<=|>=|<|>)\s*(\d+|\d*'[bdhBDH][0-9a-fA-F_]+)/g)) inW.set(c[1]!, Math.max(inW.get(c[1]!) ?? 1, widthOf([c[2]!.replace(/^\d*'[dD]/, "")])));
  const range = (w: number) => (w > 1 ? `[${w - 1}:0] ` : "");
  const L: string[] = [];
  L.push(`// Généré par SPEC : squelette à relire.`);
  L.push(`module ${vIdent(module)} (`);
  const ports = [
    "  input  wire clk",
    "  input  wire rst_n",
    ...inputs.map(i => `  input  wire ${range(inW.get(i) ?? 1)}${i}`),
    ...[...outs].map(o => `  output reg  ${range(widths.get(o)!)}${o}`)
  ];
  L.push(ports.join(",\n"));
  L.push(`);`);
  L.push("");
  L.push(`  localparam ${range(W)}${m.states.map((s, i) => `${id.get(s)} = ${W}'d${i}`).join(",\n             " + " ".repeat(range(W).length))};`);
  L.push("");
  L.push(`  reg ${range(W)}state, next;`);
  L.push("");
  L.push(`  always @(posedge clk or negedge rst_n)`);
  L.push(`    if (!rst_n) state <= ${init ? id.get(init) : `${W}'d0`};`);
  L.push(`    else        state <= next;`);
  L.push("");
  L.push(`  // État suivant${mealy.length ? " et sorties de Mealy" : ""}`);
  L.push(`  always @* begin`);
  L.push(`    next = state;`);
  for (const o of mealy) L.push(`    ${o} = ${lit(widths.get(o)!, "0")};`);
  L.push(`    case (state)`);
  for (const s of m.states) {
    const outsOf = m.transitions.filter(t => t.from === s);
    if (!outsOf.length) continue;
    const conds = outsOf.filter(t => !isDefault(t.cond)), dflt = outsOf.find(t => isDefault(t.cond));
    // Une seule transition sans action : une ligne.
    if (outsOf.length === 1 && !actionsOf(outsOf[0]!).length) {
      const t = outsOf[0]!;
      L.push(`      ${id.get(s)}: ${dflt ? "" : `if (${t.cond}) `}next = ${id.get(t.to)};`);
      continue;
    }
    L.push(`      ${id.get(s)}: begin`);
    const body = (t: FsmTransition, ind: string) => {
      const lines = [...actionsOf(t).map(a => { const o = parseOutput(a); return `${o.signal} = ${lit(widths.get(o.signal) ?? 1, o.value)};`; }), `next = ${id.get(t.to)};`];
      return lines.length === 1 ? ` ${lines[0]}` : ` begin\n${lines.map(l => `${ind}  ${l}`).join("\n")}\n${ind}end`;
    };
    conds.forEach((t, i) => L.push(`        ${i ? "else if" : "if"} (${t.cond})${body(t, "        ")}`));
    if (dflt) L.push(conds.length ? `        else${body(dflt, "        ")}` : `        ${body(dflt, "        ").trimStart()}`);
    L.push(`      end`);
  }
  L.push(`      default: next = ${init ? id.get(init) : `${W}'d0`};`);
  L.push(`    endcase`);
  L.push(`  end`);
  if (moore.length) {
    L.push("");
    L.push(`  // Sorties de Moore (actives seulement dans les états indiqués)`);
    L.push(`  always @* begin`);
    for (const o of moore) L.push(`    ${o} = ${lit(widths.get(o)!, "0")};`);
    L.push(`    case (state)`);
    for (const s of m.states) {
      const ls = outputLines(stateProps(s)).map(parseOutput);
      if (!ls.length) continue;
      const one = (o: { signal: string; value: string }) => `${o.signal} = ${lit(widths.get(o.signal)!, o.value)};`;
      L.push(ls.length === 1 ? `      ${id.get(s)}: ${one(ls[0]!)}` : `      ${id.get(s)}: begin ${ls.map(one).join(" ")} end`);
    }
    L.push(`      default: ;`);
    L.push(`    endcase`);
    L.push(`  end`);
  }
  L.push("");
  L.push(`endmodule`);
  return L.join("\n");
}
