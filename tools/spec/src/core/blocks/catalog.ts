import type { SpecDocument, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontSet } from "../text/fonts.ts";
import { PITCH, blockNaturalSize as blockMinSize, blockProps, isCompact, type BlockForm, type BlockProps, type Category, type Port, type PortDir, type Side } from "./blocks.ts";

/**
 * Catalogue intégré des blocs.
 *
 * - **Blocs de base** (style Venturi) : compacts, un symbole et un nom d'instance numéroté (`a1`, `r2`…), des ports
 *   sans nom. Opérateurs, registre, multiplexeur, entrées / sorties de schéma, constante.
 * - **Blocs fonctionnels** : processeur, mémoire, FIFO, contrôleur, interface… avec titre, sous-titre et noms de
 *   ports.
 *
 * Le bloc créé est autonome (aucun lien vers le catalogue). La bibliothèque de composants paramétrés, personnels ou
 * partagés, viendra en J9.
 */
export interface BlockPreset {
  id: string;
  label: string;
  /** Mots-clés de la recherche (outil B). */
  keywords: string;
  /** Famille dans le menu. */
  group: "base" | "function";
  /** Préfixe du nom d'instance (« a » → a1, a2…) ; sans préfixe, le titre est fixe. */
  prefix?: string;
  /** Couleur propre (sinon celle de la catégorie). */
  color?: string;
  props: Omit<BlockProps, "ports" | "variant"> & { ports: Omit<Port, "id">[] };
}

const P = (name: string, dir: PortDir, side: Side, width = 1, clock = false): Omit<Port, "id"> =>
  ({ name, dir, width, side, ...(clock ? { clock: true } : {}) });

const fn = (id: string, label: string, keywords: string, category: Category, title: string, subtitle: string, ports: Omit<Port, "id">[], form: BlockForm = "rect"): BlockPreset =>
  ({ id, label, keywords, group: "function", props: { title, ...(subtitle ? { subtitle } : {}), category, form, ports, preset: id } });

const op = (id: string, label: string, keywords: string, category: Category, prefix: string, glyph: string, ports: Omit<Port, "id">[], extra: Partial<BlockPreset> & { form?: BlockForm } = {}): BlockPreset => {
  const { form = "rect", ...rest } = extra;
  return { id, label, keywords, group: "base", prefix, ...rest, props: { title: prefix, category, form, compact: true, ...(glyph ? { glyph } : {}), ports, preset: id } };
};

const ab = (w: number, out = w): Omit<Port, "id">[] => [P("a", "in", "left", w), P("b", "in", "left", w), P("y", "out", "right", out)];

