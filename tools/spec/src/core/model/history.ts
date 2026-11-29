import type { Asset, Group, Id, Page, SpecDocument, SpecObject } from "./types.ts";

/**
 * Historique par DIFFÉRENCES (patches) : chaque étape mémorise uniquement ce qui a changé — les objets, groupes et
 * ressources modifiés (avant / après), la liste des pages si elle a changé, et les sections racine modifiées.
 * Coût mémoire proportionnel au changement, pas à la taille du document (contrairement aux instantanés de J2).
 *
 * Le suivi est découplé des fonctions qui modifient le document : elles mutent librement, puis `Tracker.diff`
 * compare l'état courant à la base mémorisée. Une étape est immuable (valeurs clonées) : la rejouer n'altère pas
 * l'historique.
 */

type Pair<T> = [before: T | null, after: T | null];

const ROOT_KEYS = ["meta", "settings", "styles", "components"] as const;
type RootKey = (typeof ROOT_KEYS)[number];

export interface Patch {
  objects: Record<Id, Pair<SpecObject>>;
  groups: Record<Id, Pair<Group>>;
  assets: Record<Id, Pair<Asset>>;
  pages?: [Page[], Page[]];
  root: Partial<Record<RootKey, [unknown, unknown]>>;
}

const clone = <T>(v: T): T => (v === null || v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

type MapKey = "objects" | "groups" | "assets";
const MAPS: MapKey[] = ["objects", "groups", "assets"];

export class Tracker {
  /** JSON de référence de chaque entrée, par table. */
  private base: Record<MapKey, Map<Id, string>> = { objects: new Map(), groups: new Map(), assets: new Map() };
  private pagesJson = "";
  private rootJson: Partial<Record<RootKey, string>> = {};

  constructor(doc: SpecDocument) {
    this.reset(doc);
  }

  /** Prend l'état courant comme nouvelle base (ouverture, modification externe). */
  reset(doc: SpecDocument): void {
    for (const k of MAPS) {
      const m = new Map<Id, string>();
      for (const [id, v] of Object.entries(doc[k])) m.set(id, JSON.stringify(v));
      this.base[k] = m;
    }
    this.pagesJson = JSON.stringify(doc.pages);
    for (const k of ROOT_KEYS) this.rootJson[k] = JSON.stringify(doc[k]);
  }

  /**
   * Différences entre la base et l'état courant ; la base devient l'état courant. `null` si rien n'a changé.
   * `meta.modified` seul ne constitue pas une modification.
   */
  diff(doc: SpecDocument): Patch | null {
    const patch: Patch = { objects: {}, groups: {}, assets: {}, root: {} };
    let changed = false;
    for (const k of MAPS) {
      const base = this.base[k], cur = doc[k] as Record<Id, unknown>, out = patch[k] as Record<Id, Pair<unknown>>;
      for (const [id, v] of Object.entries(cur)) {
        const j = JSON.stringify(v), b = base.get(id);
        if (b === j) continue;
        out[id] = [b === undefined ? null : JSON.parse(b), JSON.parse(j)];
        base.set(id, j);
        changed = true;
      }
      for (const [id, b] of base) {
        if (id in cur) continue;
        out[id] = [JSON.parse(b), null];
        base.delete(id);
        changed = true;
      }
    }
    const pj = JSON.stringify(doc.pages);
    if (pj !== this.pagesJson) {
      patch.pages = [JSON.parse(this.pagesJson), JSON.parse(pj)];
      this.pagesJson = pj;
      changed = true;
    }
    let rootChanged = false;
    for (const k of ROOT_KEYS) {
      const j = JSON.stringify(doc[k]);
      if (j === this.rootJson[k]) continue;
      patch.root[k] = [JSON.parse(this.rootJson[k] ?? "null"), JSON.parse(j)];
      this.rootJson[k] = j;
      if (k !== "meta" || !onlyModified(patch.root.meta![0], patch.root.meta![1])) rootChanged = true;
    }
    return changed || rootChanged ? patch : null;
  }

  /** Applique une étape dans un sens ; la base suit. Les valeurs sont clonées (l'étape reste intacte). */
  apply(doc: SpecDocument, patch: Patch, dir: "undo" | "redo"): void {
    const pick = <T>(p: Pair<T> | [T, T]): T | null => clone(dir === "undo" ? p[0] : p[1]) as T | null;
    for (const k of MAPS) {
      const table = doc[k] as Record<Id, unknown>;
      for (const [id, pair] of Object.entries(patch[k] as Record<Id, Pair<unknown>>)) {
        const v = pick(pair);
        if (v === null) { delete table[id]; this.base[k].delete(id); }
        else { table[id] = v; this.base[k].set(id, JSON.stringify(v)); }
      }
    }
    if (patch.pages) {
      doc.pages = pick(patch.pages)!;
      this.pagesJson = JSON.stringify(doc.pages);
    }
    for (const k of ROOT_KEYS) {
      const pair = patch.root[k];
      if (!pair) continue;
      (doc as unknown as Record<string, unknown>)[k] = pick(pair as [unknown, unknown]);
      this.rootJson[k] = JSON.stringify(doc[k]);
    }
  }
}

/** Les deux méta-données ne diffèrent que par la date de modification. */
function onlyModified(a: unknown, b: unknown): boolean {
  const strip = (m: unknown) => JSON.stringify({ ...(m as object), modified: "" });
  return strip(a) === strip(b);
}

/** Taille approximative d'une étape en octets (bornage de la mémoire de l'historique). */
export function patchSize(p: Patch): number {
  return JSON.stringify(p).length;
}
