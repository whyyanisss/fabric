import { textScale } from "../text/styles.ts";
import type { Id, Page, SpecDocument, SpecObject } from "../model/types.ts";
import { SCHEMA, embedsOf, flowBreakList, isFlow, layoutTextFull, layoutTextObject, syncEmbeds } from "../text/textobject.ts";
import { flowBreaks } from "../text/layout.ts";
import { newId } from "../model/ids.ts";
import type { FontSet, FontKey } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import type { RtDoc } from "../text/richtext.ts";
import { PT_MM } from "../text/styles.ts";
import { fitCode } from "../code/code.ts";
import { computeBreaks, fitTable, fragmentProps, layoutCell, layoutTable, tableProps } from "../tables/tables.ts";
import { union } from "../geometry/geometry.ts";
import { boundsOf, moveObjects } from "../model/objectOps.ts";
import { insertPage, setupOf } from "../model/pageOps.ts";
import type { ScenePath } from "../shapes/shapes.ts";

/**
 * Fonctions de document (jalon J11) : pages modèles, champs ({{page}}, {{section}}, {{ref:…}}…), légendes
 * numérotées, sommaire et listes des figures / tableaux.
 *
 * Tout ce qui dépend de l'ensemble du document (numéros, entrées du sommaire) est recalculé après chaque
 * modification (`relayoutDocument`) et ENREGISTRÉ dans les objets : leur rendu ne dépend que d'eux, comme le tracé
 * des fils (J6). Les champs, eux, dépendent de la page où le texte est dessiné (une page modèle sert à toutes) : ils
 * sont remplacés au moment du rendu (`bindFields`), la source `{{page}}` restant dans le document.
 */

/* ---------- Pages modèles ---------- */

export const isMaster = (p: Page) => p.kind === "master";
export const contentPages = (doc: SpecDocument) => doc.pages.filter(p => !isMaster(p));
export const masterPages = (doc: SpecDocument) => doc.pages.filter(isMaster);
export const masterOf = (doc: SpecDocument, p: Page): Page | undefined => (p.master ? doc.pages.find(m => m.id === p.master && isMaster(m)) : undefined);

/** Les pages modèles restent après les pages du document (ordre stable). Retourne vrai si l'ordre a changé. */
export function keepMastersLast(doc: SpecDocument): boolean {
  const content = contentPages(doc), masters = masterPages(doc);
  const next = [...content, ...masters];
  if (next.every((p, i) => p === doc.pages[i])) return false;
  doc.pages = next;
  return true;
}

const text = (x: number, y: number, w: number, s: string, opts: { align?: "left" | "right" | "center"; bold?: boolean; size?: "small" } = {}): Omit<SpecObject, "id" | "page"> => ({
  type: "text", x, y, w, h: 6, rot: 0, locked: false, hidden: false, group: null, style: {},
  props: { content: { type: "doc", content: [{ type: "paragraph", attrs: { align: opts.align ?? null }, content: [{ type: "text", text: s, ...(opts.bold ? { marks: [{ type: "strong" }] } : {}) }] }] } }
});
const rule = (x: number, y: number, w: number): Omit<SpecObject, "id" | "page"> => ({
  type: "shape", x, y, w, h: 0, rot: 0, locked: false, hidden: false, group: null,
  props: { shape: "line", from: "tl", heads: { start: "none", end: "none" } }, style: { stroke: "#94A3B8", strokeWidth: 0.25 }
});

type Part = Omit<SpecObject, "id" | "page">;
export type MasterKind = "article" | "titleblock" | "standard";
export const MASTER_LABEL: Record<MasterKind, string> = { article: "Article", titleblock: "Cartouche", standard: "Standard" };

const INK = "#222222", HAIR = 0.15;
const small = (x: number, y: number, w: number, s: string, align: "left" | "right" | "center" = "left", size = 8, color = INK): Part =>
  ({ ...text(x, y, w, s, { align }), h: size * PT_MM * 1.45, style: { textSize: size, textColor: color } });
const hair = (x: number, y: number, w: number, h = 0): Part => ({ ...rule(x, y, w), h, style: { stroke: INK, strokeWidth: HAIR } });

