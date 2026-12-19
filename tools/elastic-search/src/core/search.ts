/**
 * Recherche : index inversé et classement BM25 par champs. Accents ignorés, pluriels réduits, synonymes fr / en,
 * préfixes, une faute de frappe ; "expression exacte", -exclu et champs (entreprise:, lieu:, contrat:, ue:, competence:).
 */

import { contractOf, fold, type Offer } from "./offers.ts";
import { skillsOf } from "./sesi.ts";

const STOP = new Set("a au aux avec d de des du en et h f l la le les ou pour sur un une the of and in".split(" "));

/** Racine grossière : pluriel et « e » final (« embarquée » et « embarqués » → « embarqu »). */
function stem(w: string): string {
  if (w.length > 3 && /[sx]$/.test(w)) w = w.slice(0, -1);
  while (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

export const tokenize = (text: string): string[] =>
  fold(text).split(/[^a-z0-9+#]+/).filter(w => w && !STOP.has(w)).map(stem);

const SYNONYMS: string[][] = [
  ["stage", "stagiaire", "intern", "internship"],
  ["embarqué", "embedded"],
  ["ingénieur", "engineer"],
  ["vérification", "verification", "validation"],
  ["vhdl", "verilog", "systemverilog", "rtl"],
  ["microélectronique", "asic", "vlsi"],
  ["logiciel", "software"],
  ["matériel", "hardware"],
  ["noyau", "kernel"],
  ["firmware", "microcontrôleur"]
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

export interface Query {
  words: string[];
  phrases: string[];
  excluded: string[];
  fields: { name: Field; value: string; negated: boolean }[];
}
const FIELD_NAMES = ["entreprise", "lieu", "contrat", "ue", "competence"] as const;
type Field = (typeof FIELD_NAMES)[number];

export function parseQuery(query: string): Query {
  const q: Query = { words: [], phrases: [], excluded: [], fields: [] };
  for (const [, minus, field, quoted, bare] of query.matchAll(/(-?)(?:([\p{L}]+):)?(?:"([^"]*)"?|([^\s"]+))/gu)) {
    const value = fold(quoted ?? bare ?? "").trim();
    if (!value) continue;
    const name = FIELD_NAMES.find(f => f === fold(field ?? ""));
    if (name) q.fields.push({ name, value, negated: !!minus });
    else if (minus) q.excluded.push(value);
    else if (quoted !== undefined) q.phrases.push(value);
    else q.words.push(...tokenize(value));
  }
  return q;
}

const textOf = (o: Offer): string => fold(`${o.title}\n${o.company}\n${o.location}\n${o.description}\n${o.notes}`);

function fieldMatches(o: Offer, name: Field, value: string): boolean {
  if (name === "entreprise") return fold(o.company).includes(value);
  if (name === "lieu") return fold(o.location).includes(value);
  if (name === "contrat") return fold(contractOf(o)).includes(value);
  const skills = skillsOf(o);
  return name === "ue" ? skills.some(s => s.ues.some(u => fold(u) === value)) : skills.some(s => fold(s.label).includes(value));
}

export interface Hit { offer: Offer; score: number }

export class Index {
  private readonly postings = new Map<string, Map<number, number>>();
  private readonly lengths: number[] = [];
  private readonly average: number;
  private readonly offers: Offer[];
  private readonly texts: string[];

  constructor(offers: Offer[]) {
    this.offers = offers;
    this.texts = offers.map(textOf);
    offers.forEach((o, doc) => {
      let length = 0;
      const fields: [string, number][] = [
        [o.title, 3], [o.company, 2], [skillsOf(o).map(s => s.label).join(" "), 1.5], [o.location, 1], [`${o.description} ${o.notes}`, 1]
      ];
      for (const [text, weight] of fields) {
        for (const term of tokenize(text)) {
          let p = this.postings.get(term);
          if (!p) this.postings.set(term, p = new Map());
          p.set(doc, (p.get(doc) ?? 0) + weight);
          length += weight;
        }
      }
      this.lengths.push(length);
    });
    this.average = this.lengths.reduce((a, b) => a + b, 0) / (offers.length || 1) || 1;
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

  /** Tous les critères doivent répondre. Requête vide : toutes les offres, score 0. */
  search(query: string): Hit[] {
    const q = parseQuery(query);
    let scores = new Map<number, number>(this.offers.map((_, i) => [i, 0]));
    for (const word of q.words) {
      const best = new Map<number, number>();
      for (const [term, weight] of this.expand(word)) {
        const p = this.postings.get(term)!;
        const idf = Math.log(1 + (this.offers.length - p.size + 0.5) / (p.size + 0.5));
        for (const [doc, tf] of p) {
          const norm = 1.2 * (0.25 + 0.75 * this.lengths[doc]! / this.average);
          const s = weight * idf * (tf * 2.2) / (tf + norm);
          if (s > (best.get(doc) ?? 0)) best.set(doc, s);
        }
      }
      scores = new Map([...scores].filter(([d]) => best.has(d)).map(([d, s]) => [d, s + best.get(d)!]));
    }
    return [...scores]
      .filter(([d]) => q.phrases.every(p => this.texts[d]!.includes(p))
        && q.excluded.every(x => !this.texts[d]!.includes(x))
        && q.fields.every(f => fieldMatches(this.offers[d]!, f.name, f.value) !== f.negated))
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

/** Intervalles à surligner dans `text` pour les mots, expressions et motifs donnés. */
export function highlights(text: string, query: string, patterns: RegExp[]): [number, number][] {
  // Pliage caractère par caractère : les positions restent celles du texte d'origine.
  const flat = Array.from({ length: text.length }, (_, i) => text[i] === "’" ? "'" : (fold(text[i]!)[0] ?? text[i]!)).join("");
  const q = parseQuery(query);
  const literals = [...q.words, ...q.phrases].map(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[a-z0-9]*`));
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
