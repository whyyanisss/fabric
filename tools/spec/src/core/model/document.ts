import { CURRENT_VERSION, FORMAT, type PageSetup, type SpecDocument } from "./types.ts";
import { createPage, DEFAULT_MARGINS } from "./pages.ts";
import { migrate } from "./migrate.ts";
import { validateDocument } from "./validate.ts";

export const DEFAULT_PAGE_SETUP: PageSetup = { size: "A4", orientation: "portrait", margins: [...DEFAULT_MARGINS] };

/** Nouveau document : une page A4 portrait vide, grille de 5 mm. */
export function createDocument(title = "Sans titre", now = new Date().toISOString()): SpecDocument {
  const setup: PageSetup = { ...DEFAULT_PAGE_SETUP, margins: [...DEFAULT_PAGE_SETUP.margins] };
  return {
    format: FORMAT,
    version: CURRENT_VERSION,
    meta: { title, author: "", created: now, modified: now },
    settings: { units: "mm", grid: { size: 5, subdivisions: 5, snap: true, visible: true }, defaultPage: setup },
    styles: {},
    components: {},
    pages: [createPage(setup, "Page 1")],
    objects: {},
    groups: {},
    assets: {}
  };
}

export type ParseResult =
  /** Fichier vide : l'éditeur crée un document neuf. */
  | { status: "empty" }
  | { status: "ok"; doc: SpecDocument; migratedFrom: number | null }
  | { status: "invalid-json"; error: string }
  | { status: "invalid"; errors: string[] }
  /** Version plus récente que l'extension : lecture seule, jamais d'écriture. */
  | { status: "newer"; version: number };

/** Texte du fichier → document de la version courante, ou raison précise du refus. */
export function parseDocument(text: string): ParseResult {
  if (!text.trim()) return { status: "empty" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { status: "invalid-json", error: (e as Error).message };
  }
  const m = migrate(raw);
  if (m.status === "newer") return m;
  if (m.status === "error") return { status: "invalid", errors: [m.error] };
  const errors = validateDocument(m.doc);
  if (errors.length) return { status: "invalid", errors };
  return { status: "ok", doc: m.doc as unknown as SpecDocument, migratedFrom: m.from === CURRENT_VERSION ? null : m.from };
}

/** Arrondi des longueurs à 0,01 mm : fichiers stables et diffs git lisibles. */
const round = (n: number): number => Math.round(n * 100) / 100 || 0;

/**
 * Document → texte du fichier. Seules les grandeurs géométriques connues sont arrondies (jamais les propriétés
 * libres des objets). Sortie CANONIQUE : même contenu → même texte, quel que soit l'historique des modifications
 * (objets dans l'ordre des pages puis de l'empilement, groupes et ressources triés par identifiant), avec un saut
 * de ligne final. Les fichiers restent stables pour git, et annuler redonne exactement le texte d'origine.
 */
export function serializeDocument(doc: SpecDocument): string {
  const objectIds: string[] = [];
  const seen = new Set<string>();
  for (const p of doc.pages) for (const id of p.order) if (id in doc.objects && !seen.has(id)) { seen.add(id); objectIds.push(id); }
  for (const id of Object.keys(doc.objects).sort()) if (!seen.has(id)) objectIds.push(id);
  const sorted = <T>(m: Record<string, T>): Record<string, T> => Object.fromEntries(Object.keys(m).sort().map(k => [k, m[k]!]));
  const out: SpecDocument = {
    ...doc,
    settings: { ...doc.settings, defaultPage: { ...doc.settings.defaultPage, margins: roundMargins(doc.settings.defaultPage.margins) } },
    pages: doc.pages.map(p => ({ ...p, size: { w: round(p.size.w), h: round(p.size.h) }, margins: roundMargins(p.margins) })),
    objects: Object.fromEntries(objectIds.map(k => {
      const o = doc.objects[k]!;
      return [k, { ...o, x: round(o.x), y: round(o.y), w: round(o.w), h: round(o.h), rot: round(o.rot) }];
    })),
    groups: sorted(doc.groups),
    assets: sorted(doc.assets)
  };
  return JSON.stringify(out, null, 2) + "\n";
}

const roundMargins = (m: [number, number, number, number]): [number, number, number, number] => [round(m[0]), round(m[1]), round(m[2]), round(m[3])];
