/**
 * Recherche : index inversé et classement BM25 par champs. Accents ignorés, pluriels réduits, synonymes fr / en,
 * préfixes, une faute de frappe ; "expression exacte", -exclu, alternatives (vhdl OR verilog, vhdl|verilog) et champs
 * (entreprise:, lieu:, contrat:, ue:, competence:, domaine:, statut:, source:). Exclusions et expressions portent
 * sur des mots entiers : « -arm » n'écarte pas « pharmacie ».
 */

import { perObject } from "./memo.ts";
import { contractOf, domainsOf, fold, regionOf, STATUS_LABEL, type Offer } from "./offers.ts";
import { skillsOf } from "./sesi.ts";

/** Mots vides fr / en, élisions comprises (« c'est » → « c », « est »). */
const STOP = new Set(("a au aux avec c ce ces cette d dans de des du elle en est et h f il ils j l la le les leur m n ne nos notre nous "
  + "on ou par pas pour qu que qui s sa se ses son sur t un une vos votre vous y "
  + "an and are as at be by for from in is it of on or our that the this to we will with you your").split(" "));

/** Mots techniques ou noms propres dont le « s » / « x » final n'est pas un pluriel. */
const KEEP = new Set(["rtos", "cmos", "bios", "nios", "ios", "macos", "linux", "paris", "elsys", "thales", "nexys", "zephyrus", "atos", "valeos", "sales", "gps", "aws"]);

/**
 * Racine grossière : pluriel et « e » final (« embarquée » et « embarqués » → « embarqu »). Un « x » n'est un pluriel
 * qu'après au / eu / ou (« réseaux ») ; « linux » reste entier.
 */
function stem(w: string): string {
  if (KEEP.has(w)) return w;
  if (w.length > 3 && (w.endsWith("s") || /[aeo]ux$/.test(w))) w = w.slice(0, -1);
  while (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

const words = (text: string): string[] => fold(text).replace(/’/g, "'").split(/[^a-z0-9+#]+/).filter(Boolean);
export const tokenize = (text: string): string[] => words(text).filter(w => !STOP.has(w)).map(stem);

const SYNONYMS: string[][] = [
  ["stage", "stagiaire", "intern", "internship", "pfe"],
  ["embarqué", "embedded"],
  ["ingénieur", "engineer"],
  ["vérification", "verification", "validation"],
  ["vhdl", "verilog", "systemverilog", "rtl"],
  ["microélectronique", "asic", "vlsi"],
  ["logiciel", "software"],
  ["matériel", "hardware"],
  ["noyau", "kernel"],
  ["pilote", "driver"],
  ["firmware", "microcontrôleur"],
  ["analogique", "analog"],
  ["signal", "dsp"]
];
const synonyms = new Map<string, string[]>();
for (const group of SYNONYMS) {
  const stems = group.map(w => tokenize(w)[0]!);
  for (const s of stems) synonyms.set(s, stems);
}

/** Vrai si une insertion, suppression, substitution ou inversion de deux lettres suffit. */
export function oneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1)
    || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

const FIELD_NAMES = ["entreprise", "lieu", "contrat", "ue", "competence", "domaine", "statut", "source"] as const;
export type Field = (typeof FIELD_NAMES)[number];
export const SEARCH_FIELDS: readonly Field[] = FIELD_NAMES;

export interface Query {
  /** Chaque groupe doit répondre ; ses mots sont des alternatives (« vhdl OR verilog »). */
  groups: string[][];
  phrases: string[];
  excluded: string[];
  /** Valeurs alternatives d'un champ : `ue:fpga|vlsi`. */
  fields: { name: Field; values: string[]; negated: boolean }[];
}

export function parseQuery(query: string): Query {
  const q: Query = { groups: [], phrases: [], excluded: [], fields: [] };
  // « a OR b », « a OU b » et parenthèses deviennent « a|b ».
  const flat = query.replace(/[()]/g, " ").replace(/\s+(?:OR|OU)\s+/g, "|").replace(/\s*\|\s*/g, "|");
  for (const [, minus, field, quoted, bare] of flat.matchAll(/(-?)(?:([\p{L}]+):)?(?:"([^"]*)"?|([^\s"]+))/gu)) {
    const raw = quoted ?? bare ?? "";
    const name = FIELD_NAMES.find(f => f === fold(field ?? ""));
    if (name) {
      const values = raw.split("|").map(v => fold(v).trim()).filter(Boolean);
      if (values.length) q.fields.push({ name, values, negated: !!minus });
    } else if (minus) {
      if (fold(raw).trim()) q.excluded.push(fold(raw).trim());
    } else if (quoted !== undefined) {
      if (fold(raw).trim()) q.phrases.push(fold(raw).trim());
    } else {
      const alternatives = raw.split("|").map(v => tokenize(v));
      // Un seul terme : chacun de ses mots est un critère ; plusieurs : un groupe d'alternatives (mots du premier terme…).
      if (alternatives.length === 1) q.groups.push(...alternatives[0]!.map(w => [w]));
      else {
        const group = alternatives.flat();
        if (group.length) q.groups.push(group);
      }
    }
  }
  return q;
}