/** « Article » : titre courant (section en italique, titre du document) sur un filet fin ; numéro centré en bas. */
function articleParts(m: Page): Part[] {
  const [mt, mr, mb, ml] = m.margins, w = m.size.w - ml - mr, top = Math.max(3, mt - 8.4);
  const section = small(ml, top, w * 0.55, "{{section}}");
  section.props = { content: { type: "doc", content: [{ type: "paragraph", attrs: { align: null }, content: [{ type: "text", text: "{{section}}", marks: [{ type: "em" }] }] }] } };
  return [
    section,
    small(ml + w * 0.57, top, w * 0.43, "{{title}}", "right"),
    hair(ml, top + 4.6, w),
    small(ml, Math.min(m.size.h - 7, m.size.h - mb + 4.5), w, "{{page}}", "center")
  ];
}

/** « Cartouche » : en haut de page, une ligne de cases de dessin technique (document, section, auteur, date, page). */
function titleBlockParts(m: Page): Part[] {
  const [mt, mr, , ml] = m.margins, w = m.size.w - ml - mr, h = 8.5, y = Math.max(2, mt - h - 2.5);
  const cells: [string, string, number][] = [
    ["Document", "{{title}}", 0.34], ["Section", "{{section}}", 0.29], ["Auteur", "{{author}}", 0.17], ["Date", "{{date}}", 0.115], ["Page", "{{page}} / {{pages}}", 0.085]
  ];
  const out = [hair(ml, y, w), hair(ml, y + h, w)];
  let x = ml;
  for (const [label, value, part] of cells) {
    const pad = x > ml ? 1.6 : 0, cw = w * part;
    if (pad) out.push(hair(x, y, 0, h));
    out.push(small(x + pad, y + 0.7, cw - pad, label, "left", 5.5, "#666666"), small(x + pad, y + 3.6, cw - pad - 0.8, value));
    x += cw;
  }
  return out;
}

/** Une ligne, coupée par « … » : un titre long de la page modèle ne descend pas sur le texte de la page. */
export function bindMaster(o: SpecObject, v: Values, fonts: FontSet): SpecObject {
  const bound = bindFields(o, v), blocks = ((o.props.content as RtDoc | undefined)?.content ?? []) as RtNode[];
  const field = blocks.length === 1 && blocks[0]!.content?.length === 1 ? /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(blocks[0]!.content[0]!.text ?? "")?.[1] : undefined;
  if (o.type !== "text" || !field || !v[field]) return bound;
  const height = (s: string) => layoutTextObject(bindFields(o, { ...v, [field]: s }), fonts).height;
  const full = v[field]!, line = height("x") + 0.1;
  if (height(full) <= line) return bound;
  let lo = 0, hi = full.length;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (height(full.slice(0, mid).trimEnd() + "…") <= line) lo = mid; else hi = mid; }
  return bindFields(o, { ...v, [field]: full.slice(0, lo).trimEnd() + "…" });
}

/**
 * Nouvelle page modèle, aux dimensions de `like`. Standard : titre du document et section en haut, filets, date et
 * « page / pages » en bas. Ce ne sont que des objets ordinaires : tout se modifie avec les outils habituels.
 */
export function addMaster(doc: SpecDocument, like: Page, name = "Modèle standard", kind: MasterKind = "standard"): Page {
  const m: Page = { ...structuredClone(like), id: newId("p"), name, kind: "master", order: [] };
  delete m.master;
  const [mt, mr, mb, ml] = m.margins, w = m.size.w - ml - mr, top = Math.max(4, mt - 10), bottom = m.size.h - mb + 3;
  const objs = kind === "article" ? articleParts(m) : kind === "titleblock" ? titleBlockParts(m) : [
    text(ml, top, w / 2, "{{title}}", { bold: true }),
    text(ml + w / 2, top, w / 2, "{{section}}", { align: "right" }),
    rule(ml, mt - 3, w),
    rule(ml, m.size.h - mb + 1.5, w),
    text(ml, bottom, w / 2, "{{date}}"),
    text(ml + w / 2, bottom, w / 2, "{{page}} / {{pages}}", { align: "right" })
  ];
  for (const o of objs) {
    const id = newId("o");
    doc.objects[id] = { ...o, id, page: m.id } as SpecObject;
    m.order.push(id);
  }
  doc.pages.push(m);
  return m;
}

/** Page de garde : une image verrouillée couvre toute la feuille ; elle ne reçoit ni en-tête ni pied. */
export const isCover = (doc: SpecDocument, p: Page): boolean => p.order.some(id => {
  const o = doc.objects[id];
  return o?.type === "image" && o.locked && o.x <= 0.5 && o.y <= 0.5 && o.w >= p.size.w - 1 && o.h >= p.size.h - 1;
});

