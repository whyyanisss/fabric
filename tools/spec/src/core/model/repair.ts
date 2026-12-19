import { BLOCK_PRESETS } from "../blocks/catalog.ts";
import { migrate } from "./migrate.ts";
import { validateDocument } from "./validate.ts";
import type { SpecDocument } from "./types.ts";

/**
 * Réparation d'un document refusé : typiquement après le retrait d'une catégorie, d'une forme ou d'un symbole.
 * D'abord on remet les valeurs inconnues à une valeur connue (l'objet est conservé) ; ce qui reste illisible est
 * retiré, avec ce qui en dépendait. Rien n'est écrit ici : l'appelant montre la liste avant d'appliquer.
 */
export interface Repair {
  doc: SpecDocument;
  /** Ce qui a été changé, une ligne par changement, en clair. */
  notes: string[];
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

/** Propriétés de bloc facultatives : retirées si leur valeur n'est pas comprise. */
const OPTIONAL = new Set(["subtitle", "compact", "glyph", "preset", "hidePortNames", "gate", "symbol", "pinned", "turn", "source", "component"]);

/** Symboles retirés du catalogue et ce qui les remplace. */
const RETIRED_SYMBOLS: Record<string, Obj> = { gain: { gate: "buf", compact: true } };

/** null : rien à proposer (pas un JSON, autre format, version future, ou défaut hors des objets). */
export function repairDocument(text: string): Repair | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  const m = migrate(raw);
  if (m.status !== "ok") return null;
  const doc = m.doc as Obj;
  const notes: string[] = [];

  // Chaque passe peut découvrir de nouvelles erreurs (un fil dont le bloc vient d'être retiré).
  for (let pass = 0; pass < 6; pass++) {
    const errors = validateDocument(doc);
    if (!errors.length) return notes.length ? { doc: doc as unknown as SpecDocument, notes } : null;
    const objects = isObj(doc.objects) ? doc.objects : null;
    if (!objects) return null;
    const lost = new Set<string>();
    let changed = false;

    for (const error of errors) {
      const id = /^\$\.objects\.([^.[ ]+)/.exec(error)?.[1];
      const o = id ? objects[id] : undefined;
      if (!id || !isObj(o)) continue;
      const prop = /^\$\.objects\.[^.[ ]+\.props\.(\w+) :/.exec(error)?.[1];
      const props = o.props;
      if (o.type === "block" && isObj(props) && prop) {
        const next = prop === "symbol" ? RETIRED_SYMBOLS[String(props.symbol)] : undefined;
        if (next) {
          notes.push(`Bloc « ${String(props.title ?? id)} » : ancien symbole « ${String(props.symbol)} » converti`);
          delete props.symbol;
          Object.assign(props, next);
          changed = true;
          continue;
        }
        const preset = BLOCK_PRESETS.find(p => p.id === props.preset)?.props;
        const value = prop === "category" ? preset?.category ?? "custom"
          : prop === "form" ? preset?.form ?? "rect"
          : prop === "variant" ? "solid"
          : prop === "title" ? ""
          : undefined;
        if (value !== undefined) {
          notes.push(`Bloc « ${String(props.title ?? id)} » : ${prop} « ${String(props[prop])} » remplacé par « ${value} »`);
          props[prop] = value;
          changed = true;
          continue;
        }
        if (OPTIONAL.has(prop) && prop in props) {
          notes.push(`Bloc « ${String(props.title ?? id)} » : ${prop} « ${String(props[prop])} » retiré`);
          delete props[prop];
          changed = true;
          continue;
        }
      }
      lost.add(id);
    }

    // Dernier recours, seulement quand plus aucune valeur n'a pu être corrigée.
    if (!changed) {
      for (const id of lost) {
        const o = objects[id] as Obj;
        notes.push(`Objet retiré (illisible) : ${String(o.type)} ${id}`);
        delete objects[id];
        changed = true;
      }
      changed = tidy(doc) || changed;
    }
    if (!changed) return null;
  }
  return null;
}

/** Ôte les références aux objets disparus : ordres d'empilement et groupes. */
function tidy(doc: Obj): boolean {
  const objects = doc.objects as Obj;
  let changed = false;
  if (Array.isArray(doc.pages)) for (const p of doc.pages) {
    if (!isObj(p) || !Array.isArray(p.order)) continue;
    const order = p.order.filter(id => typeof id === "string" && id in objects);
    if (order.length !== p.order.length) { p.order = order; changed = true; }
  }
  if (isObj(doc.groups)) for (const [key, g] of Object.entries(doc.groups)) {
    if (!isObj(g) || !Array.isArray(g.members)) continue;
    const members = g.members.filter(id => typeof id === "string" && id in objects);
    if (members.length === g.members.length) continue;
    changed = true;
    if (members.length >= 2) { g.members = members; continue; }
    for (const id of members) (objects[id as string] as Obj).group = null;
    delete doc.groups[key];
  }
  return changed;
}
