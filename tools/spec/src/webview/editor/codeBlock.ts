import { Plugin, TextSelection, type Command, type EditorState } from "prosemirror-state";
import { setBlockType } from "prosemirror-commands";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { Node as PMNode } from "prosemirror-model";
import { codeGrid, codeLanguage, gutterX, textCode, tokenStyle, tokens, WRAP_INDENT, type CodeProps } from "../../core/code/code.ts";
import { formatter } from "../../core/code/format.ts";
import { newlineEdit, tabEdit, tabWidth, toNextStop, type TextEdit } from "../../core/code/indent.ts";
import type { FontSet } from "../../core/text/fonts.ts";
import type { RtDoc } from "../../core/text/richtext.ts";
import { CALLOUT_BOX, LIST } from "../../core/text/styles.ts";
import { schema } from "./schema.ts";

/**
 * Bloc de code dans un texte : mêmes réglages, même coloration, mêmes numéros, mêmes coupures et mêmes touches que
 * l'objet « code ». Tout ce qui n'est pas le code lui-même (couleurs, numéros, coupures) est de la décoration.
 */

const N = schema.nodes;
export type CodePatch = Partial<Pick<CodeProps, "language" | "lineNumbers" | "autoFormat" | "size">>;

/* ---------- Affichage ---------- */

/** Positions, dans une ligne du source, où sa suite passe à la ligne affichée suivante. */
export function wrapAt(line: string, cols: number, tab: number): number[] {
  const out: number[] = [];
  let col = 0;
  for (let i = 0; i < line.length; i++) {
    if (col >= cols) { out.push(i); col = WRAP_INDENT; }
    col += line[i] === "\t" ? toNextStop(col, tab).length : 1;
  }
  return out;
}

const number = (n: number) => () => { const s = document.createElement("span"); s.className = "code-no"; s.dataset.n = String(n); return s; };
const wrap = () => { const s = document.createElement("span"); s.textContent = "\n" + " ".repeat(WRAP_INDENT); return s; };

function decorate(doc: PMNode, width: number, fonts: FontSet): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((n, pos) => {
    if (n.type !== N.code_block) return !n.isTextblock;
    // Largeur du bloc : celle du texte, moins les retraits des listes et du bloc de cours qui le contiennent.
    const $p = doc.resolve(pos);
    let w = width;
    for (let d = $p.depth; d > 0; d--) w -= $p.node(d).type === N.list_item ? LIST.indent : $p.node(d).type === N.callout ? CALLOUT_BOX.bar + 2 * CALLOUT_BOX.padX : 0;
    const p = textCode(n.attrs, n.textContent), g = codeGrid(p, w, fonts), tab = tabWidth(p.language);
    if (g.gutter) out.push(Decoration.node(pos, pos + n.nodeSize, { class: "numbered", style: `--gutter:${g.gutter}mm;--gx:${gutterX(g)}mm` }));
    let at = pos + 1;
    for (const t of tokens(p.source, p.language)) {
      if (t.type) out.push(Decoration.inline(at, at + t.text.length, { style: tokenStyle(t.type) }));
      at += t.text.length;
    }
    at = pos + 1;
    p.source.split("\n").forEach((line, i) => {
      if (g.gutter) out.push(Decoration.widget(at, number(i + 1), { side: -2, key: `n${i + 1}`, ignoreSelection: true }));
      for (const x of wrapAt(line, g.cols, tab)) out.push(Decoration.widget(at + x, wrap, { side: -1, key: "wrap", ignoreSelection: true }));
      at += line.length + 1;
    });
    return false;
  });
  return DecorationSet.create(doc, out);
}

export function codeBlocks(width: number, fonts: FontSet): Plugin {
  const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
    state: {
      init: (_c, s) => decorate(s.doc, width, fonts),
      apply: (tr, old) => (tr.docChanged ? decorate(tr.doc, width, fonts) : old)
    },
    props: { decorations: s => plugin.getState(s) }
  });
  return plugin;
}

/* ---------- Touches ---------- */

const applyEdit = (edit: (source: string, from: number, to: number, tab: number) => TextEdit): Command => (state, dispatch) => {
  const { $from, $to } = state.selection, n = $from.parent;
  if (n.type !== N.code_block || !$from.sameParent($to)) return false;
  const e = edit(n.textContent, $from.parentOffset, $to.parentOffset, tabWidth(codeLanguage(n.attrs.language))), s = $from.start();
  if (dispatch) {
    const tr = state.tr.insertText(e.text, s + e.from, s + e.to);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, s + e.start, s + e.end)).scrollIntoView());
  }
  return true;
};
/** Tab : taquet suivant (Maj : précédent), comme dans l'objet « code » ; plusieurs lignes avancent ensemble. */
export const codeTab = (back: boolean): Command => applyEdit((s, a, b, tab) => tabEdit(s, a, b, tab, back));
/** Entrée : la nouvelle ligne garde le retrait. */
export const codeEnter: Command = applyEdit((s, a, b) => newlineEdit(s, a, b));

/* ---------- Réglages ---------- */

const KEY = "spec.code";
/** Le prochain bloc reprend le langage et les numéros du dernier réglé. */
let last: CodePatch = { language: "plain", lineNumbers: true };
try { last = { ...last, ...JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}") }; } catch { /* sans stockage : le temps de la session */ }
export function rememberCode(patch: CodePatch): void {
  for (const k of ["language", "lineNumbers"] as const) if (k in patch) last = { ...last, [k]: patch[k] };
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(last)); } catch { /* idem */ }
}

/** Paragraphe ↔ bloc de code. */
export const toggleCode: Command = (state, dispatch) =>
  state.selection.$from.parent.type === N.code_block
    ? setBlockType(N.paragraph!)(state, dispatch)
    : setBlockType(N.code_block!, { language: codeLanguage(last.language), lineNumbers: last.lineNumbers ? true : null })(state, dispatch);

/** Bloc de code qui contient le curseur. */
export const codeAt = (s: EditorState): CodeProps | null => {
  const n = s.selection.$from.parent;
  return n.type === N.code_block ? textCode(n.attrs, n.textContent) : null;
};
export const setCode = (patch: CodePatch): Command => (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.parent.type !== N.code_block) return false;
  if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...$from.parent.attrs, ...patch }));
  return true;
};

type Json = { type?: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string };
/** Applique `fn` à chaque bloc de code d'un texte ; le même objet si rien ne change. */
export function mapCode(doc: RtDoc, fn: (p: CodeProps, block: Json) => Json): RtDoc {
  const walk = (n: Json): Json => {
    if (n.type === "code_block") return fn(textCode(n.attrs, (n.content ?? []).map(t => t.text ?? "").join("")), n);
    if (!n.content) return n;
    const content = n.content.map(walk);
    return content.some((c, i) => c !== n.content![i]) ? { ...n, content } : n;
  };
  return walk(doc as unknown as Json) as unknown as RtDoc;
}
export function codesOf(doc: RtDoc): CodeProps[] {
  const out: CodeProps[] = [];
  mapCode(doc, (p, n) => { out.push(p); return n; });
  return out;
}
/** À la validation, les blocs modifiés sont mis en colonnes (assembleur, C, C++), comme l'objet « code ». */
export function formatCode(doc: RtDoc, before: RtDoc): RtDoc {
  const known = new Set(codesOf(before).map(p => p.source));
  return mapCode(doc, (p, n) => {
    const f = p.autoFormat === false || known.has(p.source) ? undefined : formatter(p.language), text = f?.(p.source);
    return text && text !== p.source ? { ...n, content: [{ type: "text", text }] } : n;
  });
}
