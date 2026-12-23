import type { Command, EditorState, Transaction } from "prosemirror-state";
import type { MarkType } from "prosemirror-model";
import { BLOCK_STYLES } from "../../core/text/styles.ts";
import { schema } from "./schema.ts";

/**
 * Effets de texte appliqués aux MOTS choisis, jamais au reste de leur ligne : aspect (titre 1 à 4 ou paragraphe), corps,
 * couleur, surlignage. Un effet qui rend aux mots l'allure de leur ligne ôte sa marque au lieu d'en ajouter une.
 */

const N = schema.nodes, M = schema.marks;

/** Mots choisis dans une ligne de texte. `own` : aspect de cette ligne (0 : paragraphe). */
interface Run { from: number; to: number; own: number; whole: boolean }

/** Partie choisie de chaque ligne touchée (hors blocs de code, et lignes dont rien n'est choisi). */
export function runs(state: EditorState): Run[] {
  const { from, to } = state.selection, out: Run[] = [];
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (!n.isTextblock) return true;
    const start = pos + 1, end = start + n.content.size, a = Math.max(from, start), b = Math.min(to, end);
    if (b > a && n.type.allowsMarkType(M.title!)) out.push({ from: a, to: b, own: n.type === N.heading ? (n.attrs.level as number) : 0, whole: a === start && b === end });
    return false;
  });
  return out;
}

/** Une ligne au moins n'est choisie qu'en partie : l'effet ne touche que les mots. */
export const partial = (state: EditorState): boolean => runs(state).some(r => !r.whole);

/** Valeur commune à tous les mots choisis, ou null. */
function common<T>(state: EditorState, of: (marks: readonly { type: MarkType; attrs: Record<string, unknown> }[], own: number) => T): T | null {
  const seen = new Set<T>();
  for (const r of runs(state)) state.doc.nodesBetween(r.from, r.to, n => { if (n.isInline) seen.add(of(n.marks, r.own)); });
  return seen.size === 1 ? [...seen][0]! : null;
}

const attr = (marks: readonly { type: MarkType; attrs: Record<string, unknown> }[], type: MarkType, k: string) => marks.find(m => m.type === type)?.attrs[k];

/** Aspect commun des mots choisis : 0 paragraphe, 1 à 4 titre ; null s'ils diffèrent ou ont un corps à eux. */
export const look = (state: EditorState): number | null => common(state, (m, own) => (attr(m, M.size!, "size") ? -1 : (attr(m, M.title!, "level") as number | undefined) ?? own));

/** Donne aux mots choisis l'aspect d'un titre (1 à 4) ou d'un paragraphe (0). */
export const setLook = (level: number): Command => (state, dispatch) => {
  const tr = state.tr;
  for (const r of runs(state)) {
    tr.removeMark(r.from, r.to, M.title!).removeMark(r.from, r.to, M.size!);
    if (level !== r.own) tr.addMark(r.from, r.to, M.title!.create({ level }));
  }
  dispatch?.(tr.scrollIntoView());
  return true;
};

const bodySize = (level: number) => BLOCK_STYLES[level ? (`h${level}` as "h1") : "paragraph"].size;

/** Corps commun des mots choisis (ou au curseur), en points ; null s'ils diffèrent. */
export function wordSize(state: EditorState): number | null {
  const of = (m: readonly { type: MarkType; attrs: Record<string, unknown> }[], own: number) => (attr(m, M.size!, "size") as number | undefined) ?? bodySize((attr(m, M.title!, "level") as number | undefined) ?? own);
  const p = state.selection.$from.parent;
  return state.selection.empty ? of(state.storedMarks ?? state.selection.$from.marks(), p.type === N.heading ? (p.attrs.level as number) : 0) : common(state, of);
}

/** Corps des mots choisis (ou de la frappe à venir), en points. Des mots à l'aspect d'un titre en gardent la graisse. */
export const setSize = (pt: number): Command => (state, dispatch) => {
  const size = Math.max(4, Math.min(96, Math.round(pt * 100) / 100)), tr = state.tr, mark = M.size!.create({ size });
  if (state.selection.empty) {
    if (!state.selection.$from.parent.type.allowsMarkType(M.size!)) return false;
    dispatch?.(tr.addStoredMark(mark));
    return true;
  }
  for (const r of runs(state)) {
    state.doc.nodesBetween(r.from, r.to, (n, pos) => {
      const level = attr(n.marks, M.title!, "level") as number | undefined;
      if (n.isInline && level) tr.addMark(Math.max(pos, r.from), Math.min(pos + n.nodeSize, r.to), M.strong!.create());
    });
    tr.removeMark(r.from, r.to, M.title!).removeMark(r.from, r.to, M.size!);
    if (Math.abs(size - bodySize(r.own)) > 0.05) tr.addMark(r.from, r.to, mark);
  }
  dispatch?.(tr);
  return true;
};

const SIZES = [6, 7, 8, 9, 10.5, 12, 14, 16, 18, 21, 24, 28, 32, 36, 42, 48, 60, 72, 96];

/** Corps suivant ou précédent ; des mots de corps différents partent du plus grand. `k` : grossissement du texte (corps lus à l'écran). */
export const stepSize = (dir: 1 | -1, k = 1): Command => (state, dispatch) => {
  let cur = wordSize(state) ?? 0;
  if (!cur) for (const r of runs(state)) state.doc.nodesBetween(r.from, r.to, n => {
    if (n.isInline) cur = Math.max(cur, (attr(n.marks, M.size!, "size") as number | undefined) ?? bodySize((attr(n.marks, M.title!, "level") as number | undefined) ?? r.own));
  });
  cur *= k;
  const next = dir > 0 ? SIZES.find(s => s > cur + 0.1) : [...SIZES].reverse().find(s => s < cur - 0.1);
  return next !== undefined && cur > 0 && setSize(next / k)(state, dispatch);
};

/** Marque de couleur (texte ou surlignage) sur les mots choisis ou la frappe à venir ; `mark` null : l'ôter. */
const paint = (type: MarkType, attrs: Record<string, unknown> | null): Command => (state, dispatch) => {
  const tr = state.tr;
  if (state.selection.empty) {
    if (!state.selection.$from.parent.type.allowsMarkType(type)) return false;
    dispatch?.(attrs ? tr.addStoredMark(type.create(attrs)) : tr.removeStoredMark(type));
    return true;
  }
  for (const r of runs(state)) {
    tr.removeMark(r.from, r.to, type);
    if (attrs) tr.addMark(r.from, r.to, type.create(attrs));
  }
  dispatch?.(tr);
  return true;
};

export const setColor = (color: string | null): Command => paint(M.color!, color ? { color } : null);
/** Surlignage : une couleur, "" pour le jaune ordinaire, null pour l'ôter. */
export const setHighlight = (color: string | null): Command => paint(M.highlight!, color === null ? null : { color: color || null });

/** Ôte toute mise en forme des mots choisis (les liens restent). */
export const clearFormat: Command = (state, dispatch) => {
  const tr: Transaction = state.tr;
  if (state.selection.empty) tr.setStoredMarks([]);
  else for (const r of runs(state)) for (const m of Object.values(M)) if (m !== M.link) tr.removeMark(r.from, r.to, m);
  dispatch?.(tr);
  return true;
};