/** Applique une page modèle (ou aucune) à des pages du document. */
export function setMaster(doc: SpecDocument, pageIds: Id[], masterId: Id | null): void {
  for (const p of doc.pages) if (pageIds.includes(p.id) && !isMaster(p)) { if (masterId) p.master = masterId; else delete p.master; }
}

/* ---------- Titres, légendes, champs ---------- */

interface Heading { page: number; level: number; text: string; y: number; x: number; obj: string; block: number; folded: boolean }

type RtNode = { type: string; attrs?: { level?: number; tex?: string; folded?: boolean | null }; content?: RtNode[]; text?: string };
const plain = (n: RtNode): string => n.type === "math" ? `$${n.attrs?.tex ?? ""}$` : n.text ?? (n.content ?? []).map(plain).join("");

/** Objets d'une page dans l'ordre de lecture (haut en bas, puis gauche à droite). */
const reading = (doc: SpecDocument, p: Page) => p.order.map(id => doc.objects[id]!).filter(o => o && !o.hidden).sort((a, b) => a.y - b.y || a.x - b.x);

/**
 * Titre d'un sommaire (« Sommaire », « Table des figures ») : zone de texte faite d'un seul titre, posée juste
 * au-dessus d'un sommaire (moins de 15 mm) et qui le chevauche horizontalement. Elle n'entre pas dans le sommaire.
 */
function isTocTitle(o: SpecObject, toc: SpecObject): boolean {
  const blocks = ((o.props.content as RtDoc | undefined)?.content ?? []) as RtNode[];
  if (blocks.length !== 1 || blocks[0]!.type !== "heading") return false;
  const gap = toc.y - (o.y + o.h);
  return gap >= -1 && gap < 15 && o.x < toc.x + toc.w && toc.x < o.x + o.w;
}

/** Titres de niveau 1 et 2 des zones de texte, dans l'ordre du document (pages modèles exclues). */
export function headings(doc: SpecDocument): Heading[] {
  const out: Heading[] = [];
  contentPages(doc).forEach((p, i) => {
    const objs = reading(doc, p), tocs = objs.filter(o => o.type === "toc");
    for (const o of objs) {
      if (o.type !== "text" || tocs.some(t => isTocTitle(o, t))) continue;
      const br = isFlow(o) ? flowBreakList(o) : [];
      let dy = 0;
      ((o.props.content as RtDoc | undefined)?.content ?? [] as RtNode[]).forEach((b: RtNode, bi: number) => {
        // Texte de flux : un titre est sur la page de la partie qui contient son bloc (les parties suivantes sont traitées plus bas).
        if (b.type === "heading" && (b.attrs?.level ?? 1) <= 3 && !br.some(k => k[1] <= bi)) {
          const t = plain(b).trim();
          if (t && !t.includes("{{")) out.push({ page: i + 1, level: b.attrs?.level ?? 1, text: t, y: o.y + dy, x: o.x, obj: o.id, block: bi, folded: b.attrs?.folded === true });
        }
        dy += 6;
      });
    }
    // Page de suite d'un texte de flux : les titres de sa partie, en haut de page.
    const src = p.continues ? doc.objects[p.continues] : undefined;
    if (src && isFlow(src) && !src.hidden) {
      const part = suitePages(doc, src.id).indexOf(p) + 1, br = flowBreakList(src);
      ((src.props.content as RtDoc | undefined)?.content ?? [] as RtNode[]).forEach((b: RtNode, bi: number) => {
        if (b.type !== "heading" || (b.attrs?.level ?? 1) > 3 || br.filter(k => k[1] <= bi).length !== part) return;
        const t = plain(b).trim();
        if (t && !t.includes("{{")) out.push({ page: i + 1, level: b.attrs?.level ?? 1, text: t, y: p.margins[0], x: src.x, obj: src.id, block: bi, folded: b.attrs?.folded === true });
      });
    }
  });
  return out;
}

export type CaptionKind = "figure" | "table" | "equation";
export const CAPTION_LABEL: Record<CaptionKind, string> = { figure: "Figure", table: "Tableau", equation: "Équation" };
export interface CaptionProps { kind: CaptionKind; text: string; label: string; number?: number }
export const captionProps = (o: { props: Record<string, unknown> }) => o.props as unknown as CaptionProps;

