import { createBitfield } from "../bitfield/bitfield.ts";
import { blockProps, fitBlock, type GateKind, type Port } from "../blocks/blocks.ts";
import { BLOCK_PRESETS, createBlock, newPort } from "../blocks/catalog.ts";
import { grow } from "../connectors/grow.ts";
import { createState, fitState } from "../fsm/fsm.ts";
import { moveObjects } from "../model/objectOps.ts";
import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { blankTable, createTable } from "../tables/tables.ts";
import { plainDoc } from "../text/richtext.ts";
import type { FontSet } from "../text/fonts.ts";
import { createTiming, type TimingSignal } from "../timing/timing.ts";

/**
 * Objet décrit d'une phrase, rempli d'avance (touche A, nom d'un bloc posé au clavier) :
 *   mux 4 · mux 4 32 · add 32 · reg 32 pc          tableau 4x3 · tableau 4x3 Nom, Rôle, Bits
 *   registre 32 opcode:6 rs:5 rt:5                  chrono clk req ack · chrono 12 clk data
 *   pc > imem > reg 32 > alu                        fsm IDLE RUN DONE
 */
export interface Phrase { label: string; hint: string; /** Pose les objets, le premier en (x, y) ; renvoie leurs identifiants, vide s'ils ne tiennent pas. */ put(doc: SpecDocument, page: Id, x: number, y: number, fonts: FontSet): Id[] }

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Mots courts d'un bloc du catalogue. */
const ALIAS: Record<string, string> = {
  mux: "mux2", multiplexeur: "mux2", reg: "reg", registre: "reg", bascule: "reg", dff: "reg", add: "add", additionneur: "add", sub: "add", mul: "mul", multiplieur: "mul",
  cmp: "eq", comparateur: "eq", eq: "eq", shl: "shl", decalage: "shl", slice: "slice", concat: "concat", const: "const", constante: "const", in: "input", entree: "input", out: "output", sortie: "output",
  alu: "alu", ual: "alu", ram: "ram", rom: "ram", mem: "ram", memoire: "ram", fifo: "fifo", cpu: "processor", processeur: "processor", compteur: "counter", counter: "counter", controleur: "controller",
  and: "gate", et: "gate", or: "gate", ou: "gate", xor: "gate", nand: "gate", nor: "gate", not: "gate", non: "gate", bloc: "custom"
};
const GATE: Record<string, [GateKind, string]> = { and: ["and", "&"], et: ["and", "&"], or: ["or", "≥1"], ou: ["or", "≥1"], xor: ["xor", "=1"], nand: ["nand", "&"], nor: ["nor", "≥1"], not: ["not", "1"], non: ["not", "1"] };

/** Bloc nommé dans la phrase : modèle, nombre d'entrées, largeur et nom ; `null` si le premier mot n'en est pas un. */
export function blockPhrase(text: string): { preset: string; word: string; inputs: number | null; width: number | null; name: string } | null {
  const [head = "", ...rest] = text.trim().split(/\s+/), word = fold(head), preset = ALIAS[word];
  if (!preset || !head) return null;
  const nums: number[] = [], names: string[] = [];
  for (const w of rest) if (/^\d{1,4}$/.test(w) && !names.length) nums.push(+w); else names.push(w);
  if (rest.some(w => /:\d+$/.test(w)) || nums.length > 2 || nums.some(n => n < 1 || n > 1024)) return null;
  // Un multiplexeur ou une porte se dit par ses entrées ; le reste, par sa largeur.
  const many = preset === "mux2" || preset === "gate";
  const inputs = many ? nums[0] ?? null : null, width = (many ? nums[1] : nums[0]) ?? null;
  if (inputs !== null && (inputs > 32 || (inputs < 2 && preset !== "gate"))) return null;
  return { preset, word, inputs, width, name: names.join(" ") };
}

