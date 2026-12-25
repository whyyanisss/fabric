import { textScale } from "../../core/text/styles.ts";
import { deleteObjects, newId, type SpecObject } from "../../core/model/index.ts";
import { TEXT_SIZE, layoutTextObject, objectItem, textBoxStyle, textContent } from "../../core/scene/scene.ts";
import { sceneSvg } from "../canvas/render.ts";
import { SCHEMA, embedsOf, flowBreakList, textLead } from "../../core/text/textobject.ts";
import { suitePageIndex } from "../../core/docs/docfields.ts";
import { plainDoc, plainText, type RtDoc } from "../../core/text/index.ts";
import { labelFrame, shapeProps, shapeStyle } from "../../core/shapes/shapes.ts";
import { CELL_SCALE, cellAt, gridSpan, insertRow, layoutTable, setCells, tableProps, tableStyle } from "../../core/tables/tables.ts";
import { openCodeEditor, type CodeEditor } from "../panels/richObjects.ts";
import { inlineTypeset, loadMath, mathReady } from "../services/mathLoader.ts";
import { INLINE_MATH_PT } from "../../core/text/richtext.ts";
import { CSS_FAMILY } from "../../core/text/fonts.ts";
import { codeProps, DEFAULT_CODE_SIZE, type CodeProps } from "../../core/code/code.ts";
import { codesOf, mapCode, rememberCode, type CodePatch } from "../editor/codeBlock.ts";
import type { Files } from "../editor/files.ts";
import { TextEditor, type MathHooks } from "../editor/textEditor.ts";
import { linkChoices } from "./links.ts";
import { insertPhraseInText, insertTableInText } from "./embed.ts";
import { editMath } from "./mathEdit.ts";
import { editTree } from "./treeEdit.ts";
import { spaceAt } from "./space.ts";
import { sendImageFile } from "./images.ts";
import { note } from "./plume.ts";
import { PX_PER_MM } from "../canvas/workspace.ts";
import { render } from "../app/chrome.ts";
import { currentPage, edit, flash, fonts, props, sel, sync, vscode, workspace, ws } from "../app/context.ts";
import { zoom } from "./zoom.ts";

/** Édition de texte : zones de texte, étiquettes, cellules de tableau, code et formules. */

export let editor: TextEditor | null = null;

/** Formules en ligne (`$x^2$`) : composées à `INLINE_MATH_PT` ; MathJax est chargé à la première. */
const mathHooks: MathHooks = {
  ready: () => { const t = inlineTypeset(); return t ? tex => t(tex, false, INLINE_MATH_PT) : null; },
  load: () => loadMath(m => vscode.postMessage(m)).then(() => undefined)
};
export let editingId: string | null = null;

/** Texte ouvert par « / » sur la page nue : il ne sert qu'à taper la commande. */
let slashText: string | null = null;
export const setSlashText = (id: string): void => { slashText = id; };
/** Rien n'y est écrit : ce que « / » pose va sur la page elle-même. Ferme ce texte, et dit où il était. */
export function takeSlashSpot(): { page: string; x: number; y: number; w: number } | null {
  const o = editingId && editingId === slashText ? sync.doc?.objects[editingId] : undefined;
  if (!o || !editor || editor.view.state.doc.childCount > 1 || editor.view.state.doc.firstChild!.content.size) return null;
  const { page, x, y, w } = o;
  slashText = null;
  closeEditor(true);
  return { page, x, y, w };
}

/** Dossiers de cours, lus par Fabric (posés par desktop/boot.ts). */
let courseFiles: Files | null = null;
export const setCourseFiles = (f: Files): void => { courseFiles = f; };
/** Le texte n'a pas changé depuis la fermeture de l'éditeur. */
const same = (a: unknown, b: RtDoc): boolean => JSON.stringify(a) === JSON.stringify(b);


/* ---------- Objets ancrés dans le texte qu'on écrit ---------- */