const textOf = (o: Offer): string => fold(`${o.title}\n${o.company}\n${o.location}\n${o.description}\n${o.notes}`).replace(/’/g, "'");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Expression en mots entiers, espaces souples. */
const phraseRe = (p: string) => new RegExp(`(?:^|[^a-z0-9])${p.split(/\s+/).map(escape).join("[^a-z0-9]+")}(?:$|[^a-z0-9])`);

function fieldMatches(o: Offer, name: Field, value: string): boolean {
  if (name === "entreprise") return fold(o.company).includes(value);
  if (name === "lieu") return fold(o.location).includes(value) || fold(regionOf(o.location)).includes(value);
  if (name === "contrat") return fold(contractOf(o)).includes(value);
  if (name === "domaine") return domainsOf(o).some(d => fold(d).includes(value));
  if (name === "statut") return fold(STATUS_LABEL[o.status]).includes(value) || o.status === value;
  if (name === "source") return fold(o.source).includes(value);
  const skills = skillsOf(o);
  return name === "ue" ? skills.some(s => s.ues.some(u => fold(u) === value)) : skills.some(s => fold(s.label).includes(value));
}

export interface Hit { offer: Offer; score: number }

/** Une offre lue pour l'index : ses racines (tous champs) avec leur poids, et son texte plié. */
interface Doc { terms: Map<string, number>; length: number; text: string }

const docOf = perObject<Offer, Doc>(["title", "company", "location", "description", "notes"], o => {
  const terms = new Map<string, number>();
  let length = 0;
  const fields: [string, number][] = [
    [o.title, 3], [o.company, 2], [skillsOf(o).map(s => s.label).join(" "), 1.5], [o.location, 1], [`${o.description} ${o.notes}`, 1]
  ];
  for (const [text, weight] of fields) {
    for (const term of tokenize(text)) {
      terms.set(term, (terms.get(term) ?? 0) + weight);
      length += weight;
    }
  }
  return { terms, length, text: textOf(o) };
});

export class Index {
  private readonly postings = new Map<string, Map<number, number>>();
  private average = 1;
  private offers: Offer[] = [];
  private docs: Doc[] = [];

  constructor(offers: Offer[]) { this.update(offers); }

  /**
   * Met l'index à jour : seules les offres dont le texte a changé, ou nouvelles en fin de liste, sont réindexées. Un
   * changement de statut ne coûte rien. Une offre retirée ou déplacée refait tout (les numéros changent).
   */
  update(offers: Offer[]): void {
    if (this.offers.some((o, i) => offers[i] !== o)) { this.postings.clear(); this.docs = []; }
    this.offers = [...offers];
    let changed = false;
    offers.forEach((o, i) => {
      const doc = docOf(o), old = this.docs[i];
      if (doc === old) return;
      changed = true;
      if (old) for (const term of old.terms.keys()) {
        const p = this.postings.get(term)!;
        p.delete(i);
        if (!p.size) this.postings.delete(term);
      }
      for (const [term, weight] of doc.terms) {
        const p = this.postings.get(term);
        if (p) p.set(i, weight); else this.postings.set(term, new Map([[i, weight]]));
      }
      this.docs[i] = doc;
    });
    if (changed) this.average = this.docs.reduce((n, d) => n + d.length, 0) / (this.docs.length || 1) || 1;
  }