/** Le bloc de la phrase ; un nom inconnu du catalogue donne un bloc générique à ce nom. */
export function makeBlock(text: string, doc: SpecDocument, page: Id, x: number, y: number, fonts: FontSet): SpecObject {
  const b = blockPhrase(text), o = createBlock(b?.preset ?? "custom", page, x, y, fonts, { doc });
  const p = structuredClone(blockProps(o));
  if (!b) p.title = text.trim() || "Bloc";
  else {
    if (b.name) p.title = b.name;
    if (b.preset === "gate" && GATE[b.word]) { p.gate = GATE[b.word]![0]; p.glyph = GATE[b.word]![1]; if (p.gate === "not") p.ports = p.ports.filter(q => q.name !== "b"); }
    if (b.word === "rom") { p.glyph = "ROM"; p.ports = p.ports.filter(q => q.name !== "we" && q.name !== "din"); }
    if (b.inputs !== null && !(p.gate === "not")) {
      const out = p.ports.filter(q => q.dir !== "in"), sel = p.ports.filter(q => q.name === "sel"), model = p.ports.find(q => q.dir === "in" && q.side === "left")!;
      const letters = b.preset === "gate" ? (i: number) => String.fromCharCode(97 + i) : (i: number) => `d${i}`;
      const ins: Port[] = Array.from({ length: b.inputs }, (_, i) => newPort({ name: letters(i), dir: "in", side: "left", width: model.width }));
      p.ports = [...ins, ...out, ...sel.map(s => ({ ...s, width: Math.max(1, Math.ceil(Math.log2(b.inputs!))) }))];
    }
    if (b.width !== null) p.ports = p.ports.map(q => (q.clock || q.width === 1 || q.bits || q.name === "sel" ? q : { ...q, width: q.name === "y" && b.preset === "mul" ? b.width! * 2 : b.preset === "ram" && q.name === "addr" ? q.width : b.width! }));
    if (b.width !== null && b.preset === "alu") p.title = b.name || `${b.width} bits`;
  }
  o.props = p as unknown as Record<string, unknown>;
  fitBlock(o, fonts);
  return o;
}