/** Légendes dans l'ordre de lecture, avec leur page. */
export function captions(doc: SpecDocument): { o: SpecObject; page: number }[] {
  const out: { o: SpecObject; page: number }[] = [];
  contentPages(doc).forEach((p, i) => { for (const o of reading(doc, p)) if (o.type === "caption") out.push({ o, page: i + 1 }); });
  return out;
}

export type Values = Record<string, string>;

/** Valeurs des champs pour chaque page du document (et pour une page modèle seule : sans numéro). */
export function fieldValues(doc: SpecDocument): Map<Id, Values> {
  const content = contentPages(doc), hs = headings(doc).filter(h => h.level === 1);
  const base: Values = {
    ...(doc.meta.fields ?? {}),
    pages: String(content.length), title: doc.meta.title, author: doc.meta.author, date: (doc.meta.modified || doc.meta.created).slice(0, 10)
  };
  for (const { o } of captions(doc)) {
    const c = captionProps(o);
    if (c.label && c.number) base[`ref:${c.label}`] = `${CAPTION_LABEL[c.kind]} ${c.number}`;
  }
  const out = new Map<Id, Values>();
  content.forEach((p, i) => {
    // Section : premier titre de niveau 1 de la page, sinon le dernier rencontré avant.
    const here = hs.find(h => h.page === i + 1) ?? [...hs].reverse().find(h => h.page < i + 1);
    out.set(p.id, { ...base, page: String(i + 1), section: here?.text ?? "" });
  });
  for (const m of masterPages(doc)) out.set(m.id, { ...base, page: "#", section: "Section" });
  return out;
}

const FIELD = /\{\{\s*([\w:.-]+)\s*\}\}/g;
const hasFieldsMemo = new WeakMap<object, boolean>();

/** L'objet contient-il des champs ? (mémorisé par objet de propriétés, remplacé à chaque modification). */
export function hasFields(o: SpecObject): boolean {
  let v = hasFieldsMemo.get(o.props);
  if (v === undefined) { v = JSON.stringify(o.props).includes("{{"); hasFieldsMemo.set(o.props, v); }
  return v;
}

/** Remplace les champs d'un texte ; un renvoi cassé devient « ?? », un champ inconnu reste visible. */
export const bindText = (s: string, v: Values) => s.replace(FIELD, (m, k: string) => (k in v ? v[k]! : k.startsWith("ref:") ? "??" : m));

/** Copie de l'objet, champs remplacés dans toutes ses chaînes (textes riches, étiquettes, cellules). */
export function bindFields(o: SpecObject, v: Values): SpecObject {
  if (!hasFields(o)) return o;
  const walk = (x: unknown): unknown => typeof x === "string" ? (x.includes("{{") ? bindText(x, v) : x)
    : Array.isArray(x) ? x.map(walk) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, e]) => [k, walk(e)])) : x;
  return { ...o, props: walk(o.props) as Record<string, unknown> };
}

/** Renvois (`{{ref:…}}`) dont l'étiquette n'existe pas. */
export function brokenRefs(doc: SpecDocument): string[] {
  const labels = new Set(captions(doc).map(c => captionProps(c.o).label));
  const out = new Set<string>();
  for (const o of Object.values(doc.objects)) {
    if (!hasFields(o)) continue;
    for (const [, k] of JSON.stringify(o.props).matchAll(FIELD)) if (k!.startsWith("ref:") && !labels.has(k!.slice(4))) out.add(k!.slice(4));
  }
  return [...out];
}

/* ---------- Légendes : rendu ---------- */

const SCALE_TEXT = (o: SpecObject): RtDoc => {
  const c = captionProps(o);
  return { type: "doc", content: [{ type: "paragraph", attrs: { align: "center" }, content: [
    { type: "text", text: `${CAPTION_LABEL[c.kind] ?? "Figure"} ${c.number ?? "?"} — `, marks: [{ type: "strong" }] },
    ...(c.text ? [{ type: "text", text: c.text, marks: [{ type: "em" }] }] : [])
  ] }] } as RtDoc;
};

export function captionScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  const l = layoutCell(SCALE_TEXT(o), o.w, fonts, "center", "#374151", textScale(o));
  return { paths: [], fragments: l.fragments, height: l.height };
}

/* ---------- Sommaire : rendu ---------- */

export type TocKind = "headings" | "figures" | "tables";
export interface TocEntry { level: number; text: string; page: number; num?: string }
export interface TocProps {
  kind: TocKind;
  entries: TocEntry[];
  /** Sommaire : niveaux de titres repris (1, 2 ou 3 ; 2 par défaut). */
  depth?: number;
  /** Sommaire : titres numérotés (1, 1.1, 1.1.1). */
  numbered?: boolean;
}

