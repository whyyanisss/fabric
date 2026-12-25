/**
 * Aller-retour entre le mur d'un cours et ses notes : chacun retient où l'autre était. Le mur de chaque document vaut
 * pour toutes les fenêtres (on le retrouve le lendemain) ; ce qui se passe pendant le trajet, pour celle-ci seulement.
 */
import { filesOf } from "./subject.ts";
import type { Found } from "./find.ts";

const WALLS = "fabric.murs", TO_NOTES = "fabric.vers-notes", TO_WALL = "fabric.vers-mur";
const key = (file: string) => file.replaceAll("\\", "/").toLowerCase();
const walls = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(WALLS) ?? "{}") as Record<string, string>; } catch { return {}; } };

/** Le mur part vers ces notes : `wall` est l'adresse où y revenir (document, page, recherche). */
export function toNotes(doc: string, wall: string): void {
  const { [key(doc)]: _old, ...rest } = walls();
  localStorage.setItem(WALLS, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-60), [key(doc), wall]])));
  sessionStorage.setItem(TO_NOTES, key(doc));
}
/** On arrive du mur : reprendre la saisie où elle en était. Vrai une seule fois. */
export function fromWall(doc: string): boolean {
  const yes = sessionStorage.getItem(TO_NOTES) === key(doc);
  sessionStorage.removeItem(TO_NOTES);
  return yes;
}

/** Les notes partent vers le mur. */
export const toWall = (doc: string): void => sessionStorage.setItem(TO_WALL, doc);
/** Les notes d'où l'on arrive : ce sont celles où envoyer les pages. */
export function fromNotes(): string | null {
  const doc = sessionStorage.getItem(TO_WALL);
  sessionStorage.removeItem(TO_WALL);
  return doc;
}

/** Le mur quitté en dernier pour ces notes. */
export const wallOf = (doc: string): string | null => walls()[key(doc)] ?? null;

/** Jamais allé au mur depuis ces notes : un PDF de la même matière, le dernier ouvert, sinon le premier cours. */
export function firstPdf(all: Found[], doc: string, recent: string[]): string | null {
  const by = new Map<string, boolean>(), folder = (rel: string) => rel.slice(rel.lastIndexOf("/") + 1);
  const pdfs = all.filter(f => {
    if (f.dir || !f.behind || !/\.pdf$/i.test(f.path)) return false;
    if (!by.has(f.behind)) {
      const target = all.find(p => p.pointer && p.rel === f.behind)?.path.replaceAll("\\", "/") ?? f.behind;
      by.set(f.behind, filesOf(all, folder(target)).some(n => !n.outside && key(n.path) === key(doc)));
    }
    return by.get(f.behind)!;
  });
  const last = recent.find(r => pdfs.some(p => key(p.path) === key(r)));
  if (last) return last;
  const order = new Intl.Collator("fr", { numeric: true, sensitivity: "base" }), course = (f: Found) => (/cours|\bcm|lecture/i.test(f.rel.slice(f.behind!.length)) ? 0 : 1);
  return pdfs.sort((a, b) => course(a) - course(b) || order.compare(a.rel, b.rel))[0]?.path ?? null;
}

/* ---------- Ouvert ailleurs ---------- */

const name = (doc: string) => `fabric.notes:${key(doc)}`;
/** Ce document est ouvert dans cette fenêtre, tant qu'elle est là. */
export function present(doc: string): void { void navigator.locks?.request(name(doc), { mode: "shared" }, () => new Promise(() => {})); }
/** Ouvert à côté, dans une autre fenêtre : les pages y arrivent toutes seules. */
export const elsewhere = async (doc: string): Promise<boolean> => !!(await navigator.locks?.query())?.held?.some(l => l.name === name(doc));
