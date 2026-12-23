import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import { boundsOf, copyObjects, expandGroups } from "../model/objectOps.ts";
import type { FontSet } from "../text/fonts.ts";
import {
  BLOCK_FORMS, CATEGORY_KEYS, SIDES, blockMinSize, blockNaturalSize, type BlockForm, type BlockProps, type Category, type Port, type PortDir, type Side, type Variant
} from "../blocks/blocks.ts";
import { PITCH } from "../blocks/blocks.ts";
import { upgradeBlockPorts } from "../model/legacyPorts.ts";
import { nextInstanceName } from "../blocks/catalog.ts";

/** Bloc compact dont le titre est un simple préfixe (« r », « a ») : nom d'instance numéroté (r1, r2…), comme Venturi. */
const numbered = (def: ComponentDef) => def.template === "block" && !!def.block!.compact && !def.block!.title.includes("{{");

/**
 * Bibliothèque de composants (jalon J9).
 *
 * Un COMPOSANT est une définition réutilisable, versionnée, avec des PARAMÈTRES (`{{width}}`, `{{depth}}`…) :
 * - gabarit `block` : un bloc fonctionnel (titre, sous-titre, ports dont la largeur peut dépendre d'un paramètre) ;
 * - gabarit `composite` : une liste d'objets (formes, textes, blocs, fils…) — c'est ce que devient une sélection par
 *   « Créer un composant » ; ses textes deviennent des paramètres.
 *
 * Trois bibliothèques, même format `*.speclib.json` : intégrée (extension), personnelle (toutes machines),
 * espace de travail (`.spec/library/`, partagée par git). Le DOCUMENT garde une copie des définitions qu'il utilise
 * (`components["id@version"]`) : il s'ouvre ailleurs sans la bibliothèque, et une version plus récente est signalée.
 *
 * Une instance enregistre le résultat résolu (props du bloc, ou objets du composite) : son rendu ne dépend que
 * d'elle-même (écran, vignettes, PDF), comme les fils de J6.
 */

export type ParamType = "number" | "text";
export interface Param { key: string; label: string; type: ParamType; default: number | string }

export interface DefPort {
  name: string;
  dir: PortDir;
  side: Side;
  /** Nombre, ou expression liée aux paramètres (« {{width}} »). */
  width?: number | string;
  clock?: boolean;
}

export interface ComponentDef {
  /** « builtin:… », « user:… », « ws:… » ou « doc:… » selon l'origine. */
  id: string;
  version: number;
  name: string;
  category: Category;
  description?: string;
  params: Param[];
  template: "block" | "composite";
  block?: {
    title: string; subtitle?: string; form?: BlockForm; compact?: boolean; glyph?: string; variant?: Variant;
    color?: string; ports: DefPort[]; w?: number;
  };
  composite?: { w: number; h: number; objects: SpecObject[] };
}

export interface Library { format: "spec-library"; version: 1; name: string; components: ComponentDef[] }
export type Scope = "builtin" | "personal" | "workspace" | "document";
export interface LibraryEntry { scope: Scope; name: string; components: ComponentDef[] }

export const SCOPE_LABEL: Record<Scope, string> = { builtin: "Intégrée", personal: "Personnelle", workspace: "Espace de travail", document: "Ce document" };

export const keyOf = (d: { id: string; version: number }) => `${d.id}@${d.version}`;
export const idOfKey = (key: string) => key.replace(/@\d+$/, "");
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/* ---------- Paramètres et liaisons ---------- */

export type Values = Record<string, number | string>;

/** Valeurs effectives : défauts de la définition, puis valeurs données (nombres convertis). */
export function paramValues(def: ComponentDef, given: Values = {}): Values {
  const out: Values = {};
  for (const p of def.params) {
    const v = given[p.key] ?? p.default;
    out[p.key] = p.type === "number" ? (Number.isFinite(Number(v)) ? Number(v) : Number(p.default) || 0) : String(v);
  }
  return out;
}