/** Titres repris par un sommaire, avec leur numéro de section (compté sur tous les titres du document). */
export function tocHeadings(doc: SpecDocument, t: Pick<TocProps, "depth">): (Heading & { num: string })[] {
  const n = [0, 0, 0], depth = t.depth ?? 2, out: (Heading & { num: string })[] = [];
  for (const h of headings(doc)) {
    const l = Math.max(1, Math.min(3, h.level));
    n[l - 1]!++;
    for (let k = l; k < 3; k++) n[k] = 0;
    if (l <= depth) out.push({ ...h, num: n.slice(0, l).join(".") });
  }
  return out;
}
export const tocProps = (o: { props: Record<string, unknown> }) => o.props as unknown as TocProps;
export const TOC_LABEL: Record<TocKind, string> = { headings: "Sommaire", figures: "Liste des figures", tables: "Liste des tableaux" };
export const TOC_LINE = 6;
const TOC_INDENT = 6;

export function tocScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  // Mis en page sur une largeur réduite de la taille du texte, puis agrandi.
  const t = tocProps(o), fragments: TextFragment[] = [], k = textScale(o), width0 = o.w / k;
  const entries = t.entries?.length ? t.entries : [{ level: 1, text: `(${TOC_LABEL[t.kind ?? "headings"].toLowerCase()} vide)`, page: 0 }];
  const adv = (k: FontKey, size: number, s: string) => (fonts[k].advance(s) / fonts[k].unitsPerEm) * size;
  entries.forEach((e, i) => {
    const bold = e.level === 1 && t.kind === "headings";
    const font: FontKey = bold ? "sans-semibold" : "sans-regular", size = (bold ? 10.5 : 10) * PT_MM;
    const y = i * TOC_LINE + TOC_LINE * 0.72, x = (Math.max(1, e.level) - 1) * TOC_INDENT;
    const num = e.page ? String(e.page) : "", nw = adv(font, size, num);
    // Texte coupé avec « … » s'il est trop long pour laisser la place des points et du numéro.
    let label = t.numbered && e.num ? `${e.num}  ${e.text}` : e.text;
    const room = width0 - x - nw - 8;
    while (label.length > 1 && adv(font, size, label) > room) label = label.slice(0, -2) + "…";
    fragments.push({ text: label, font, size, color: "#111827", x, y });
    if (num) {
      fragments.push({ text: num, font, size, color: "#111827", x: width0 - nw, y });
      // Points de conduite, alignés sur une grille commune (colonnes de points identiques d'une ligne à l'autre).
      const dot = adv("sans-regular", size, ". "), x0 = x + adv(font, size, label) + 2, x1 = width0 - nw - 2;
      const start = Math.ceil(x0 / dot) * dot, n = Math.max(0, Math.floor((x1 - start) / dot));
      if (n) fragments.push({ text: ". ".repeat(n).trimEnd(), font: "sans-regular", size, color: "#9CA3AF", x: start, y });
    }
  });
  return { paths: [], fragments: fragments.map(f => ({ ...f, x: f.x * k, y: f.y * k, size: f.size * k })), height: entries.length * TOC_LINE * k };
}

/* ---------- Recalcul après chaque modification ---------- */

/**
 * Numérote les légendes, met à jour les sommaires et listes, garde les pages modèles en fin de document, ajuste la
 * hauteur des légendes et des sommaires. Les propriétés ne sont REMPLACÉES que si elles changent (cache de rendu).
 */
