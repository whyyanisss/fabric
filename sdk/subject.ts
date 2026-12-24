import type { Found } from "./find.ts";
import { fold, splitTag } from "./text.ts";
import type { Block } from "./week-plan.ts";

/** Une matière à travers Fabric : ses documents, son dossier, ce qui s'y passe maintenant. Ni disque ni page ici. */

const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Le nom d'un document sans ses suffixes. */
const stem = (rel: string) => rel.slice(rel.lastIndexOf("/") + 1).replace(/\.[^/]*$/, "");

/** Fichiers d'une matière : dans un dossier à son nom, ou qui la nomment. Derrière un pointer : ceux du dossier qui le porte. */
export const filesOf = (all: Found[], subject: string): Found[] => {
  const s = fold(subject);
  return s ? all.filter(f => !f.dir && (f.rel.split("/").slice(0, -1).some(d => fold(d) === s) || (!f.outside && words(stem(f.rel)).includes(s)))) : [];
};

/** Dossier de la matière, relatif à `data/` : celui à son nom (SPEC d'abord), sinon celui où sont ses documents. */
export function homeOf(all: Found[], subject: string): string | null {
  const s = fold(subject), named = all.filter(f => f.dir && !f.outside && !f.pointer && fold(f.rel.slice(f.rel.lastIndexOf("/") + 1)) === s);
  const own = named.find(f => f.rel.startsWith("spec/")) ?? named[0];
  if (own) return own.rel;
  const doc = filesOf(all, subject).find(f => !f.outside);
  return doc ? doc.rel.slice(0, doc.rel.lastIndexOf("/")) : null;
}

/** Matière d'un bloc : son tag ; « ER MOBJ » parle de MOBJ. */
export function subjectOf(text: string, known: Iterable<string> = []): { subject: string; kind: string } {
  const { tag, rest } = splitTag(text), all = new Set([...known].map(fold)), first = rest.split(/\s+/)[0] ?? "";
  if (tag && first && all.has(fold(first)) && !all.has(fold(tag))) return { subject: first, kind: tag };
  return { subject: tag, kind: rest };
}

export interface Moment { at: Block | null; next: Block | null }
/** Le bloc en cours et le suivant du jour. Une séance de l'emploi du temps (`fixed`) passe avant ce qu'on avait prévu. */
export function momentOf(blocks: (Block & { off?: boolean })[], fixed: (b: Block) => boolean, day: number, min: number): Moment {
  const today = blocks.filter(b => b.day === day && !b.off).sort((a, b) => a.start - b.start || Number(fixed(b)) - Number(fixed(a)));
  const now = today.filter(b => b.start <= min && min < b.end);
  const at = now.find(fixed) ?? now.at(-1) ?? null;
  return { at, next: today.find(b => b.start > min) ?? null };
}