  /** Termes de l'index qui répondent à un mot de la requête, avec leur poids. */
  private expand(word: string): Map<string, number> {
    const out = new Map<string, number>();
    const add = (t: string, w: number) => { if (this.postings.has(t)) out.set(t, Math.max(w, out.get(t) ?? 0)); };
    add(word, 1);
    for (const s of synonyms.get(word) ?? []) add(s, 0.8);
    if (word.length >= 3) for (const t of this.postings.keys()) if (t.startsWith(word)) add(t, 0.7);
    // Faute de frappe : seulement si rien d'autre ne répond.
    if (!out.size && word.length >= 4) for (const t of this.postings.keys()) if (oneEdit(word, t)) add(t, 0.5);
    return out;
  }

  private excludes(doc: number, x: string): boolean {
    const parts = tokenize(x);
    // Un mot : comparé aux racines de l'offre ; plusieurs : expression en mots entiers.
    return parts.length === 1 && !/\s/.test(x) ? this.docs[doc]!.terms.has(parts[0]!) : phraseRe(x).test(this.docs[doc]!.text);
  }

  /** Tous les critères doivent répondre. Requête vide : toutes les offres, score 0. */
  search(query: string): Hit[] {
    const q = parseQuery(query);
    let scores = new Map<number, number>(this.offers.map((_, i) => [i, 0]));
    for (const group of q.groups) {
      const best = new Map<number, number>();
      for (const word of group) {
        for (const [term, weight] of this.expand(word)) {
          const p = this.postings.get(term)!;
          const idf = Math.log(1 + (this.offers.length - p.size + 0.5) / (p.size + 0.5));
          for (const [doc, tf] of p) {
            const norm = 1.2 * (0.25 + 0.75 * this.docs[doc]!.length / this.average);
            const s = weight * idf * (tf * 2.2) / (tf + norm);
            if (s > (best.get(doc) ?? 0)) best.set(doc, s);
          }
        }
      }
      scores = new Map([...scores].filter(([d]) => best.has(d)).map(([d, s]) => [d, s + best.get(d)!]));
    }
    const phrases = q.phrases.map(phraseRe);
    return [...scores]
      .filter(([d]) => phrases.every(re => re.test(this.docs[d]!.text))
        && q.excluded.every(x => !this.excludes(d, x))
        && q.fields.every(f => f.values.some(v => fieldMatches(this.offers[d]!, f.name, v)) !== f.negated))
      .map(([doc, score]) => ({ offer: this.offers[doc]!, score }));
  }
}

export type Sort = "adequation" | "pertinence" | "date";

export function sortHits(hits: Hit[], by: Sort, fit: (o: Offer) => number): Hit[] {
  const date = (a: Hit, b: Hit) => b.offer.date.localeCompare(a.offer.date);
  const score = (a: Hit, b: Hit) => b.score - a.score;
  const match = (a: Hit, b: Hit) => fit(b.offer) - fit(a.offer);
  return [...hits].sort(by === "date" ? date
    : by === "pertinence" ? (a, b) => score(a, b) || match(a, b) || date(a, b)
    : (a, b) => match(a, b) || score(a, b) || date(a, b));
}

/**
 * Intervalles à surligner dans `text` pour les mots (et leurs synonymes), expressions et motifs donnés. Le texte est
 * plié unité UTF-16 par unité : un emoji (deux unités) ou un accent décomposé garde ses positions.
 */
export function highlights(text: string, query: string, patterns: RegExp[]): [number, number][] {
  const flat = Array.from({ length: text.length }, (_, i) => {
    const c = text[i]!;
    if (c === "’") return "'";
    const f = fold(c);
    return f.length === 1 ? f : c.length === 1 && f === "" ? " " : c;
  }).join("");
  const q = parseQuery(query);
  const terms = new Set(q.groups.flat().flatMap(w => [w, ...synonyms.get(w) ?? []]));
  const literals = [...terms].map(w => new RegExp(`\\b${escape(w)}[a-z0-9]*`))
    .concat(q.phrases.map(p => new RegExp(`\\b${p.split(/\s+/).map(escape).join("[^a-z0-9]+")}`)));
  const spans: [number, number][] = [];
  for (const re of [...literals, ...patterns]) {
    for (const m of flat.matchAll(new RegExp(re.source, "g"))) if (m[0]) spans.push([m.index, m.index + m[0].length]);
  }
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const [from, to] of spans) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}