/** Ce que porte un repère : l'objet, ou tout son groupe pour un schéma. */
function carried(ref: string, kind?: string): SpecObject[] {
  const doc = sync.doc, o = doc?.objects[ref];
  if (!doc || !o) return [];
  return kind === SCHEMA && o.group ? (doc.pages.find(p => p.id === o.page)?.order ?? []).map(i => doc.objects[i]).filter((x): x is SpecObject => x?.group === o.group) : [o];
}
function drawn(ref: string, kind: string): { svg: string; w: number } | null {
  const list = carried(ref, kind), solid = list.filter(o => o.type !== "connector");
  if (!solid.length || !fonts) return null;
  const x = Math.min(...solid.map(o => o.x)), y = Math.min(...solid.map(o => o.y)), w = Math.max(...solid.map(o => o.x + o.w)) - x, h = Math.max(...solid.map(o => o.y + o.h)) - y;
  const items = list.flatMap(o => objectItem(o, fonts!) ?? []);
  return items.length ? { w, svg: `<svg viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="xMinYMin meet">${sceneSvg(items, null)}</svg>` } : null;
}
/** Clic sur un objet ancré : le texte se ferme, l'objet est choisi ; ce qui s'écrit (case, code, formule…) s'ouvre sous le pointeur. */
function openCarried(ref: string, kind: string, u: number, v: number): void {
  closeEditor(true);
  const list = carried(ref, kind), o = sync.doc?.objects[ref];
  if (!o || !fonts || !sync.editable) return;
  sel.select(list.map(x => x.id));
  if (list.length > 1 || o.locked) return;
  if (o.type === "table") {
    const c = cellAt(layoutTable(o, fonts), tableProps(o), u * o.w, v * o.h);
    if (c) openCellEditor(ref, c.r, c.c);
  } else if (o.type === "math" || o.type === "filetree") {
    const at = workspace.toClient(o.page, o.x + u * o.w, o.y + v * o.h);
    (o.type === "math" ? editMath : editTree)(ref, at);
  } else if (o.type === "code") editCode(ref);
}
/** Dessinés dans l'éditeur, ils ne le sont plus sur la page, où leur place date du dernier enregistrement. */
const hiding = document.createElement("style");
document.head.append(hiding);
function hideCarried(id: string | null): void {
  const o = id ? sync.doc?.objects[id] : undefined, ids = o?.type === "text" ? embedsOf(o).flatMap(e => carried(e.ref, e.kind)).map(x => `svg.page .obj[data-id="${CSS.escape(x.id)}"]`) : [];
  hiding.textContent = ids.length ? `${ids.join(",")}{visibility:hidden}` : "";
}

/* ---------- Texte ---------- */

/** Ajoute une zone de texte sous le dernier objet de la page courante, sur toute la largeur utile. */
export function addText(content: RtDoc = plainDoc(), editNow = true, flow = false): void {
  const page = currentPage();
  if (!page || !fonts) return;
  const [mt, mr, , ml] = page.margins;
  const id = newId("o");
  edit(doc => {
    const p = doc.pages.find(x => x.id === page.id)!;
    const bottom = Math.max(mt, ...p.order.map(oid => doc.objects[oid]).filter(o => !!o).map(o => o!.y + o!.h + 4));
    const o: SpecObject = {
      id, page: p.id, type: "text", x: ml, y: bottom, w: Math.max(20, p.size.w - ml - mr), h: 0, rot: 0,
      locked: false, hidden: false, group: null, props: { content, ...(flow ? { flow: true } : {}) }, style: {}
    };
    o.h = layoutTextObject(o, fonts!).height;
    doc.objects[id] = o;
    p.order.push(id);
  });
  sel.select([id]);
  if (editNow) openEditor(id, true);
}

/** `typed` : touche frappée sur la case choisie, qui en remplace le contenu. */
export function openCellEditor(id: string, r: number, c: number, selectAll = false, typed = ""): void {
  closeEditor(true);
  const doc = sync.doc, o = doc?.objects[id];
  if (!doc || !o || o.type !== "table" || !fonts) return;
  if (o.locked) { flash("Verrouillé (Ctrl+L)."); return; }
  const l = layoutTable(o, fonts), p = tableProps(o), st = tableStyle(o);
  const box = l.cells.find(b => b.r === r && b.c === c);
  if (!box) return;
  const wrap = workspace.wrapOf(o.page);
  if (!wrap) return;
  sel.cell = { id, r1: r, c1: c, r2: r, c2: c };
  editingId = id;
  document.body.classList.add("editing-text");
  const cell = p.cells[r]![c]!;
  const write = (json: RtDoc) => sync.update(d => { const x = d.objects[id]!; x.props = setCells(tableProps(x), r, c, r, c, { text: json }) as unknown as Record<string, unknown>; }, true);
  const fill = cell.fill ?? (box.header ? st.headerFill : p.zebra && !box.outside && (r - p.headerRows) % 2 === 1 ? st.zebraFill : "#FFFFFF");
  editor = new TextEditor({
    fonts, onState: () => props.render(), math: mathHooks, links: linkChoices, host: wrap, scale: PX_PER_MM * zoom, x: o.x + box.x + box.padL, y: o.y + box.y,
    w: (box.w - box.padL - box.padR) / (CELL_SCALE * textScale(o)), textScale: CELL_SCALE * textScale(o), content: cell.text,
    valign: { frameH: box.h }, align: box.align, color: box.header ? st.headerText : st.textColor, background: fill, selectAll, cell: box.outside ? "title" : "cell",
    onTab: back => {
      // Cellule suivante dans l'ordre de lecture ; Tab sur la dernière ajoute une ligne (comme un traitement de texte).
      const t = sync.doc?.objects[id];
      if (!t || !fonts) return;
      const order = layoutTable(t, fonts).cells.filter(b => b.outside === box.outside).map(b => [b.r, b.c] as const);
      const i = order.findIndex(([a, b]) => a === r && b === c);
      if (!back && i === order.length - 1) {
        if (box.outside) return;
        const at = gridSpan(tableProps(t))[1];
        sync.update(d => { const x = d.objects[id]!; x.props = insertRow(tableProps(x), at) as unknown as Record<string, unknown>; }, true);
        openCellEditor(id, at, 0, true);
        return;
      }
      const next = order[Math.max(0, Math.min(order.length - 1, i + (back ? -1 : 1)))]!;
      openCellEditor(id, next[0], next[1], true);
    },
    onSave: json => { if (sync.doc?.objects[id]) write(json); },
    onLate: (json, raw) => {
      const t = sync.doc?.objects[id];
      if (t?.type === "table" && same(tableProps(t).cells[r]?.[c]?.text, raw)) write(json);
    },
    onClose: json => {
      editor = null;
      editingId = null;
      document.body.classList.remove("editing-text");
      if (json && sync.doc?.objects[id]) write(json);
      else render();
      ws.focus({ preventScroll: true });
    }
  });
  if (typed) editor.typeOver(typed);
  props.render(); // réglages du code où le curseur vient de se poser
}