/** Forme d'onde de départ d'après le nom : horloge, remise à zéro, bus ou simple signal. */
function signal(word: string, i: number, n: number): TimingSignal {
  const [name = "", wave] = word.split("="), f = fold(name);
  const fill = (s: string) => s.padEnd(n, ".").slice(0, n);
  if (wave) return { name, wave: wave.slice(0, 64) };
  if (/^(clk|ck|horloge|clock)/.test(f)) return { name, wave: fill("p") };
  if (/^n?(rst|reset|raz)/.test(f)) return { name, wave: fill(/_?n$|^n/.test(f) ? "01" : "10") };
  if (/(data|addr|adr|din|dout|bus|\[)/.test(f)) return { name, wave: fill("x.=.x"), data: ["D0"] };
  return { name, wave: fill(`0${".".repeat(1 + (i % 3))}1.0`) };
}

const add = (doc: SpecDocument, page: Id, o: SpecObject): Id[] => { doc.objects[o.id] = o; doc.pages.find(p => p.id === page)!.order.push(o.id); return [o.id]; };

/** Une suite d'objets reliés de gauche à droite, repliée à la ligne quand la page est trop étroite. */
function chain(names: string[], make: (name: string, doc: SpecDocument, page: Id, x: number, y: number, fonts: FontSet) => SpecObject): Phrase["put"] {
  return (doc, page, x, y, fonts) => {
    const pg = doc.pages.find(p => p.id === page)!, ids: Id[] = [];
    let last: SpecObject | null = null;
    for (const n of names) {
      const o = make(n, doc, page, x, y, fonts);
      if (!last) { add(doc, page, o); ids.push(o.id); last = o; continue; }
      const before = pg.order.length;
      if (!grow(doc, last, "right", o)) {
        // Plus de place à droite : tout recule vers la marge gauche avant de renoncer.
        const left = Math.min(...ids.map(i => doc.objects[i]!.x)), back = Math.max(0, left - (pg.margins[3] ?? 10));
        if (back) moveObjects(doc, pg.order.filter(i => ids.includes(i) || i === last!.id), -back, 0);
        if (!back || !grow(doc, last, "right", o)) return ids;
      }
      ids.push(...pg.order.slice(before));
      last = o;
    }
    return ids;
  };
}

export function parsePhrase(text: string): Phrase | null {
  const s = text.trim(), words = s.split(/\s+/), head = fold(words[0] ?? "");
  if (s.length < 2) return null;
  // Suite : « pc > imem > alu », « a -> b ».
  const parts = s.split(/\s*(?:->|→|>)\s*/).filter(Boolean);
  if (parts.length > 1 && parts.length <= 12) return { label: parts.join(" → "), hint: `${parts.length} blocs reliés`, put: chain(parts, makeBlock) };
  if (head === "fsm" && words.length > 2 && words.length <= 13) {
    const names = words.slice(1);
    return { label: `Machine : ${names.join(" → ")}`, hint: `${names.length} états`, put: chain(names, (n, doc, page, x, y, fonts) => {
      const o = createState(doc, page, x, y, fonts);
      o.props = { ...o.props, name: n };
      fitState(o, fonts);
      return o;
    }) };
  }
  const table = /^(?:tableau|tab|table)\s+(\d{1,2})\s*[x×*]\s*(\d{1,2})(?:\s+(.+))?$/i.exec(s);
  if (table && +table[1]! > 0 && +table[2]! > 0) {
    const rows = +table[1]!, cols = +table[2]!, titles = (table[3] ?? "").split(/\s*[,;|]\s*/).filter(Boolean).slice(0, cols);
    return { label: `Tableau ${rows} × ${cols}`, hint: titles.join(", ") || "vide", put: (doc, page, x, y, fonts) => {
      const pg = doc.pages.find(p => p.id === page)!, t = blankTable(rows, cols, Math.max(60, Math.min(160, pg.size.w - pg.margins[1] - x)));
      titles.forEach((v, c) => { t.cells[0]![c] = { ...t.cells[0]![c]!, text: plainDoc(v) }; });
      return add(doc, page, createTable(page, x, y, t, fonts));
    } };
  }
  const bits = /^(?:registre|reg|bits|champs|instruction)\s+(?:(\d{1,3})\s+)?((?:[^\s:]+:\d{1,3}(?:\s+|$))+)$/iu.exec(s);
  if (bits) {
    const fields = bits[2]!.trim().split(/\s+/).map(f => f.split(":") as [string, string]), sum = fields.reduce((n, [, w]) => n + +w, 0), size = bits[1] ? +bits[1] : sum;
    if (sum > 0 && sum <= size && size <= 128 && fields.every(([, w]) => +w > 0)) {
      const free = size - sum, text = [...fields.map(([n, w]) => `${n} ${w}`), ...(free ? [`- ${free}`] : [])].join("\n");
      return { label: `Registre de ${size} bits`, hint: fields.map(([n]) => n).join(" "), put: (doc, page, x, y, fonts) => add(doc, page, createBitfield(page, x, y, fonts, { bus: "", text })) };
    }
  }
  const chrono = /^(?:chrono|chronogramme|timing)\s+(?:(\d{1,2})\s+)?(\S.*)$/i.exec(s);
  if (chrono) {
    const n = Math.max(4, +(chrono[1] ?? 9)), names = chrono[2]!.split(/\s+/).slice(0, 16);
    return { label: `Chronogramme : ${names.map(w => w.split("=")[0]).join(", ")}`, hint: `${n} cycles`, put: (doc, page, x, y, fonts) => add(doc, page, createTiming(page, x, y, fonts, names.map((w, i) => signal(w, i, n)))) };
  }
  const b = blockPhrase(s);
  // Un mot seul est déjà dans la liste ; ce qui suit doit dire quelque chose de plus.
  if (b && words.length > 1 && (b.inputs !== null || b.width !== null || b.name)) {
    const label = BLOCK_PRESETS.find(p => p.id === b.preset)!.label;
    return { label: [b.preset === "gate" ? `Porte ${words[0]!.toUpperCase()}` : label, b.inputs ? `${b.inputs} entrées` : "", b.width ? `${b.width} bits` : "", b.name].filter(Boolean).join(" · "), hint: "", put: (doc, page, x, y, fonts) => add(doc, page, makeBlock(s, doc, page, x, y, fonts)) };
  }
  return null;
}