export function relayoutDocument(doc: SpecDocument, fonts: FontSet): void {
  keepMastersLast(doc);
  for (const p of doc.pages) if (p.master && !doc.pages.some(m => m.id === p.master && isMaster(m))) delete p.master; // modèle supprimé
  flowTables(doc, fonts); // avant la numérotation : une suite de tableau peut ajouter des pages
  const caps = captions(doc), count: Record<string, number> = {};
  for (const { o } of caps) {
    const c = captionProps(o), n = (count[c.kind] = (count[c.kind] ?? 0) + 1);
    if (c.number !== n) o.props = { ...o.props, number: n };
  }
  for (const o of Object.values(doc.objects)) {
    if (o.type === "caption") {
      const h = Math.round(captionScene(o, fonts).height * 1e4) / 1e4;
      if (o.h !== h) o.h = h;
    } else if (o.type === "toc") {
      const t = tocProps(o);
      const entries: TocEntry[] = t.kind === "headings" ? tocHeadings(doc, t).map(h => ({ level: h.level, text: h.text, page: h.page, ...(t.numbered ? { num: h.num } : {}) }))
        : caps.filter(c => captionProps(c.o).kind === (t.kind === "figures" ? "figure" : "table"))
          .map(c => ({ level: 1, text: `${CAPTION_LABEL[captionProps(c.o).kind]} ${captionProps(c.o).number ?? "?"} — ${captionProps(c.o).text}`, page: c.page }));
      if (JSON.stringify(entries) !== JSON.stringify(t.entries)) o.props = { ...o.props, entries };
      const h = Math.max(1, entries.length) * TOC_LINE * textScale(o);
      if (o.h !== h) o.h = h;
    }
  }
}

/**
 * Cibles des entrées d'un sommaire (même ordre que `entries`) : page (1 = première page du document) et ordonnée du
 * titre ou de la légende. Sert aux liens cliquables du PDF.
 */
export function tocTargets(doc: SpecDocument, toc: SpecObject): { page: number; y: number }[] {
  const t = tocProps(toc);
  if (t.kind === "headings") return tocHeadings(doc, t).map(h => ({ page: h.page, y: h.y }));
  return captions(doc).filter(c => captionProps(c.o).kind === (t.kind === "figures" ? "figure" : "table")).map(c => ({ page: c.page, y: c.o.y }));
}

/* ---------- Tableaux sur plusieurs pages (J12) ---------- */

/**
 * Coupe les tableaux « suite sur les pages suivantes » qui dépassent la marge du bas de leur page. Les coupures sont
 * enregistrées dans le tableau (`breaks`) et sa hauteur devient celle de sa première partie. Chaque suite a SA page
 * (`continues` = id du tableau), insérée juste après la page du tableau, au même format et avec la même page
 * modèle : la suite ne recouvre jamais le contenu d'une autre page. Les pages de suite devenues inutiles sont
 * retirées si elles sont vides, simplement libérées sinon.
 */
export function flowTables(doc: SpecDocument, fonts: FontSet): void {
  const wanted = new Map<Id, number>(); // tableau → nombre de suites
  // Tableaux ancrés dans un texte : le texte les place (page comprise), ils ne se coupent pas d'eux-mêmes.
  const embedded = new Set(Object.values(doc.objects).flatMap(t => (t.type === "text" ? embedsOf(t).map(e => e.ref) : [])));
  for (const page of [...contentPages(doc)]) {
    for (const id of [...page.order]) {
      const o = doc.objects[id];
      if (o && o.type === "text") { flowText(doc, page, o, fonts, wanted); continue; }
      if (o?.type !== "table") continue;
      const p = tableProps(o);
      const breaks = p.split && !embedded.has(o.id) && !o.hidden && o.rot === 0 && page.kind === "page"
        ? computeBreaks(p, layoutTable(o, fonts), i => i === 0 ? page.size.h - page.margins[2] - o.y : page.size.h - page.margins[0] - page.margins[2])
        : [];
      if (JSON.stringify(breaks) !== JSON.stringify(p.breaks ?? [])) {
        const { breaks: _old, ...rest } = o.props;
        o.props = breaks.length ? { ...rest, breaks } : rest;
      }
      fitTable(o, fonts);
      if (!breaks.length) continue;
      wanted.set(o.id, breaks.length);
      // Pages de suite : à la suite de la page du tableau (après celles qui existent déjà).
      let have = suitePages(doc, o.id);
      while (have.length < breaks.length) {
        const after = have.at(-1) ?? page;
        const np = insertPage(doc, doc.pages.indexOf(after) + 1, setupOf(page), `${page.name} (suite)`);
        np.continues = o.id;
        if (page.master) np.master = page.master;
        have = suitePages(doc, o.id);
      }
    }
  }
  // Suites en trop (tableau raccourci, supprimé, suite désactivée) : page vide retirée, page remplie libérée.
  const count = new Map<Id, number>();
  for (const p of [...doc.pages]) {
    if (!p.continues) continue;
    const n = (count.get(p.continues) ?? 0) + 1;
    count.set(p.continues, n);
    if (n <= (wanted.get(p.continues) ?? 0)) continue;
    if (p.order.length || contentPages(doc).length <= 1) delete p.continues;
    else doc.pages.splice(doc.pages.indexOf(p), 1);
  }
}

