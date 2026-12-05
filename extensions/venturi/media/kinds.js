(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ThesisKinds = factory();
})(typeof self !== "undefined" ? self : globalThis, function () {
"use strict";
/**
 * Blocs prêts à l'emploi : constante, logique, comparateur, compteur, décaleur, extraction de bits, concaténation, RAM.
 * Logique pure : ports par défaut, nom de module automatique, symbole dessiné, ports dérivés (largeur d'une sortie).
 * Les corps Verilog correspondants sont dans src/gen.js.
 */
const P = (name, dir, width, role = "", side = "") => ({ name, dir, width, role, side });

const KINDS = ["const", "logic", "cmp", "mult", "counter", "shift", "slice", "concat", "ram", "extend", "replicate", "reverse"];
const META = {
  const: { pre: "k", col: "#64748b", label: "Constante" },
  logic: { pre: "g", col: "#7c3aed", label: "Logique" },
  cmp: { pre: "c", col: "#0891b2", label: "Comparateur" },
  mult: { pre: "ml", col: "#2563eb", label: "Multiplicateur" },
  counter: { pre: "ct", col: "#16a34a", label: "Compteur" },
  shift: { pre: "sh", col: "#ca8a04", label: "Décaleur" },
  slice: { pre: "sl", col: "#be185d", label: "Extraction de bits" },
  concat: { pre: "cc", col: "#9333ea", label: "Concaténation" },
  ram: { pre: "ram", col: "#b45309", label: "RAM" },
  extend: { pre: "ext", col: "#0f766e", label: "Extension" },
  replicate: { pre: "rep", col: "#7c3aed", label: "Réplication" },
  reverse: { pre: "rev", col: "#64748b", label: "Inversion des bits" }
};
const OPS = {
  logic: [["and", "ET  (&)"], ["or", "OU  (|)"], ["xor", "OU exclusif  (^)"], ["nand", "NON-ET"], ["nor", "NON-OU"], ["xnor", "NON-OU exclusif"], ["not", "NON  (~)"]],
  cmp: [["eq", "égal  (==)"], ["ne", "différent  (!=)"], ["lt", "inférieur  (<)"], ["le", "inférieur ou égal  (<=)"], ["gt", "supérieur  (>)"], ["ge", "supérieur ou égal  (>=)"]],
  shift: [["shl", "à gauche  (<<)"], ["shr", "à droite, logique  (>>)"], ["sra", "à droite, arithmétique  (>>>)"]],
  counter: [["up", "compte"], ["down", "décompte"]]
};
const SYM = { and: "&", or: "|", xor: "^", nand: "~&", nor: "~|", xnor: "~^", not: "~", eq: "==", ne: "!=", lt: "<", le: "<=", gt: ">", ge: ">=", shl: "<<", shr: ">>", sra: ">>>" };
const letter = i => String.fromCharCode(97 + i);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.floor(+v) || lo));
const widthValue = v => Number.isFinite(+v) && String(v).trim() !== "" ? Math.max(1, Math.floor(+v)) : String(v ?? "8").trim();
const widthMul = (v, n) => typeof v === "number" ? v * n : `(${v})*${n}`;
const widthAdd = (a, b) => typeof a === "number" && typeof b === "number" ? a + b : `(${a})+(${b})`;
const dataIns = b => b.ports.filter(p => p.dir === "in" && !p.role && !p.side);
const find = (b, name) => b.ports.find(p => p.name === name);

/** Ports d'un bloc d'après ses réglages (o : op, n, w, aw, hi, lo, widths). */
function ports(kind, o = {}) {
  const w = widthValue(o.w ?? 8);
  switch (kind) {
    case "const": return [P("y", "out", w)];
    case "logic": { const n = o.op === "not" ? 1 : clamp(o.n ?? 2, 2, 8); return [...Array(n)].map((_, i) => P(letter(i), "in", w)).concat(P("y", "out", w)); }
    case "cmp": return [P("a", "in", w), P("b", "in", w), P("y", "out", 1)];
    case "mult": return [P("a", "in", w), P("b", "in", w), P("y", "out", widthMul(w, 2))];      // produit complet : pas de troncature
    case "counter": return [P("clk", "in", 1, "clk"), P("rst", "in", 1, "rst"), P("en", "in", 1, "en"), P("q", "out", w)];
    case "shift": return [P("a", "in", w), P("y", "out", w)];
    case "slice": {
      const aw = widthValue(o.w ?? 8), ranges = Array.isArray(o.slices) && o.slices.length ? o.slices : [
        { name: "lo", high: Math.ceil(aw / 2) - 1, low: 0 },
        { name: "hi", high: aw - 1, low: Math.ceil(aw / 2) }
      ];
      return [P("a", "in", aw), ...ranges.map(r => P(String(r.name || "out"), "out", Number.isFinite(+r.high) && Number.isFinite(+r.low) ? Math.max(1, Math.floor(+r.high) - Math.floor(+r.low) + 1) : `(${r.high})-(${r.low})+1`))];
    }
    case "concat": { const n = clamp(o.n ?? 2, 2, 8), ws = o.widths || []; const ins = [...Array(n)].map((_, i) => P(letter(i), "in", widthValue(ws[i] ?? 4))); return [...ins, P("y", "out", ins.reduce((s, p) => widthAdd(s, p.width), 0))]; }
    case "ram": return [P("clk", "in", 1, "clk"), P("we", "in", 1), P("addr", "in", widthValue(o.aw ?? 4)), P("din", "in", w), P("dout", "out", w)];
    case "extend": { const iw = widthValue(o.iw ?? 8), ow = widthValue(o.ow ?? 16); return [P("a", "in", iw), P("y", "out", ow)]; }
    case "replicate": { const n = clamp(o.count ?? 4, 1, 256); return [P("a", "in", w), P("y", "out", widthMul(w, n))]; }
    case "reverse": return [P("a", "in", w), P("y", "out", w)];
    default: return null;
  }
}