/**
 * `at` : édition d'un texte de cours depuis une de ses pages de suite. La surcouche porte le texte entier, calé pour que
 * la partie de cette page reste où elle est dessinée ; le curseur se place sous le pointeur.
 */
export function openEditor(id: string, isNew = false, at?: { pageId: string; clientX: number; clientY: number }, closed?: () => void): HTMLElement | null {
  closeEditor(true);
  const doc = sync.doc, o = doc?.objects[id];
  if (!doc || !o || !fonts) return null;
  const frame = o.type === "shape" ? labelFrame(o) : null;
  if (o.type !== "text" && !frame) return null;
  if (o.locked) { flash("Verrouillé (Ctrl+L)."); return null; }
  editingId = id;
  workspace.refresh();
  const atPage = at ? doc.pages.find(p => p.id === at.pageId) : undefined;
  const wrap = workspace.wrapOf(atPage?.id ?? o.page);
  if (!wrap || !(!at || atPage)) { editingId = null; return null; }
  document.body.classList.add("editing-text");
  // La surcouche tourne autour du centre de l'objet, comme son rendu.
  const pivot = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
  const lk = textScale(o); // étiquette agrandie : l'éditeur reproduit la mise en page
  const place = frame
    ? {
      x: o.x + frame.x, y: o.y + frame.y, w: frame.w / lk, textScale: lk, content: shapeProps(o).label ?? plainDoc(),
      valign: frame.valign === "middle" ? { frameH: frame.h } : undefined,
      align: frame.align === "center" ? "center" as const : "left" as const, color: shapeStyle(o).textColor
    }
    : (() => {
      // Zone de texte : corps, police et couleur propres (J15) ; l'éditeur reproduit la mise en page réduite / agrandie.
      const st = textBoxStyle(o), k = (st.textSize ?? TEXT_SIZE) / TEXT_SIZE;
      const y = atPage ? atPage.margins[0] - (flowBreakList(o)[suitePageIndex(doc, o.id, atPage.id) - 1]?.[0] ?? 0) : o.y;
      return { x: o.x, y, w: o.w / k, textScale: k, content: textContent(o), color: st.textColor ?? undefined, family: st.font ? CSS_FAMILY[st.font] : undefined, lead: textLead(o), background: "transparent" /* la page (ou la couverture) reste visible dessous */ };
    })();
  const write = (json: RtDoc) => sync.update(d => {
    const t = d.objects[id];
    if (t?.type === "shape") {
      const { label: _old, ...rest } = t.props;
      t.props = plainText(json).trim() ? { ...rest, label: json } : rest; // étiquette vide : supprimée
    } else if (t) {
      t.props = { ...t.props, content: json };
      t.h = layoutTextObject(t, fonts!).height;
    }
  }, true);
  editor = new TextEditor({
    fonts, onState: () => { note(); props.render(); }, math: mathHooks, drawn, onEmbed: openCarried, ...(o.type === "text" ? { files: courseFiles } : {}), onTable: () => insertTableInText(), links: linkChoices, ...(o.type === "text" ? { onPhrase: p => insertPhraseInText(p) } : {}), onImage: f => void sendImageFile(f, { pageId: o.page, x: o.x, y: o.y, text: o.id }), host: wrap, scale: PX_PER_MM * zoom, rot: o.rot, pivot, ...place,
    onSpace: (dir, clientY) => { const pageId = atPage?.id ?? o.page; spaceAt(pageId, workspace.toPage(pageId, 0, clientY).y, dir); },
    onSave: json => { if (sync.doc?.objects[id]) { write(json); hideCarried(id); } },
    onLate: (json, raw) => {
      const t = sync.doc?.objects[id];
      if (t && same(t.type === "shape" ? shapeProps(t).label : textContent(t), raw)) write(json);
    },
    onClose: json => {
      editor = null;
      editingId = null;
      document.body.classList.remove("editing-text");
      hideCarried(null);
      const cur = sync.doc?.objects[id];
      if (cur && cur.type !== "shape" && isNew && !plainText(json ?? textContent(cur)).trim()) sync.update(d => deleteObjects(d, [id]), true);
      else if (cur && json) write(json);
      else render();
      ws.focus({ preventScroll: true });
      closed?.();
    }
  });
  hideCarried(id);
  if (at) editor.placeCaretAt(at.clientX, at.clientY);
  props.render();
  return editor.view.dom as HTMLElement;
}