export const BLOCK_PRESETS: BlockPreset[] = [
  // Blocs de base (Venturi)
  op("input", "Entrée", "entrée input port din in e/s", "io", "din", "", [P("y", "out", "right", 8)], { form: "input" }),
  op("output", "Sortie", "sortie output port dout out e/s", "io", "dout", "", [P("a", "in", "left", 8)], { form: "output", color: "#DB2777" }),
  op("const", "Constante", "constante constant valeur literal", "constant", "", "", [P("y", "out", "right", 8)], { form: "const" }),
  op("reg", "Registre", "registre register bascule flip-flop dff pipeline", "sequential", "r", "", [P("d", "in", "left", 8), P("q", "out", "right", 8)], { form: "reg" }),
  op("add", "Additionneur", "additionneur adder somme plus +", "arithmetic", "a", "+", ab(8), { color: "#EA580C" }),
  op("sub", "Soustracteur", "soustracteur subtract moins -", "arithmetic", "s", "−", ab(8), { color: "#EA580C" }),
  op("mul", "Multiplieur", "multiplieur multiplier produit fois ×", "arithmetic", "ml", "×", ab(8, 16), { color: "#2563EB" }),
  op("and", "ET logique", "et and porte logique &", "logic", "g", "&", ab(8)),
  op("or", "OU logique", "ou or porte logique |", "logic", "g", "|", ab(8)),
  op("xor", "OU exclusif", "xor ou exclusif porte logique ^", "logic", "g", "^", ab(8)),
  op("not", "NON logique", "non not inverseur ~", "logic", "g", "~", [P("a", "in", "left", 8), P("y", "out", "right", 8)]),
  op("eq", "Comparateur", "comparateur égal equal == compare", "compare", "c", "==", ab(8, 1)),
  op("lt", "Inférieur", "inférieur less than < compare", "compare", "c", "<", ab(8, 1)),
  op("shl", "Décalage", "décalage shift gauche << barrel", "shift", "sh", "<<1", [P("a", "in", "left", 8), P("y", "out", "right", 8)]),
  op("slice", "Extraction de bits", "extraction tranche slice bits [:] sélecteur découpage bus", "bits", "sl", "[:]", [P("a", "in", "left", 8), { ...P("hi", "out", "right", 4), bits: [7, 4] }, { ...P("lo", "out", "right", 4), bits: [3, 0] }]),
  op("concat", "Concaténation", "concaténation concat bits {,}", "bits", "cc", "{,}", [P("a", "in", "left", 4), P("b", "in", "left", 4), P("y", "out", "right", 8)]),
  op("mux2", "Multiplexeur", "mux multiplexeur sélecteur", "processing", "m", "", [P("d0", "in", "left", 8), P("d1", "in", "left", 8), P("y", "out", "right", 8), P("sel", "in", "bottom")], { form: "mux" }),
  // Blocs fonctionnels
  fn("processor", "Processeur", "cpu processeur dsp coeur core", "processing", "Processeur", "RV32I", [
    P("clk", "in", "left", 1, true), P("rst_n", "in", "left"), P("irq", "in", "left", 4),
    P("mem", "inout", "right", 32), P("dbg", "out", "right")
  ]),
  fn("alu", "ALU", "alu ual arithmétique additionneur mac", "arithmetic", "ALU", "32 bits", [
    P("a", "in", "left", 32), P("b", "in", "left", 32), P("op", "in", "left", 4),
    P("y", "out", "right", 32), P("flags", "out", "right", 4)
  ]),
  fn("ram", "Mémoire RAM", "ram rom mémoire memory sram", "memory", "RAM", "1024 × 32", [
    P("clk", "in", "left", 1, true), P("we", "in", "left"), P("addr", "in", "left", 10), P("din", "in", "left", 32),
    P("dout", "out", "right", 32)
  ]),
  fn("fifo", "FIFO", "fifo file tampon buffer mémoire", "memory", "FIFO", "16 × 8", [
    P("wr_clk", "in", "left", 1, true), P("wr_en", "in", "left"), P("din", "in", "left", 8), P("full", "out", "left"),
    P("rd_clk", "in", "right", 1, true), P("rd_en", "in", "right"), P("dout", "out", "right", 8), P("empty", "out", "right")
  ]),
  fn("register", "Registre (détaillé)", "registre register bascule flip-flop dff", "sequential", "Registre", "8 bits", [
    P("clk", "in", "left", 1, true), P("en", "in", "left"), P("d", "in", "left", 8), P("q", "out", "right", 8)
  ]),
  fn("counter", "Compteur", "compteur counter timer", "sequential", "Compteur", "modulo 256", [
    P("clk", "in", "left", 1, true), P("rst_n", "in", "left"), P("en", "in", "left"), P("count", "out", "right", 8), P("ovf", "out", "right")
  ]),
  fn("controller", "Contrôleur", "contrôleur controller fsm machine arbitre", "control", "Contrôleur", "FSM", [
    P("clk", "in", "left", 1, true), P("rst_n", "in", "left"), P("start", "in", "left"),
    P("busy", "out", "right"), P("done", "out", "right")
  ]),
  fn("uart", "Interface UART", "uart interface série serial spi i2c e/s io", "interface", "UART TX", "115 200 bauds", [
    P("clk", "in", "left", 1, true), P("data", "in", "left", 8), P("valid", "in", "left"),
    P("tx", "out", "right"), P("ready", "out", "right")
  ]),
  fn("mux", "Multiplexeur (détaillé)", "mux multiplexeur sélecteur", "processing", "MUX", "", [
    P("d0", "in", "left", 8), P("d1", "in", "left", 8), P("y", "out", "right", 8), P("sel", "in", "bottom")
  ], "mux"),
  fn("subsystem", "Sous-système", "sous-système subsystem hiérarchie module", "subsystem", "Sous-système", "", [
    P("in", "in", "left", 8), P("out", "out", "right", 8)
  ]),
  fn("custom", "Bloc personnalisé", "bloc personnalisé custom générique", "custom", "Bloc", "", [
    P("in", "in", "left"), P("out", "out", "right")
  ])
];

export const blockPresetById = (id: string) => BLOCK_PRESETS.find(p => p.id === id);

/** Nouveau port, d'identifiant unique. */
export const newPort = (p: Omit<Port, "id">): Port => ({ id: newId("pt"), ...p });

/** Premier nom d'instance libre du document pour un préfixe : `a1`, `a2`… (comme Venturi). */
export function nextInstanceName(doc: SpecDocument | null, prefix: string, bare = false): string {
  const used = new Set<string>();
  if (doc) for (const o of Object.values(doc.objects)) if (o.type === "block") used.add(blockProps(o).title);
  if (bare && !used.has(prefix)) return prefix; // entrées / sorties : « din », puis « din2 »…
  let n = bare ? 2 : 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/**
 * Bloc d'un modèle, posé en (x, y) (arrondis au pas : les ports tombent sur la grille). Largeur au moins `w`,
 * hauteur minimale imposée par les ports. `doc` sert à numéroter les instances.
 */
export function createBlock(presetId: string, page: string, x: number, y: number, fonts: FontSet,
  opts: { w?: number; variant?: "solid" | "document"; doc?: SpecDocument | null } = {}): SpecObject {
  const pr = blockPresetById(presetId) ?? BLOCK_PRESETS[BLOCK_PRESETS.length - 1]!;
  const props: BlockProps = { ...structuredClone(pr.props), variant: opts.variant ?? "solid", ports: pr.props.ports.map(newPort) };
  if (pr.id === "const") props.title = "0";
  else if (pr.prefix) props.title = nextInstanceName(opts.doc ?? null, pr.prefix, props.form === "input" || props.form === "output");
  const min = blockMinSize({ props: props as unknown as Record<string, unknown> }, fonts);
  const snap = (v: number) => Math.round(v / PITCH) * PITCH;
  const dflt = isCompact(props) || props.form === "mux" ? min.w : Math.max(min.w, 40);
  return {
    id: newId("o"), page, type: "block", x: snap(x), y: snap(y),
    w: Math.max(min.w, opts.w ? Math.ceil(opts.w / PITCH) * PITCH : dflt), h: min.h,
    rot: 0, locked: false, hidden: false, group: null, props: props as unknown as Record<string, unknown>,
    style: pr.color ? { color: pr.color } : {}
  };
}