/** Texte de flux : coupures selon la page, puis pages de suite (même mécanisme que les tableaux). */
function flowText(doc: SpecDocument, page: Page, o: SpecObject, fonts: FontSet, wanted: Map<Id, number>): void {
  const was = o.props.breaks !== undefined, anchored = embedsOf(o).length > 0;
  if (!isFlow(o) && !was && !anchored) return;
  if (anchored) {
    // Les repères suivent leurs objets : hauteur à jour, repère retiré si l'objet a disparu.
    const content = syncEmbeds(textContentOf(o), (ref, kind) => {
      const t = doc.objects[ref];
      if (!t || t === o) return undefined;
      if (t.type === "table") fitTable(t, fonts); else if (t.type === "code") fitCode(t, fonts);
      return (kind === SCHEMA ? schemaOf(doc, t) : null)?.box.h ?? t.h;
    });
    if (content !== o.props.content) o.props = { ...o.props, content };
  }
  const on = isFlow(o) && !o.hidden && o.rot === 0 && page.kind === "page";
  const full = layoutTextFull(o, fonts);
  const breaks = on
    ? flowBreaks(full.lines, i => i === 0 ? page.size.h - page.margins[2] - o.y : page.size.h - page.margins[0] - page.margins[2])
    : [];
  if (JSON.stringify(breaks) !== JSON.stringify(o.props.breaks ?? [])) {
    const { breaks: _old, ...rest } = o.props;
    o.props = breaks.length ? { ...rest, breaks } : rest;
  }
  if (isFlow(o) || was || anchored) { const h = Math.round(layoutTextObject(o, fonts).height * 1e4) / 1e4; if (o.h !== h) o.h = h; }
  if (breaks.length) {
    wanted.set(o.id, breaks.length);
    let have = suitePages(doc, o.id);
    while (have.length < breaks.length) {
      const after = have.at(-1) ?? page;
      const np = insertPage(doc, doc.pages.indexOf(after) + 1, setupOf(page), `${page.name} (suite)`);
      np.continues = o.id;
      if (page.master) np.master = page.master;
      have = suitePages(doc, o.id);
    }
  }
  if (!anchored || o.hidden || o.rot !== 0) return;
  // Objets ancrés : posés à l'emplacement de leur repère, sur la page de la partie qui le porte.
  const suites = suitePages(doc, o.id), marks = embedsOf(o), dxOf = new Map(marks.map(e => [e.ref, e.dx ?? 0])), whole = new Set(marks.filter(e => e.kind === SCHEMA).map(e => e.ref));
  for (const ln of full.lines) {
    const t = ln.ref ? doc.objects[ln.ref] : undefined;
    if (!t) continue;
    const part = breaks.filter(b => b[0] <= ln.top + 1e-6).length, target = part ? suites[part - 1] ?? page : page;
    const x = o.x + (dxOf.get(ln.ref!) ?? 0), y = (part ? target.margins[0] : o.y) + ln.top - (part ? breaks[part - 1]![0] : 0);
    const schema = whole.has(t.id) ? schemaOf(doc, t) : null, ids = schema?.ids ?? [t.id];
    if (t.page !== target.id) {
      const from = doc.pages.find(p => p.id === t.page);
      if (from) from.order = from.order.filter(i => !ids.includes(i));
      target.order = [...target.order.filter(i => !ids.includes(i)), ...ids]; // au-dessus du texte
      for (const i of ids) doc.objects[i]!.page = target.id;
    }
    if (schema) {
      if (Math.abs(schema.box.x - x) > 1e-3 || Math.abs(schema.box.y - y) > 1e-3) moveObjects(doc, ids, x - schema.box.x, y - schema.box.y);
      continue;
    }
    if (Math.abs(t.x - x) > 1e-4) t.x = x;
    if (Math.abs(t.y - y) > 1e-4) t.y = y;
  }
}

/** Schéma ancré : les membres du groupe et leur encombrement, fils à part (leur tracé suit). */
function schemaOf(doc: SpecDocument, t: SpecObject): { ids: Id[]; box: { x: number; y: number; w: number; h: number } } | null {
  const ids = t.group ? doc.groups[t.group]?.members.filter(i => doc.objects[i]) : undefined;
  const box = ids && union(ids.map(i => doc.objects[i]!).filter(m => m.type !== "connector").map(boundsOf));
  return ids && box ? { ids, box } : null;
}