/** Couleur ou corps réglé dans le panneau pendant qu'on écrit : vaut pour les mots choisis, s'il y en a. */
export function formatWords(patch: Record<string, unknown>): boolean {
  if (!editor) return false;
  if ("textColor" in patch) return editor.formatWords({ color: patch.textColor as string | null });
  if ("textSize" in patch) return editor.formatWords({ size: (patch.textSize as number | null) ?? TEXT_SIZE });
  return false;
}

export function closeEditor(commit: boolean): void {
  editor?.close(commit);
}

/* ---------- Code et formules ---------- */

export let codeEditor: CodeEditor | null = null;

export function editCode(id: string): void {
  const o = sync.doc?.objects[id], wrap = o ? workspace.wrapOf(o.page) : null;
  if (!o || !wrap || o.type !== "code" || !sync.editable) return;
  if (o.locked) { flash("Verrouillé (Ctrl+L)."); return; }
  codeEditor?.close(true);
  codeEditor = openCodeEditor(wrap, o, PX_PER_MM * zoom,
    source => edit(d => { const x = d.objects[id]; if (x) x.props = { ...x.props, source }; }),
    () => { codeEditor = null; ws.focus({ preventScroll: true }); });
}

/** Texte riche d'un objet (zone de texte, étiquette) et grossissement de son corps. */
const richOf = (o: SpecObject): { doc: RtDoc; k: number } | null =>
  o.type === "text" ? { doc: textContent(o), k: (textBoxStyle(o).textSize ?? TEXT_SIZE) / TEXT_SIZE }
    : o.type === "shape" && shapeProps(o).label ? { doc: shapeProps(o).label!, k: textScale(o) } : null;

/** Blocs de code réglés par le panneau : l'objet choisi, le bloc du curseur, ou tous ceux du texte choisi. */
export function shownCodes(): CodeProps[] {
  if (editor) { const c = editor.code(); return c ? [c] : []; }
  const o = sel.ids.length === 1 ? sync.doc?.objects[sel.ids[0]!] : undefined;
  if (o?.type === "code") return [codeProps(o)];
  const t = o && richOf(o);
  return t ? codesOf(t.doc).map(p => ({ ...p, size: Math.round((p.size ?? DEFAULT_CODE_SIZE) * t.k * 10) / 10 })) : [];
}

/** Code : remis en page ; formule : recomposée (erreur TeX signalée, ancienne formule gardée). */
export function richEdit(kind: "code" | "math", patch: Record<string, unknown>, step?: string, ids: string[] = sel.ids): void {
  // Formule : MathJax d'abord (chargé à la demande), puis la modification, sur les objets choisis au départ.
  if (kind === "math" && !mathReady()) { void loadMath(m => vscode.postMessage(m)).then(() => richEdit(kind, patch, step, ids)).catch(e => flash(String((e as Error).message))); return; }
  if (kind === "code" && editor) { editor.setCode(patch as CodePatch); return; }
  const retypeset = mathReady();
  edit(d => {
    for (const id of ids) {
      const o = d.objects[id], t = kind === "code" && o ? richOf(o) : null;
      if (o && t) {
        rememberCode(patch as CodePatch);
        const doc = mapCode(t.doc, (_p, n) => ({ ...n, attrs: { ...n.attrs, ...patch, ...(patch.size ? { size: (patch.size as number) / t.k } : {}) } }));
        o.props = { ...o.props, [o.type === "text" ? "content" : "label"]: doc };
        if (o.type === "text") o.h = layoutTextObject(o, fonts!).height;
        continue;
      }
      if (!o || o.type !== kind) continue;
      o.props = { ...o.props, ...patch };
      if (kind === "math" && retypeset) { retypeset(o); const err = (o.props as { error?: string }).error; if (err && !step) flash(`Formule : ${err}`); }
    }
  }, step);
}