/** Réglages lus dans un bloc existant (pour reconstruire ses ports après une modification). */
function opts(b) {
  const o = { op: b.op, cut: b.cut, slices: b.slices };
  const ins = dataIns(b), out = b.ports.find(p => p.dir === "out");
  switch (b.kind) {
    case "const": o.w = out.width; break;
    case "logic": o.n = ins.length; o.w = ins[0] ? ins[0].width : 8; break;
    case "cmp": case "shift": case "mult": o.w = ins[0] ? ins[0].width : 8; break;
    case "counter": o.w = out.width; break;
    case "slice": o.w = (b.ports.find(p => p.dir === "in") || { width: 8 }).width; o.slices = Array.isArray(b.slices) ? b.slices : null; break;
    case "concat": o.n = ins.length; o.widths = ins.map(p => p.width); break;
    case "ram": o.w = (find(b, "din") || out).width; o.aw = (find(b, "addr") || { width: 4 }).width; break;
    case "extend": o.iw = (find(b, "a") || { width: 8 }).width; o.ow = out.width; break;
    case "replicate": o.w = (find(b, "a") || { width: 8 }).width; o.count = b.count ?? 4; break;
    case "reverse": o.w = (find(b, "a") || { width: 8 }).width; break;
  }
  return o;
}

/** Migration V1 : conserve les noms lo/hi afin que les liens existants restent valides. */
function migrateBlock(block) {
  if (!block || block.kind !== "slice" || Array.isArray(block.slices)) return block;
  const input = (block.ports || []).find(p => p.dir === "in"), w = Math.max(2, Math.floor(+(input ? input.width : 8) || 8));
  const cut = clamp(block.cut ?? Math.ceil(w / 2), 1, w - 1);
  const migrated = { ...block, slices: [{ name: "lo", high: cut - 1, low: 0 }, { name: "hi", high: w - 1, low: cut }], ports: [P("a", "in", w), P("lo", "out", cut), P("hi", "out", w - cut)] };
  delete migrated.cut;
  return migrated;
}

/** Nouveau bloc : ports, module, réglages facultatifs. */
function defaults(kind) {
  const f = { const: { value: "0" }, logic: { op: "and" }, cmp: { op: "eq" }, counter: { op: "up" }, shift: { op: "shl", amount: 1 }, slice: { slices: [{ name: "lo", high: 3, low: 0 }, { name: "hi", high: 7, low: 4 }] }, extend: { iw: 8, ow: 16, signed: false }, replicate: { count: 4 }, reverse: {} }[kind] || {};
  const b = { kind, ...f };
  b.ports = ports(kind, opts({ kind, ...f, ports: ports(kind, f) }));
  b.mod = modFor(b);
  return { ...f, ports: b.ports, mod: b.mod, compact: true };    // tous les blocs prêts à l'emploi démarrent compacts (y compris la RAM)
}

/** Nouveaux ports après une modification (patch = { op, n, w, aw, hi, lo, widths }). */
function rebuild(b, patch = {}) {
  const o = { ...opts(b), ...patch };
  if (b.kind === "slice" && !Array.isArray(o.slices)) {
    const w = widthValue(o.w || 8), cut = clamp(o.cut ?? Math.ceil((+w || 8) / 2), 1, Math.max(1, (+w || 8) - 1));
    o.slices = [{ name: "lo", high: cut - 1, low: 0 }, { name: "hi", high: w - 1, low: cut }];
  }
  return ports(b.kind, o);
}