const textContentOf = (o: SpecObject): RtDoc => o.props.content as RtDoc;

/** Rang (1, 2…) d'une page de suite parmi celles de l'objet ; 0 si ce n'en est pas une. */
export const suitePageIndex = (doc: SpecDocument, objId: Id, pageId: Id): number => suitePages(doc, objId).findIndex(p => p.id === pageId) + 1;

/** Pages de suite d'un tableau ou d'un texte, dans l'ordre du document. */
const suitePages = (doc: SpecDocument, tableId: Id) => doc.pages.filter(p => p.continues === tableId);

/**
 * Suite de tableau à dessiner sur une page de suite : objet-image (non enregistré, non sélectionnable), en haut de la
 * zone utile, à la même abscisse que le tableau d'origine, lignes d'en-tête répétées.
 */
export function flowObjects(doc: SpecDocument, page: Page): SpecObject[] {
  if (!page.continues || isMaster(page)) return [];
  const o = doc.objects[page.continues];
  if (o && isFlow(o) && !o.hidden) {
    const i = suitePages(doc, o.id).indexOf(page) + 1; // i-ème suite
    if (i < 1 || i > flowBreakList(o).length) return [];
    return [{ ...o, id: `${o.id}~${i}`, page: page.id, y: page.margins[0], rot: 0, locked: true, props: { ...o.props, part: i } }];
  }
  if (o?.type !== "table" || o.hidden) return [];
  const b = tableProps(o).breaks, i = suitePages(doc, o.id).indexOf(page) + 1; // i-ème suite
  if (!b || i < 1 || i > b.length) return [];
  const from = b[i - 1]!, to = b[i] ?? tableProps(o).cells.length;
  return [{ ...o, id: `${o.id}~${i}`, page: page.id, y: page.margins[0], rot: 0, locked: true, props: fragmentProps(o.props, from, to) }];
}

/**
 * Partie de texte de flux dessinée sur une page de suite sous le point (x, y) de cette page : le texte d'origine, le
 * numéro de la partie et l'ordonnée où elle commence dans le texte complet. Null : ailleurs, ou page sans texte de suite.
 */
export function flowPartAt(doc: SpecDocument, pageId: Id, x: number, y: number, fonts: FontSet): { src: SpecObject; part: number; from: number } | null {
  const page = doc.pages.find(p => p.id === pageId);
  const o = page ? flowObjects(doc, page)[0] : undefined;
  if (!page || !o || !isFlow(o)) return null;
  const src = doc.objects[page.continues!]!, part = Number(o.props.part), h = layoutTextObject(o, fonts).height;
  if (x < o.x || x > o.x + o.w || y < o.y || y > o.y + h) return null;
  return { src, part, from: flowBreakList(src)[part - 1]?.[0] ?? 0 };
}

/** Étiquette libre pour une nouvelle légende : « fig1 », « tab2 »… */
export function nextLabel(doc: SpecDocument, kind: CaptionKind): string {
  const prefix = kind === "figure" ? "fig" : kind === "table" ? "tab" : "eq";
  const used = new Set(Object.values(doc.objects).filter(o => o.type === "caption").map(o => captionProps(o).label));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/* ---------- Validation ---------- */

export function validateCaption(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (!["figure", "table", "equation"].includes(p.kind as string)) e.push(`${path}.props.kind : "figure", "table" ou "equation" attendu`);
  if (typeof p.text !== "string") e.push(`${path}.props.text : texte attendu`);
  if (typeof p.label !== "string" || !/^[\w.-]+$/.test(p.label)) e.push(`${path}.props.label : étiquette [a-z0-9_.-] attendue`);
  if (p.number !== undefined && !Number.isInteger(p.number)) e.push(`${path}.props.number : entier attendu`);
  return e;
}

export function validateToc(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (!["headings", "figures", "tables"].includes(p.kind as string)) e.push(`${path}.props.kind : "headings", "figures" ou "tables" attendu`);
  if (!Array.isArray(p.entries)) e.push(`${path}.props.entries : liste attendue`);
  if (p.depth !== undefined && ![1, 2, 3].includes(p.depth as number)) e.push(`${path}.props.depth : 1, 2 ou 3 attendu`);
  if (p.numbered !== undefined && typeof p.numbered !== "boolean") e.push(`${path}.props.numbered : booléen attendu`);
  return e;
}