/**
 * Expression d'une liaison : nombres, paramètres, + − × ÷ et parenthèses (« width-1 », « depth*2 »). Un paramètre
 * texte seul est rendu tel quel. Toute autre forme est rendue telle quelle (pas d'`eval`).
 */
function evaluate(expr: string, v: Values): string {
  const src = expr.trim();
  if (/^[A-Za-z_]\w*$/.test(src)) return src in v ? String(v[src]) : `{{${src}}}`;
  const toks = src.match(/\d+(?:\.\d+)?|[A-Za-z_]\w*|[-+*/()]/g);
  if (!toks || toks.join("") !== src.replace(/\s+/g, "")) return `{{${expr}}}`;
  let i = 0;
  const num = (): number => {
    const t = toks[i++];
    if (t === "(") { const r = sum(); i++; return r; }
    if (t === "-") return -num();
    if (t && /^\d/.test(t)) return Number(t);
    if (t && t in v && typeof v[t] === "number") return v[t] as number;
    throw new Error("liaison");
  };
  const prod = (): number => { let r = num(); while (toks[i] === "*" || toks[i] === "/") { const op = toks[i++]; const b = num(); r = op === "*" ? r * b : r / b; } return r; };
  const sum = (): number => { let r = prod(); while (toks[i] === "+" || toks[i] === "-") { const op = toks[i++]; const b = prod(); r = op === "+" ? r + b : r - b; } return r; };
  try {
    const r = sum();
    return i === toks.length && Number.isFinite(r) ? String(Math.round(r * 1e6) / 1e6) : `{{${expr}}}`;
  } catch {
    return `{{${expr}}}`;
  }
}

/** Remplace les liaisons `{{…}}` d'un texte. */
export const bind = (s: string, v: Values) => s.replace(/\{\{([^{}]+)\}\}/g, (_, e: string) => evaluate(e, v));

/** Applique les liaisons à toutes les chaînes d'une valeur JSON (textes riches, titres, noms de ports…). */
export function bindDeep<T>(x: T, v: Values): T {
  if (typeof x === "string") return (x.includes("{{") ? bind(x, v) : x) as T;
  if (Array.isArray(x)) return x.map(e => bindDeep(e, v)) as T;
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, e]) => [k, bindDeep(e, v)])) as T;
  return x;
}

/* ---------- Résolution d'une instance ---------- */

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "") || "p";

/**
 * Propriétés d'un bloc issu d'un composant. Les identifiants de ports sont DÉTERMINISTES (tirés du nom du port dans
 * la définition) : changer un paramètre ou passer à une nouvelle version garde les fils accrochés.
 */
export function resolveBlock(def: ComponentDef, given: Values = {}): BlockProps & { component: string; params: Values } {
  const b = def.block!, v = { name: def.name, ...paramValues(def, given) };
  const seen = new Map<string, number>();
  const ports: Port[] = b.ports.map(p => {
    const base = slug(p.name), n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const w = Math.round(Number(typeof p.width === "string" ? bind(p.width, v) : p.width ?? 1));
    return { id: `pt_${base}${n > 1 ? n : ""}`, name: bind(p.name, v), dir: p.dir, side: p.side, width: Number.isFinite(w) ? Math.max(1, Math.min(4096, w)) : 1, ...(p.clock ? { clock: true } : {}) };
  });
  return {
    title: bind(b.title, v), ...(b.subtitle ? { subtitle: bind(b.subtitle, v) } : {}), category: def.category,
    variant: b.variant ?? "solid", form: b.form ?? "rect", ...(b.compact ? { compact: true } : {}), ...(b.glyph ? { glyph: b.glyph } : {}),
    ports, component: keyOf(def), params: paramValues(def, given)
  };
}

/** Objets d'un composite, liaisons appliquées (repère de l'instance). */
export const resolveComposite = (def: ComponentDef, given: Values = {}): SpecObject[] => {
  const objects = bindDeep(clone(def.composite!.objects), { name: def.name, ...paramValues(def, given) });
  for (const o of objects) upgradeBlockPorts(o, false); // composant enregistré avant la version 2 : positions en mm
  return objects;
};

