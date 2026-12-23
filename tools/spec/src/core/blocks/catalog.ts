import type { SpecDocument, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontSet } from "../text/fonts.ts";
import { analogPins, type AnalogKind } from "./analog.ts";
import { PITCH, REG_H, blockNaturalSize as blockMinSize, blockProps, type BlockForm, type BlockProps, type GateKind, type Category, type Port, type PortDir, type Side } from "./blocks.ts";

/**
 * Catalogue intégré des blocs.
 *
 * - **Blocs de base** (style Venturi) : compacts, un symbole et un nom d'instance numéroté (`a1`, `r2`…), des ports
 *   sans nom. Opérateurs, registre, multiplexeur, entrées / sorties de schéma, constante.
 * - **Blocs fonctionnels** : processeur, mémoire, FIFO, contrôleur… avec leur nature en grand, un nom et des noms de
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
  group: "base" | "function" | "analog";
  /** Préfixe du nom d'instance (« a » → a1, a2…) ; sans préfixe, le titre est fixe. */
  prefix?: string;
  /** Couleur propre (sinon celle de la catégorie). */
  color?: string;
  props: Omit<BlockProps, "ports" | "variant"> & { ports: Omit<Port, "id">[] };
}

const P = (name: string, dir: PortDir, side: Side, width = 1, clock = false, t?: number): Omit<Port, "id"> =>
  ({ name, dir, width, side, ...(clock ? { clock: true } : {}), ...(t === undefined ? {} : { t }) });

/** Registre de 10 × 15 mm : D et Q à 5 mm du haut, sur la grille et en face des ports d'un bloc de 10 mm posé à la même hauteur. */
const REG_PORT = 5 / REG_H;

/** `symbol` : ce qu'est le bloc, en grand (« ALU ») ; `title` : le nom en bas (« 32 bits »), à remplacer par celui de l'instance. */
const fn = (id: string, label: string, keywords: string, category: Category, symbol: string, title: string, ports: Omit<Port, "id">[], form: BlockForm = "rect"): BlockPreset =>
  ({ id, label, keywords, group: "function", props: { title, category, form, compact: true, ...(symbol ? { glyph: symbol } : {}), ports, preset: id } });

const op = (id: string, label: string, keywords: string, category: Category, prefix: string, glyph: string, ports: Omit<Port, "id">[], extra: Partial<BlockPreset> & { form?: BlockForm } = {}): BlockPreset => {
  const { form = "rect", ...rest } = extra;
  return { id, label, keywords, group: "base", prefix, ...rest, props: { title: prefix, category, form, compact: true, ...(glyph ? { glyph } : {}), ports, preset: id } };
};

/** Composant analogique : bornes bidirectionnelles, nom numéroté (R1, C1…) et valeur en sous-titre. */
const cmp = (id: AnalogKind, label: string, keywords: string, prefix: string, value = "", title = ""): BlockPreset => ({
  id, label, keywords: `${keywords} analogique`, group: "analog", ...(prefix ? { prefix } : {}),
  props: { title: title || prefix, ...(value ? { subtitle: value } : {}), category: "analog", form: "rect", symbol: id, preset: id, ports: analogPins(id).map(p => P(p.name, "inout", p.side)) }
});

/**
 * Bloc analogique ou mixte (convertisseur, filtre, PLL, VCO…) : boîte compacte qui porte simplement son nom (« VCO »,
 * « PLL »), couleur de la catégorie ; un symbole peut être ajouté dans le panneau (champ « Symbole »).
 */
const mixed = (id: string, label: string, keywords: string, title: string, ports: Omit<Port, "id">[]): BlockPreset => ({
  id, label, keywords: `${keywords} analogique`, group: "analog",
  props: { title, category: "analog", form: "rect", compact: true, ports, preset: id }
});


/** Porte logique : dessinée avec son symbole normalisé ; le type se change dans le panneau (ET, OU, NON…). */
const withGate = (b: BlockPreset, gate: GateKind): BlockPreset => ({ ...b, props: { ...b.props, gate } });

const ab = (w: number, out = w): Omit<Port, "id">[] => [P("a", "in", "left", w), P("b", "in", "left", w), P("y", "out", "right", out)];