/** Nom de module automatique d'un bloc. */
function modFor(b) {
  const n = dataIns(b).length;
  switch (b.kind) {
    case "const": return "constn";
    case "logic": return b.op === "not" ? "inv" : `${b.op || "and"}${n}`;
    case "cmp": return `cmp_${b.op || "eq"}`;
    case "mult": return `mult${n}`;
    case "counter": return `counter_${b.op || "up"}`;
    case "shift": return `shift_${b.op || "shl"}`;
    case "slice": return "slice";
    case "concat": return `concat${n}`;
    case "ram": return "ram";
    case "extend": return "extend";
    case "replicate": return "replicate";
    case "reverse": return "reverse";
    default: return b.mod;
  }
}

const AUTO = {
  const: /^constn(_\d+)?$/, logic: /^((and|or|xor|nand|nor|xnor)\d+|inv)(_\d+)?$/, cmp: /^cmp_(eq|ne|lt|le|gt|ge)(_\d+)?$/,
  mult: /^mult\d+(_\d+)?$/, counter: /^counter_(up|down)(_\d+)?$/, shift: /^shift_(shl|shr|sra)(_\d+)?$/, slice: /^slice(_\d+)?$/, concat: /^concat\d+(_\d+)?$/, ram: /^ram(_\d+)?$/
};
/** Vrai si le nom de module de `b` est un nom automatique (il peut suivre les réglages du bloc). */
const isAuto = b => !!AUTO[b.kind] && AUTO[b.kind].test(b.mod || "");

/** Texte dessiné au centre d'un bloc compact (null = rien de particulier). */
function symbol(b) {
  switch (b.kind) {
    case "const": { const v = String(b.value ?? "0"); return v.length > 6 ? v.slice(0, 5) + "…" : v; }
    case "logic": case "cmp": return SYM[b.op || (b.kind === "logic" ? "and" : "eq")];
    case "mult": return "×";
    case "shift": return `${SYM[b.op || "shl"]}${Math.max(0, Math.floor(b.amount) || 0)}`;
    case "slice": return "[ ]";
    case "extend": return b.signed ? "SXT" : "ZXT";
    case "replicate": return `{${b.count || 4}{a}}`;
    case "reverse": return "REV";
    case "concat": return "{ }";
    case "counter": return b.op === "down" ? "−1" : "+1";
    default: return null;
  }
}

/** Ports calculés par le bloc lui-même (largeur d'une sortie). Retourne true si quelque chose a changé. */
function syncDerived(b) {
  const y = find(b, "y");
  let want = null;
  if (b.kind === "cmp") want = 1;
  else if (b.kind === "concat") want = dataIns(b).reduce((s, p) => widthAdd(s, p.width), 0);
  if (!y || want === null || y.width === want) return false;
  y.width = want;
  return true;
}

/**
 * Valeur d'une constante : décimal, signé (`-1`), hexadécimal (`0x` ou `0o`/`0b`), ou littéral Verilog direct
 * (`8'hFF`, `4'b1010` — la largeur donnée est ignorée, celle du bloc fait foi). Les séparateurs `_` sont acceptés.
 */
function parseValue(raw) {
  const s = String(raw ?? "0").trim().replace(/_/g, "");
  let m;
  if ((m = s.match(/^\d+'([bodh])([0-9a-f]+)$/i))) return { base: m[1].toLowerCase(), neg: false, digits: m[2] };
  if ((m = s.match(/^(-?)0x([0-9a-f]+)$/i))) return { base: "h", neg: !!m[1], digits: m[2] };
  if ((m = s.match(/^(-?)0o([0-7]+)$/i))) return { base: "o", neg: !!m[1], digits: m[2] };
  if ((m = s.match(/^(-?)0b([01]+)$/i))) return { base: "b", neg: !!m[1], digits: m[2] };
  if ((m = s.match(/^(-?)(\d+)$/))) return { base: "d", neg: !!m[1], digits: m[2] };
  return null;
}
const BASE_PREFIX = { b: "0b", o: "0o", h: "0x" };
const toBig = p => { const abs = p.base === "d" ? BigInt(p.digits) : BigInt(BASE_PREFIX[p.base] + p.digits); return p.neg ? -abs : abs; };
/** Valeur d'une constante en Verilog (`8'd255`, `8'hFF`, `8'b1010`, `8'o17`), ou null si elle est invalide. Les
 *  valeurs négatives et celles qui dépassent `w` bits sont ramenées en complément à deux sur `w` bits. */
function valueLiteral(raw, w) {
  const p = parseValue(raw);
  if (!p) return null;
  const u = toBig(p) & ((1n << BigInt(w)) - 1n);
  return `${w}'${p.base}${u.toString({ b: 2, o: 8, d: 10, h: 16 }[p.base])}`;
}
/** Valeur numérique d'une constante (BigInt signé) ou null. */
function valueNumber(raw) { const p = parseValue(raw); return p ? toBig(p) : null; }

return { KINDS, META, OPS, SYM, ports, opts, defaults, rebuild, migrateBlock, modFor, isAuto, symbol, syncDerived, valueLiteral, valueNumber, dataIns, clamp, widthValue, widthMul, widthAdd };
});