/**
 * Nouvelle instance d'un composant, posée en (x, y) (arrondis au pas). Copie la définition dans le document si elle
 * n'y est pas encore. Un bloc prend sa taille minimale (ou la largeur prévue par la définition).
 */
export function instantiate(doc: SpecDocument, def: ComponentDef, page: Id, x: number, y: number, fonts: FontSet, given: Values = {}): SpecObject {
  const key = keyOf(def);
  if (!(key in doc.components)) doc.components[key] = clone(def);
  const snap = (n: number) => Math.round(n / PITCH) * PITCH;
  if (def.template === "block") {
    const props = resolveBlock(def, given);
    if (numbered(def)) props.title = nextInstanceName(doc, props.title);
    const m = blockNaturalSize({ props: props as unknown as Record<string, unknown> }, fonts);
    return {
      id: newId("o"), page, type: "block", x: snap(x), y: snap(y), w: Math.max(m.w, def.block!.w ?? 0), h: m.h, rot: 0,
      locked: false, hidden: false, group: null, props: props as unknown as Record<string, unknown>,
      style: def.block!.color ? { color: def.block!.color } : {}
    };
  }
  const c = def.composite!;
  return {
    id: newId("o"), page, type: "instance", x: snap(x), y: snap(y), w: c.w, h: c.h, rot: 0, locked: false, hidden: false, group: null,
    props: { component: key, params: paramValues(def, given), objects: resolveComposite(def, given) }, style: {}
  };
}

/** Recalcule une instance (nouveaux paramètres, nouvelle version de la définition). La position est gardée. */
export function reresolve(o: SpecObject, def: ComponentDef, given: Values, fonts: FontSet): void {
  if (def.template === "block") {
    const keep = numbered(def) && typeof o.props.title === "string" ? (o.props.title as string) : null;
    o.props = { ...resolveBlock(def, given), ...(keep !== null ? { title: keep } : {}) } as unknown as Record<string, unknown>;
    const m = blockMinSize(o, fonts);
    o.w = Math.max(o.w, m.w); o.h = Math.max(m.h, o.h < m.h ? m.h : o.h);
    if (def.block!.color) o.style = { ...o.style, color: def.block!.color };
  } else {
    o.props = { component: keyOf(def), params: paramValues(def, given), objects: resolveComposite(def, given) };
    o.w = def.composite!.w; o.h = def.composite!.h;
  }
}

/** Clé du composant d'une instance (bloc ou composite), ou null. */
export const componentKeyOf = (o: SpecObject): string | null => (typeof o.props.component === "string" ? o.props.component : null);

/* ---------- Sélection → composant ---------- */

/** Texte d'un document riche réduit à une seule chaîne (un paragraphe, un seul morceau) : remplaçable par un paramètre. */
function singleRun(doc: unknown): { node: { text: string } } | null {
  const d = doc as { content?: { type: string; content?: { type: string; text?: string }[] }[] } | undefined;
  const paras = d?.content ?? [];
  if (paras.length !== 1 || paras[0]!.type !== "paragraph") return null;
  const runs = paras[0]!.content ?? [];
  return runs.length === 1 && runs[0]!.type === "text" && runs[0]!.text?.trim() ? { node: runs[0] as { text: string } } : null;
}

/**
 * Fait d'une sélection un composant composite : objets ramenés au coin de la sélection, textes (zones de texte,
 * étiquettes de formes, titres de blocs) changés en paramètres dont la valeur par défaut est le texte d'origine.
 * Les fils internes viennent avec (tracé figé dans le composant).
 */