export const BLOCK_PRESETS: BlockPreset[] = [
  // Blocs de base (Venturi)
  op("input", "Entrée", "entrée input port din in e/s", "io", "din", "", [P("y", "out", "right", 8)], { form: "input" }),
  op("output", "Sortie", "sortie output port dout out e/s", "io", "dout", "", [P("a", "in", "left", 8)], { form: "output", color: "#DB2777" }),
  op("const", "Constante", "constante constant valeur literal", "constant", "", "", [P("y", "out", "right", 8)], { form: "const" }),
  op("reg", "Registre", "registre register bascule flip-flop dff pipeline détaillé clk en", "sequential", "r", "", [P("d", "in", "left", 8, false, REG_PORT), P("q", "out", "right", 8, false, REG_PORT)], { form: "reg" }),
  op("add", "Additionneur / soustracteur", "additionneur soustracteur adder subtract somme moins plus + -", "arithmetic", "a", "+", ab(8), { color: "#EA580C" }),
  op("sum", "Additionneur / mélangeur", "additionneur sommateur mélangeur mixer rond jonction somme comparateur écart retour multiplieur rf lo if croix + − signes analogique", "analog", "Σ", "", [P("+", "in", "left"), P("−", "in", "bottom"), P("y", "out", "right")], { form: "sum", group: "analog" }),
  op("mul", "Multiplieur", "multiplieur multiplier produit fois ×", "arithmetic", "ml", "×", ab(8, 16), { color: "#2563EB" }),
  withGate(op("gate", "Porte logique", "porte logique et ou xor non nand nor xnor inverseur tampon and or not & | ^ ~", "logic", "g", "&", ab(8)), "and"),
  op("eq", "Comparateur", "comparateur égal equal inférieur supérieur less lt == < > compare", "compare", "c", "==", ab(8, 1)),
  op("shl", "Décalage", "décalage shift gauche << barrel", "shift", "sh", "<<1", [P("a", "in", "left", 8), P("y", "out", "right", 8)]),
  op("slice", "Extraction de bits", "extraction tranche slice bits [:] sélecteur découpage bus", "bits", "sl", "[:]", [P("a", "in", "left", 8), { ...P("hi", "out", "right", 4), bits: [7, 4] }, { ...P("lo", "out", "right", 4), bits: [3, 0] }]),
  op("concat", "Concaténation", "concaténation concat bits {,}", "bits", "cc", "{,}", [P("a", "in", "left", 4), P("b", "in", "left", 4), P("y", "out", "right", 8)]),
  op("mux2", "Multiplexeur", "mux multiplexeur sélecteur détaillé", "processing", "m", "", [P("d0", "in", "left", 8), P("d1", "in", "left", 8), P("y", "out", "right", 8), P("sel", "in", "bottom")], { form: "mux" }),
  // Analogique : symboles de schéma, puis blocs mixtes
  cmp("resistor", "Résistance", "résistance resistor R ohm", "R", "1 kΩ"),
  cmp("capacitor", "Condensateur", "condensateur capacité capacitor C farad", "C", "100 nF"),
  cmp("inductor", "Inductance", "inductance bobine self inductor L henry", "L", "10 µH"),
  cmp("diode", "Diode", "diode", "D"),
  cmp("zener", "Diode Zener", "diode zener", "DZ", "5,1 V"),
  cmp("led", "LED", "led diode électroluminescente", "LED"),
  cmp("switch", "Interrupteur", "interrupteur switch", "SW"),
  cmp("nmos", "Transistor NMOS", "transistor nmos mosfet mos canal n", "MN"),
  cmp("pmos", "Transistor PMOS", "transistor pmos mosfet mos canal p", "MP"),
  cmp("npn", "Transistor NPN", "transistor npn bipolaire bjt", "Q"),
  cmp("pnp", "Transistor PNP", "transistor pnp bipolaire bjt", "Q"),
  // Gain : triangle plein (symbole normalisé du tampon), nom à l'intérieur, comme les autres blocs.
  withGate(op("gain", "Gain", "gain amplificateur ampli triangle k atténuateur analogique", "analog", "K", "", [P("in", "in", "left"), P("out", "out", "right")], { group: "analog" }), "buf"),
  cmp("opamp", "Amplificateur opérationnel", "aop ampli op opamp amplificateur opérationnel", "U"),
  cmp("comparator", "Comparateur analogique", "comparateur comparator seuil", "U"),
  cmp("vdc", "Source de tension continue", "source tension continue alimentation dc générateur", "V", "5 V"),
  cmp("vac", "Source de tension alternative", "source tension alternative sinus ac générateur", "V", "1 V"),
  cmp("isource", "Source de courant", "source courant current générateur", "I", "1 mA"),
  cmp("ground", "Masse", "masse ground gnd terre 0V", "", "", "GND"),
  cmp("vdd", "Alimentation (VDD / VEE)", "alimentation vdd vcc vee vss négative flèche", "", "", "VDD"),
  cmp("terminal", "Borne", "borne carrée ronde connecteur plot port entrée sortie vin vout signal nœud x y", "", "", "v_in"),
  cmp("vin", "Tension (v_in / v_out, + −)", "tension vin vout entrée sortie flèche vecteur bornes", "", "", "v_in"),
  mixed("adc", "Convertisseur A/N (CAN)", "can adc convertisseur analogique numérique", "CAN", [P("clk", "in", "left", 1, true), P("vin", "in", "left"), P("data", "out", "right", 8)]),
  mixed("dac", "Convertisseur N/A (CNA)", "cna dac convertisseur numérique analogique", "CNA", [P("din", "in", "left", 8), P("vout", "out", "right")]),
  mixed("tf", "Fonction de transfert", "fonction de transfert filtre filter passe-bas passe-haut rc laplace h(p) correcteur intégrateur", "1/(1+tau p)", [P("in", "in", "left"), P("out", "out", "right")]),
  mixed("pll", "PLL", "pll boucle à verrouillage de phase horloge", "PLL", [P("ref", "in", "left", 1, true), P("out", "out", "right")]),
  mixed("vco", "Oscillateur (VCO)", "oscillateur vco horloge", "VCO", [P("vctrl", "in", "left"), P("out", "out", "right")]),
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
  fn("counter", "Compteur", "compteur counter timer", "sequential", "Compteur", "modulo 256", [
    P("clk", "in", "left", 1, true), P("rst_n", "in", "left"), P("en", "in", "left"), P("count", "out", "right", 8), P("ovf", "out", "right")
  ]),
  fn("controller", "Contrôleur", "contrôleur controller fsm machine arbitre", "control", "Contrôleur", "FSM", [
    P("clk", "in", "left", 1, true), P("rst_n", "in", "left"), P("start", "in", "left"),
    P("busy", "out", "right"), P("done", "out", "right")
  ]),
  fn("custom", "Bloc générique", "bloc générique personnalisé custom sous-système subsystem hiérarchie module", "custom", "", "Bloc", [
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
  return {
    id: newId("o"), page, type: "block", x: snap(x), y: snap(y),
    w: Math.max(min.w, opts.w ? Math.ceil(opts.w / PITCH) * PITCH : min.w), h: min.h,
    rot: 0, locked: false, hidden: false, group: null, props: props as unknown as Record<string, unknown>,
    style: pr.color ? { color: pr.color } : {}
  };
}