export function componentFromSelection(doc: SpecDocument, ids: Id[], name: string, id: string, version = 1): ComponentDef {
  const all = expandGroups(doc, ids);
  const clip = copyObjects(doc, all);
  const objs = clip.objects.map(o => clone(o));
  const boxes = objs.map(boundsOf);
  const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y));
  const x1 = Math.max(...boxes.map(b => b.x + b.w)), y1 = Math.max(...boxes.map(b => b.y + b.h));
  const params: Param[] = [];
  let n = 0;
  const param = (label: string, value: string) => { n++; params.push({ key: `t${n}`, label: `${label} ${n}`, type: "text", default: value }); return `{{t${n}}}`; };
  for (const o of objs) {
    o.x -= x0; o.y -= y0; o.page = ""; o.group = null; o.locked = false;
    if (o.type === "connector") {
      // Fil interne : tracé figé, extrémités en points libres (les objets n'existent plus dans le document).
      const c = o.props as { from: unknown; to: unknown; points: [number, number][]; waypoints?: unknown };
      const pts = c.points ?? [];
      o.props = { ...o.props, from: { x: o.x + (pts[0]?.[0] ?? 0), y: o.y + (pts[0]?.[1] ?? 0) }, to: { x: o.x + (pts.at(-1)?.[0] ?? 0), y: o.y + (pts.at(-1)?.[1] ?? 0) } };
      delete (o.props as Record<string, unknown>).waypoints;
      continue;
    }
    const run = o.type === "text" ? singleRun(o.props.content) : o.type === "shape" ? singleRun(o.props.label) : null;
    if (run) run.node.text = param(o.type === "text" ? "Texte" : "Étiquette", run.node.text);
    if (o.type === "block" && typeof o.props.title === "string" && o.props.title) o.props = { ...o.props, title: param("Nom", o.props.title as string) };
  }
  return {
    id, version, name, category: "custom", params, template: "composite",
    composite: { w: Math.round((x1 - x0) * 1e4) / 1e4, h: Math.round((y1 - y0) * 1e4) / 1e4, objects: objs }
  };
}

/** Le bloc d'origine (props du bloc) est-il issu d'un composant de gabarit « block » ? */
export const isBlockInstance = (o: SpecObject) => o.type === "block" && componentKeyOf(o) !== null;

/* ---------- Versions ---------- */

/** Définitions des bibliothèques plus récentes que celles copiées dans le document. */
export function newerVersions(doc: SpecDocument, libs: LibraryEntry[]): { key: string; def: ComponentDef; scope: Scope }[] {
  const best = new Map<string, { def: ComponentDef; scope: Scope }>();
  for (const l of libs) for (const d of l.components) { const b = best.get(d.id); if (!b || d.version > b.def.version) best.set(d.id, { def: d, scope: l.scope }); }
  const out: { key: string; def: ComponentDef; scope: Scope }[] = [];
  for (const [key, raw] of Object.entries(doc.components)) {
    const d = raw as ComponentDef, b = best.get(d.id);
    if (b && b.def.version > d.version && Object.values(doc.objects).some(o => componentKeyOf(o) === key)) out.push({ key, def: b.def, scope: b.scope });
  }
  return out;
}

/** Passe toutes les instances d'une version à une autre (paramètres gardés) ; l'ancienne copie est retirée. */
export function upgradeInstances(doc: SpecDocument, oldKey: string, def: ComponentDef, fonts: FontSet): number {
  const key = keyOf(def);
  doc.components[key] = clone(def);
  let n = 0;
  for (const o of Object.values(doc.objects)) {
    if (componentKeyOf(o) !== oldKey) continue;
    reresolve(o, def, (o.props.params as Values) ?? {}, fonts);
    n++;
  }
  if (oldKey !== key) delete doc.components[oldKey];
  return n;
}

/** Retire du document les copies de définitions qui ne servent plus. */
export function pruneComponents(doc: SpecDocument): void {
  const used = new Set(Object.values(doc.objects).map(componentKeyOf).filter(Boolean));
  for (const k of Object.keys(doc.components)) if (!used.has(k)) delete doc.components[k];
}

/** Bibliothèque d'un fichier, avec la définition remplacée ou ajoutée (même identifiant : la version la plus haute). */
export function withComponent(lib: Library | null, name: string, def: ComponentDef): Library {
  const base: Library = lib ?? { format: "spec-library", version: 1, name, components: [] };
  const others = base.components.filter(c => c.id !== def.id);
  const prev = base.components.find(c => c.id === def.id);
  return { ...base, components: [...others, prev && prev.version > def.version ? prev : def].sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Bibliothèque sans un composant (toutes ses versions), et ce qui en a été retiré. Le reste du fichier est gardé tel quel. */
export function withoutComponent(lib: Library, id: string): { lib: Library; removed: ComponentDef[] } {
  const removed = lib.components.filter(c => c?.id === id);
  return { lib: { ...lib, components: lib.components.filter(c => c?.id !== id) }, removed };
}

/** Retire du document les copies d'un composant dont plus rien ne se sert ; faux s'il en reste une, encore utilisée. */
export function forgetComponent(doc: SpecDocument, id: string): boolean {
  let free = true;
  for (const key of Object.keys(doc.components).filter(k => idOfKey(k) === id)) {
    const { [key]: _own, ...others } = doc.components;
    if (JSON.stringify([doc.objects, others]).includes(JSON.stringify(key))) free = false;
    else delete doc.components[key];
  }
  return free;
}

/* ---------- Validation ---------- */

export function validateComponent(d: unknown, path: string): string[] {
  const e: string[] = [];
  const c = d as Partial<ComponentDef> | null;
  if (!c || typeof c !== "object") return [`${path} : définition de composant attendue`];
  if (typeof c.id !== "string" || !/^[a-z]+:[\w.-]+$/.test(c.id)) e.push(`${path}.id : « origine:nom » attendu`);
  if (!Number.isInteger(c.version) || (c.version as number) < 1) e.push(`${path}.version : entier ≥ 1 attendu`);
  if (typeof c.name !== "string" || !c.name) e.push(`${path}.name : nom attendu`);
  if (!CATEGORY_KEYS.includes(c.category as Category)) e.push(`${path}.category : catégorie inconnue`);
  if (!Array.isArray(c.params)) e.push(`${path}.params : liste attendue`);
  else c.params.forEach((p, i) => {
    if (!p || typeof p.key !== "string" || !/^[A-Za-z_]\w*$/.test(p.key) || !["number", "text"].includes(p.type) || (typeof p.default !== "number" && typeof p.default !== "string")) e.push(`${path}.params[${i}] : { key, label, type, default } attendu`);
  });
  if (c.template === "block") {
    const b = c.block;
    if (!b || typeof b.title !== "string" || !Array.isArray(b.ports)) e.push(`${path}.block : { title, ports } attendu`);
    else {
      if (b.form !== undefined && !BLOCK_FORMS.includes(b.form)) e.push(`${path}.block.form : forme inconnue`);
      b.ports.forEach((p, i) => { if (!p || typeof p.name !== "string" || !["in", "out", "inout"].includes(p.dir) || !SIDES.includes(p.side)) e.push(`${path}.block.ports[${i}] : { name, dir, side } attendu`); });
    }
  } else if (c.template === "composite") {
    const k = c.composite;
    if (!k || !(k.w > 0) || !(k.h > 0) || !Array.isArray(k.objects)) e.push(`${path}.composite : { w, h, objects } attendu`);
  } else e.push(`${path}.template : "block" ou "composite" attendu`);
  return e;
}

/** Contrôle d'une instance composite (objets résolus). */
export function validateInstance(o: { props: Record<string, unknown> }, path: string, components: Record<string, unknown>): string[] {
  const e: string[] = [], p = o.props;
  if (typeof p.component !== "string" || !(p.component in components)) e.push(`${path}.props.component : composant absent de « components »`);
  if (!Array.isArray(p.objects)) e.push(`${path}.props.objects : liste d'objets attendue`);
  else p.objects.forEach((c: Record<string, unknown>, i) => { if (!c || typeof c.type !== "string" || ![c.x, c.y, c.w, c.h].every(n => typeof n === "number")) e.push(`${path}.props.objects[${i}] : objet attendu`); });
  if (p.params !== undefined && (typeof p.params !== "object" || p.params === null)) e.push(`${path}.props.params : valeurs attendues`);
  return e;
}

