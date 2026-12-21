import { EditorState, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { DOMSerializer, Node as PMNode, type MarkType, type NodeType } from "prosemirror-model";
import { keymap } from "prosemirror-keymap";
import { Plugin } from "prosemirror-state";
import { history, undo, redo } from "prosemirror-history";
import { baseKeymap, chainCommands, exitCode, lift, setBlockType, toggleMark, wrapIn } from "prosemirror-commands";
import { slashMenu, type SlashItem } from "./slash.ts";
import { CALLOUT_STYLE } from "../../core/text/styles.ts";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { schema } from "./schema.ts";
import { TAB } from "../../core/text/styles.ts";
import { expandTabs, toNextStop } from "../../core/code/indent.ts";
import type { Align, RtDoc, RtMathRender } from "../../core/text/richtext.ts";

/**
 * Surcouche d'édition du texte riche. Elle n'existe QUE pendant l'édition (double-clic) ; le reste du temps le
 * texte est dessiné par le moteur SPEC. Elle utilise les mêmes polices et le CSS généré depuis les mêmes styles
 * (`editorCss`) : les retours à la ligne coïncident avec ceux du moteur (mesuré par `compareBreaks`).
 */

const N = schema.nodes, M = schema.marks;

/** Composition des formules en ligne (MathJax est chargé à la première : `load`). */
export interface MathHooks {
  /** Composeur si MathJax est déjà chargé, sinon null. */
  ready(): ((tex: string) => RtMathRender) | null;
  load(): Promise<void>;
}

export interface TextEditorOptions {
  math?: MathHooks;
  /** Conteneur positionné (la feuille de la page) dans lequel la surcouche est placée. */
  host: HTMLElement;
  /** Position et largeur de la zone de texte, en mm. */
  x: number;
  y: number;
  w: number;
  /** px par mm à l'écran (zoom compris). */
  scale: number;
  content: RtDoc;
  /** Rotation (degrés) autour d'un pivot (mm, repère de la page) : centre de l'objet tourné. */
  rot?: number;
  pivot?: { x: number; y: number };
  /** Étiquette centrée verticalement dans un cadre de cette hauteur (mm). */
  valign?: { frameH: number };
  /** Alignement par défaut des paragraphes et couleur du texte (étiquettes de formes). */
  align?: "left" | "center" | "right";
  color?: string | null;
  /** Corps réduit (cellules de tableau : 9 pt / 10,5 pt) : la largeur `w` est celle AVANT réduction. */
  textScale?: number;
  /** Police CSS du texte courant (zone de texte en police supplémentaire, J15). */
  family?: string;
  /** Fond de la surcouche (cellule d'en-tête foncée, cellule colorée). */
  background?: string;
  /** Tab / Maj+Tab : valider puis passer à la cellule suivante / précédente (tableaux). */
  onTab?(back: boolean): void;
  /** Commande « / » ▸ Tableau : le tableau est ancré dans le texte en cours d'édition. */
  onTable?(): void;
  /** Image collée dans le texte (Ctrl+V d'une capture d'écran). */
  onImage?(file: File): void;
  /** Tout le contenu sélectionné à l'ouverture (cellule atteinte par Tab : la frappe le remplace). */
  selectAll?: boolean;
  /** Validation : `null` si rien n'a changé (depuis le dernier `onSave`). */
  onClose(content: RtDoc | null): void;
  /** Contenu à écrire sans fermer : le fichier est enregistré pendant la saisie. */
  onSave(content: RtDoc): void;
}

export class TextEditor {
  readonly view: EditorView;
  private readonly root: HTMLElement;
  /** Conteneur tourné (pivot au centre de l'objet) qui porte la surcouche et la barre de format. */
  private readonly frame: HTMLElement;
  private readonly opts: TextEditorOptions;
  private readonly bar: HTMLElement;
  /** Dernier contenu écrit dans le document. */
  private written: string;
  private closed = false;

  constructor(o: TextEditorOptions) {
    this.opts = o;
    // Tout est placé relativement au pivot, lui-même tourné : la surcouche épouse un objet tourné.
    const pv = o.pivot ?? { x: o.x, y: o.y };
    this.frame = document.createElement("div");
    this.frame.className = "spec-edit-frame";
    this.frame.style.cssText = `left:${pv.x * o.scale}px;top:${pv.y * o.scale}px${o.rot ? `;transform:rotate(${o.rot}deg)` : ""}`;
    this.root = document.createElement("div");
    this.root.className = `spec-edit${o.align ? " label" : ""}${o.align === "center" ? " align-center" : o.align === "right" ? " align-right" : ""}`;
    const z = (o.scale / PX_PER_MM) * (o.textScale ?? 1);
    this.root.style.cssText = `left:${(o.x - pv.x) * o.scale}px;top:${(o.y - pv.y) * o.scale}px;width:${o.w}mm;transform:scale(${z});--z:${z};--tk:${o.textScale ?? 1}${o.color ? `;--label-color:${o.color}` : ""}${o.background ? `;background:${o.background}` : ""}${o.family ? `;--spec-sans:"${o.family}"` : ""}`;
    this.bar = toolbar();
    // La barre de format reste horizontale : elle est placée hors du cadre tourné, au-dessus de la surcouche.
    this.frame.append(this.root);
    o.host.append(this.frame, this.bar);

    const doc = docFromJSON(o.content);
    this.written = JSON.stringify(doc.toJSON());
    this.view = new EditorView(this.root, {
      state: EditorState.create({ doc, plugins: [history(), markdownRules(o.math), pasteImages(o.onImage), slashMenu(slashItems(o)), keymap(editorKeys(() => this.close(true), o.onTab ? back => { this.close(true); o.onTab!(back); } : undefined)), keymap(baseKeymap)] }),
      attributes: { class: "spec-rt", spellcheck: "false" },
      dispatchTransaction: (tr: Transaction) => {
        this.view.updateState(this.view.state.apply(tr));
        this.refreshBar();
        this.place();
      }
    });
    if (o.color) this.view.dom.classList.add("label-color");
    this.place();
    this.bar.addEventListener("mousedown", e => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-cmd]");
      e.preventDefault(); // garde le focus et la sélection dans l'éditeur
      if (btn) this.run(btn.dataset.cmd!);
    });
    this.view.focus();
    const d0 = this.view.state.doc;
    this.view.dispatch(this.view.state.tr.setSelection(o.selectAll ? TextSelection.between(d0.resolve(0), d0.resolve(d0.content.size)) : TextSelection.atEnd(d0)));
  }

  /** Repère d'un objet ancré (tableau) après le bloc du curseur ; un paragraphe vide suit s'il est dernier. */
  insertEmbed(ref: string, h: number, kind = "", dx = 0): void {
    const { state } = this.view, at = state.selection.$from.depth ? state.selection.$from.after(1) : state.selection.from;
    const nodes = [N.embed!.create({ ref, h, kind, dx }), ...(at >= state.doc.content.size ? [N.paragraph!.create()] : [])];
    this.view.dispatch(state.tr.insert(at, nodes).scrollIntoView());
    this.view.focus();
  }

  /** Curseur sous un point de l'écran (clic dans une page de suite). */
  placeCaretAt(clientX: number, clientY: number): void {
    const at = this.view.posAtCoords({ left: clientX, top: clientY });
    if (at) this.view.dispatch(this.view.state.tr.setSelection(TextSelection.near(this.view.state.doc.resolve(at.pos))));
  }

  contains(el: EventTarget | null): boolean {
    return el instanceof Node && (this.frame.contains(el) || this.bar.contains(el));
  }

  /** Étiquette centrée verticalement : la surcouche suit la hauteur du texte saisi, comme le rendu. */
  private place(): void {
    const o = this.opts;
    if (o.valign) {
      const hMm = (this.root.offsetHeight / PX_PER_MM) * (o.textScale ?? 1);
      const pv = o.pivot ?? { x: o.x, y: o.y };
      const top = o.y + (o.valign.frameH - hMm) / 2;
      this.root.style.top = `${(top - pv.y) * o.scale}px`;
    }
    this.placeBar();
  }

  /** Barre de format au coin supérieur gauche de l'encombrement (à l'écran) de la surcouche, tournée ou non. */
  private placeBar(): void {
    const h = this.opts.host.getBoundingClientRect(), r = this.root.getBoundingClientRect();
    this.bar.style.left = `${r.left - h.left}px`;
    this.bar.style.top = `${r.top - h.top}px`;
  }

  /** Écrit la saisie en cours dans le document, sans fermer. */
  save(): void {
    const json = this.view.state.doc.toJSON() as RtDoc, s = JSON.stringify(json);
    if (s === this.written) return;
    this.written = s;
    this.opts.onSave(json);
  }

  /** Ferme la surcouche ; `commit` : renvoie le contenu s'il a changé. */
  close(commit = true): boolean {
    if (this.closed) return true;
    this.closed = true;
    const json = this.view.state.doc.toJSON() as RtDoc;
    const changed = JSON.stringify(json) !== this.written;
    this.view.destroy();
    this.frame.remove();
    this.bar.remove();
    this.opts.onClose(commit && changed ? json : null);
    return true;
  }

  private run(cmd: string): void {
    const c = COMMANDS[cmd];
    if (c) c(this.view.state, this.view.dispatch, this.view);
    this.view.focus();
  }

  private refreshBar(): void {
    const { state } = this.view;
    this.bar.querySelectorAll<HTMLElement>("[data-cmd]").forEach(b => {
      const cmd = b.dataset.cmd!;
      // Alignement : un paragraphe sans alignement explicite suit celui du contexte (étiquette : centré).
      const active = ["left", "center", "right", "justify"].includes(cmd)
        ? (state.selection.$from.parent.attrs.align ?? this.opts.align ?? "left") === cmd
        : ACTIVE[cmd]?.(state) ?? false;
      b.classList.toggle("on", active);
    });
  }
}

/* ---------- Commandes ---------- */

const markActive = (type: MarkType) => (s: EditorState) => {
  const { from, $from, to, empty } = s.selection;
  return empty ? !!type.isInSet(s.storedMarks || $from.marks()) : s.doc.rangeHasMark(from, to, type);
};
const blockActive = (type: NodeType, attrs: Record<string, unknown> = {}) => (s: EditorState) => {
  const p = s.selection.$from.parent;
  return p.type === type && Object.entries(attrs).every(([k, v]) => p.attrs[k] === v);
};
const inList = (type: NodeType) => (s: EditorState) => {
  const $f = s.selection.$from;
  for (let d = $f.depth; d > 0; d--) if ($f.node(d).type === N.bullet_list || $f.node(d).type === N.ordered_list) return $f.node(d).type === type;
  return false;
};

/** Bascule liste : entre dans la liste, ou en sort si on y est déjà, ou change de type de liste. */
const toggleList = (type: NodeType): Command => (state, dispatch) => {
  if (inList(type)(state)) return liftListItem(N.list_item!)(state, dispatch);
  const other = type === N.bullet_list ? N.ordered_list! : N.bullet_list!;
  if (inList(other)(state)) {
    const $f = state.selection.$from;
    for (let d = $f.depth; d > 0; d--) {
      if ($f.node(d).type === other) {
        if (dispatch) dispatch(state.tr.setNodeMarkup($f.before(d), type));
        return true;
      }
    }
  }
  return wrapInList(type)(state, dispatch);
};

const setAlign = (align: Align): Command => (state, dispatch) => {
  const { from, to } = state.selection;
  const tr = state.tr;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === N.paragraph || node.type === N.heading) tr.setNodeMarkup(pos, undefined, { ...node.attrs, align });
  });
  if (!tr.docChanged) return false;
  if (dispatch) dispatch(tr);
  return true;
};

const toggleBlock = (type: NodeType, attrs: Record<string, unknown> = {}): Command => (state, dispatch) =>
  blockActive(type, attrs)(state) ? setBlockType(N.paragraph!)(state, dispatch) : setBlockType(type, attrs)(state, dispatch);

const insertTab: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type !== N.code_block) return false;
  const { $from } = state.selection, line = $from.parent.textContent.slice(0, $from.parentOffset).split("\n").pop()!;
  if (dispatch) dispatch(state.tr.insertText(toNextStop(expandTabs(line, TAB.length).length, TAB.length)));
  return true;
};

/** Tab juste après « -> » : une flèche. Pas dans le code, où « -> » veut dire autre chose. Ctrl+Z rend « -> ». */
const arrowTab: Command = (state, dispatch) => {
  const { $from, empty } = state.selection, at = $from.parentOffset;
  if (!empty || $from.parent.type === N.code_block || M.code!.isInSet(state.storedMarks ?? $from.marks())) return false;
  if ($from.parent.textBetween(Math.max(0, at - 2), at) !== "->") return false;
  if (dispatch) dispatch(state.tr.insertText("→", $from.pos - 2, $from.pos));
  return true;
};

const hardBreak: Command = chainCommands(exitCode, (state, dispatch) => {
  if (dispatch) dispatch(state.tr.replaceSelectionWith(N.hard_break!.create()).scrollIntoView());
  return true;
});

/** Bloc de cours : l'enveloppe, change son genre s'il en est déjà un, ou l'ôte si c'est le même (bascule). */
const callout = (kind: string): Command => (state, dispatch) => {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type !== N.callout) continue;
    if (n.attrs.kind === kind) return lift(state, dispatch);
    if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(d), undefined, { ...n.attrs, kind }));
    return true;
  }
  return wrapIn(N.callout!, { kind })(state, dispatch);
};

/** Abréviations de `:::genre ` (Définition, Théorème…). */
const CALLOUT_ALIASES: Record<string, string> = {
  def: "definition", definition: "definition", thm: "theorem", theoreme: "theorem", theorem: "theorem", prop: "property", propriete: "property",
  property: "property", ex: "example", exemple: "example", example: "example", rem: "remark", remarque: "remark", remark: "remark",
  key: "key", retenir: "key", exo: "exercise", exercice: "exercise", exercise: "exercise"
};

/**
 * Raccourcis Markdown à la frappe. Blocs (au début d'un paragraphe, déclenchés par l'espace) : `# `, `## `, `### `,
 * `- `, `* `, `1. `, et ``` (3 apostrophes inverses). En ligne (déclenchés par le caractère fermant) : `**gras**`,
 * `*italique*`, `` `code` ``, `~~barré~~`, `==surligné==`. Rien dans un bloc de code ni sous une marque de code ;
 * Ctrl+Z défait la transformation et rend le texte tapé.
 */
const INLINE_RULES: { re: RegExp; open: number; mark: () => MarkType; close: string }[] = [
  { re: /\*\*([^*\s](?:[^*]*[^*\s])?)\*$/, open: 2, mark: () => M.strong!, close: "*" },
  { re: /(?:^|[^*])\*([^*\s](?:[^*]*[^*\s])?)$/, open: 1, mark: () => M.em!, close: "*" },
  { re: /`([^`]+)$/, open: 1, mark: () => M.code!, close: "`" },
  { re: /~~([^~\s](?:[^~]*[^~\s])?)~$/, open: 2, mark: () => M.strike!, close: "~" },
  { re: /==([^=\s](?:[^=]*[^=\s])?)=$/, open: 2, mark: () => M.highlight!, close: "=" }
];

/** `$x^2$` à la frappe : la formule est composée et remplace son code (MathJax se charge à la première, le code est alors remplacé à l'arrivée). */
function typesetInline(view: EditorView, start: number, end: number, tex: string, math: MathHooks): boolean {
  const ts = math.ready();
  if (!ts) {
    // Pas encore chargé : le `$` fermant est tapé normalement ; la formule remplace son code une fois MathJax prêt.
    void math.load().then(() => {
      const t = math.ready();
      if (!t || (view as { isDestroyed?: boolean }).isDestroyed) return;
      const to = start + tex.length + 2;
      if (to <= view.state.doc.content.size && view.state.doc.textBetween(start, to, undefined, "\0") === `$${tex}$`) typesetInline(view, start, to, tex, math);
    }).catch(() => { /* chargement impossible : le code reste du texte */ });
    return false;
  }
  let render: RtMathRender;
  try { render = ts(tex); } catch { return false; } // TeX invalide : le texte reste tel quel
  const $s = view.state.doc.resolve(start);
  view.dispatch(view.state.tr.replaceWith(start, end, N.math!.create({ tex, render }, undefined, view.state.storedMarks ?? $s.marks())));
  return true;
}

/** Retour arrière juste après une formule : elle redevient son code `$x^2` (sans `$` fermant), à retaper pour la recomposer. */
const mathToText: Command = (state, dispatch) => {
  const { $from, empty } = state.selection, before = $from.nodeBefore;
  if (!empty || before?.type !== N.math) return false;
  if (dispatch) dispatch(state.tr.replaceWith($from.pos - 1, $from.pos, schema.text(`$${before.attrs.tex as string}`)));
  return true;
};

export function markdownRules(math?: MathHooks): Plugin {
  return new Plugin({
    props: {
      // Clic sur la case d'un élément de tâche : la coche ou la décoche.
      handleClick(view, pos, event) {
        const li = (event.target as HTMLElement).closest?.("li[data-task]") as HTMLElement | null;
        if (!li || event.clientX >= li.getBoundingClientRect().left) return false;
        const $p = view.state.doc.resolve(pos);
        for (let d = $p.depth; d > 0; d--) if ($p.node(d).type === N.list_item && typeof $p.node(d).attrs.checked === "boolean") {
          view.dispatch(view.state.tr.setNodeMarkup($p.before(d), undefined, { ...$p.node(d).attrs, checked: !$p.node(d).attrs.checked }));
          return true;
        }
        return false;
      },
      handleTextInput(view, from, to, text) {
        const { state } = view, $from = state.doc.resolve(from);
        if (from !== to || text.length !== 1 || $from.parent.type === N.code_block) return false;
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\0");
        const start = from - $from.parentOffset;
        if (text === " " && $from.parent.type === N.paragraph) {
          const heading = /^(#{1,4})$/.exec(before), bullet = /^[-*]$/.test(before), ordered = /^(\d{1,3})\.$/.exec(before);
          const box = /^:::([a-zé]+)$/.exec(before)?.[1], kind = box ? CALLOUT_ALIASES[box.normalize("NFD").replace(/[̀-ͯ]/g, "")] : undefined;
          if (kind) { view.dispatch(state.tr.delete(start, from)); callout(kind)(view.state, view.dispatch); return true; }
          if (heading || bullet || ordered) {
            view.dispatch(state.tr.delete(start, from));
            const cmd = heading ? COMMANDS[`h${heading[1]!.length}`]! : bullet ? COMMANDS.ul! : COMMANDS.ol!;
            cmd(view.state, view.dispatch);
            return true;
          }
        }
        if (text === " " && $from.parent.type === N.paragraph && /^\[[ x]?\]$/.test(before) && $from.node($from.depth - 1).type === N.list_item) {
          const done = before.includes("x"), li = $from.before($from.depth - 1);
          view.dispatch(state.tr.delete(start, from).setNodeMarkup(li, undefined, { ...$from.node($from.depth - 1).attrs, checked: done }));
          return true;
        }
        if (text === "-" && $from.parent.type === N.paragraph && before === "--" && $from.depth === 1) {
          const a = $from.before(), tr = state.tr.replaceWith(a, $from.after(), [N.rule!.create(), N.paragraph!.create()]);
          view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(a + 2))).scrollIntoView());
          return true;
        }
        if (text === ")") {
          const m = /\[([^\]]+)\]\(([^)\s]+)$/.exec(before);
          if (m) {
            const a = from - m[0].length, tr = state.tr.delete(a, from).insert(a, schema.text(m[1]!, [M.link!.create({ href: m[2]! })]));
            view.dispatch(tr.setStoredMarks([]));
            return true;
          }
        }
        if (text === "`" && $from.parent.type === N.paragraph && before === "``") {
          view.dispatch(state.tr.delete(start, from));
          COMMANDS.pre!(view.state, view.dispatch);
          return true;
        }
        if (M.code!.isInSet(state.storedMarks ?? $from.marks())) return false;
        if (text === "$" && math) {
          // Ouvrant suivi d'un non-espace, fermant précédé d'un non-espace : « 5 $ et 6 $ » n'est pas une formule.
          const m = /\$([^$\s](?:[^$]*[^$\s])?)$/.exec(before);
          if (m && !before.endsWith("\\" + m[0]) && typesetInline(view, from - m[1]!.length - 1, from, m[1]!, math)) return true;
        }
        for (const r of INLINE_RULES) {
          if (text !== r.close) continue;
          const m = r.re.exec(before);
          if (!m) continue;
          // Le document contient déjà les ouvrants et `open - 1` fermants ; le dernier fermant est celui qu'on tape.
          const inner = m[1]!, innerEnd = from - (r.open - 1), innerStart = innerEnd - inner.length, tr = state.tr;
          if (r.open > 1) tr.delete(innerEnd, from);
          tr.delete(innerStart - r.open, innerStart);
          tr.addMark(innerStart - r.open, innerStart - r.open + inner.length, r.mark().create());
          tr.removeStoredMark(r.mark());
          view.dispatch(tr);
          return true;
        }
        return false;
      }
    }
  });
}

/** Entrées du menu « / » : blocs, listes, blocs de cours, tableau, formule. */
function slashItems(o: TextEditorOptions): SlashItem[] {
  const cmd = (c: Command) => (v: EditorView) => void c(v.state, v.dispatch);
  return [
    { label: "Titre 1", hint: "#", words: "heading titre h1", run: cmd(COMMANDS.h1!) },
    { label: "Titre 2", hint: "##", words: "heading titre h2", run: cmd(COMMANDS.h2!) },
    { label: "Titre 3", hint: "###", words: "heading titre h3", run: cmd(COMMANDS.h3!) },
    { label: "Liste à puces", hint: "-", words: "liste bullet", run: cmd(COMMANDS.ul!) },
    { label: "Titre 4", hint: "####", words: "heading titre h4", run: cmd(COMMANDS.h4!) },
    { label: "Liste de tâches", hint: "[ ]", words: "cases cocher todo", run: v => { if (!COMMANDS.ul!(v.state, v.dispatch)) return; setTasks(v, false); } },
    { label: "Séparateur", hint: "---", words: "filet ligne rule", run: insertRule },
    { label: "Liste numérotée", hint: "1.", words: "liste ordered", run: cmd(COMMANDS.ol!) },
    { label: "Bloc de code", hint: "```", words: "code pre", run: cmd(COMMANDS.pre!) },
    ...Object.entries(CALLOUT_STYLE).map(([k, s]): SlashItem => ({ label: s.label, hint: `:::${k}`, words: "bloc cours encadre", run: cmd(callout(k)) })),
    ...(o.onTable ? [{ label: "Tableau", hint: "ancré", words: "table grille", run: () => o.onTable!() }] : []),
    { label: "Formule", hint: "$x$", words: "math tex equation", run: v => v.dispatch(v.state.tr.insertText("$")) }
  ];
}

/** Coller une image (capture d'écran) : le fichier part vers l'éditeur de pages, qui l'ancre dans le texte. */
function pasteImages(onImage?: (f: File) => void): Plugin {
  return new Plugin({
    props: {
      handlePaste(_view, event) {
        const f = [...(event.clipboardData?.files ?? [])].find(x => x.type.startsWith("image/"));
        if (!f || !onImage) return false;
        event.preventDefault();
        onImage(f);
        return true;
      }
    }
  });
}

/** Filet à la place du paragraphe vide courant (menu `/`) ; le curseur passe au paragraphe suivant. */
function insertRule(view: EditorView): void {
  const { $from } = view.state.selection;
  if ($from.parent.type !== N.paragraph || $from.parent.content.size || $from.depth !== 1) return;
  const a = $from.before(), tr = view.state.tr.replaceWith(a, $from.after(), [N.rule!.create(), N.paragraph!.create()]);
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(a + 2))).scrollIntoView());
}

/** Entrée dans une liste : un élément de tâche en crée un autre, décoché ; un élément vide sort de la liste. */
const splitItem: Command = (state, dispatch) => {
  const { $from } = state.selection;
  let task = false;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === N.list_item) { task = typeof $from.node(d).attrs.checked === "boolean"; break; }
  return splitListItem(N.list_item!, task && $from.parent.content.size > 0 ? { checked: false } : undefined)(state, dispatch);
};

/** Marque en cases à cocher les éléments de la liste qui contient la sélection (après `taskList`). */
function setTasks(view: EditorView, checked: boolean | null): void {
  const { $from } = view.state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === N.list_item) {
    view.dispatch(view.state.tr.setNodeMarkup($from.before(d), undefined, { ...$from.node(d).attrs, checked }));
    return;
  }
}

const COMMANDS: Record<string, Command> = {
  strong: toggleMark(M.strong!),
  underline: toggleMark(M.underline!),
  strike: toggleMark(M.strike!),
  highlight: toggleMark(M.highlight!),
  sup: toggleMark(M.sup!),
  sub: toggleMark(M.sub!),
  em: toggleMark(M.em!),
  code: toggleMark(M.code!),
  p: setBlockType(N.paragraph!),
  h1: toggleBlock(N.heading!, { level: 1 }),
  h2: toggleBlock(N.heading!, { level: 2 }),
  h3: toggleBlock(N.heading!, { level: 3 }),
  h4: toggleBlock(N.heading!, { level: 4 }),
  pre: toggleBlock(N.code_block!),
  ul: toggleList(N.bullet_list!),
  ol: toggleList(N.ordered_list!),
  left: setAlign("left"),
  center: setAlign("center"),
  right: setAlign("right"),
  justify: setAlign("justify")
};

const alignActive = (a: Align) => (s: EditorState) => (s.selection.$from.parent.attrs.align ?? "left") === a;

const ACTIVE: Record<string, (s: EditorState) => boolean> = {
  strong: markActive(M.strong!),
  underline: markActive(M.underline!),
  strike: markActive(M.strike!),
  highlight: markActive(M.highlight!),
  sup: markActive(M.sup!),
  sub: markActive(M.sub!),
  em: markActive(M.em!),
  code: markActive(M.code!),
  p: blockActive(N.paragraph!),
  h1: blockActive(N.heading!, { level: 1 }),
  h2: blockActive(N.heading!, { level: 2 }),
  h3: blockActive(N.heading!, { level: 3 }),
  h4: blockActive(N.heading!, { level: 4 }),
  pre: blockActive(N.code_block!),
  ul: inList(N.bullet_list!),
  ol: inList(N.ordered_list!),
  left: alignActive("left"),
  center: alignActive("center"),
  right: alignActive("right"),
  justify: alignActive("justify")
};

function editorKeys(close: () => void, tab?: (back: boolean) => void): Record<string, Command> {
  return {
    "Mod-z": undo,
    "Mod-y": redo,
    "Shift-Mod-z": redo,
    Backspace: mathToText,
    "Mod-b": COMMANDS.strong!,
    "Mod-i": COMMANDS.em!,
    "Mod-`": COMMANDS.code!,
    "Mod-u": COMMANDS.underline!,
    "Shift-Mod-x": COMMANDS.strike!,
    "Shift-Mod-h": COMMANDS.highlight!,
    "Mod-.": COMMANDS.sup!,
    "Mod-,": COMMANDS.sub!,
    "Mod-Alt-0": COMMANDS.p!,
    "Mod-Alt-1": COMMANDS.h1!,
    "Mod-Alt-2": COMMANDS.h2!,
    "Mod-Alt-3": COMMANDS.h3!,
    "Mod-Alt-c": COMMANDS.pre!,
    "Shift-Mod-8": COMMANDS.ul!,
    "Shift-Mod-7": COMMANDS.ol!,
    "Shift-Enter": hardBreak,
    Enter: splitItem,
    // Dans une liste, Tab indente ; dans une cellule de tableau (hors liste), il passe à la cellule suivante.
    Tab: chainCommands(arrowTab, sinkListItem(N.list_item!), tab ? () => { tab(false); return true; } : insertTab, () => true),
    "Shift-Tab": chainCommands(liftListItem(N.list_item!), tab ? () => { tab(true); return true; } : () => true),
    Escape: () => { close(); return true; }
  };
}

function toolbar(): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "spec-fmt";
  const b = (cmd: string, label: string, title: string, cls = "") => `<button data-cmd="${cmd}" title="${title}" class="${cls}">${label}</button>`;
  bar.innerHTML = [
    b("strong", "B", "Gras (Ctrl+B)", "b"), b("em", "I", "Italique (Ctrl+I)", "i"), b("code", "&lt;/&gt;", "Code en ligne (Ctrl+`)"),
    b("underline", "U", "Souligné (Ctrl+U)", "u"), b("strike", "S", "Barré (Ctrl+Maj+X)", "s"), b("highlight", "▮", "Surligné (Ctrl+Maj+H)"),
    b("sup", "x²", "Exposant (Ctrl+.)"), b("sub", "x₂", "Indice (Ctrl+,)"),
    `<span class="sep"></span>`,
    b("p", "¶", "Paragraphe (Ctrl+Alt+0)"), b("h1", "H1", "Titre 1 (Ctrl+Alt+1)"), b("h2", "H2", "Titre 2 (Ctrl+Alt+2)"), b("h3", "H3", "Titre 3 (Ctrl+Alt+3)"),
    b("pre", "{ }", "Bloc de code (Ctrl+Alt+C)"),
    `<span class="sep"></span>`,
    b("ul", "•", "Liste à puces (Ctrl+Maj+8)"), b("ol", "1.", "Liste numérotée (Ctrl+Maj+7)"),
    `<span class="sep"></span>`,
    b("left", "⇤", "Aligner à gauche"), b("center", "↔", "Centrer"), b("right", "⇥", "Aligner à droite"), b("justify", "☰", "Justifier"),
    `<span class="sep"></span><span class="hint">Échap : terminer</span>`
  ].join("");
  return bar;
}

/** JSON enregistré → document ProseMirror ; un contenu non conforme au schéma est remplacé par son texte brut. */
export function docFromJSON(json: RtDoc): PMNode {
  try {
    const doc = schema.nodeFromJSON(json);
    doc.check();
    return doc;
  } catch {
    const text = JSON.stringify(json).length ? extractText(json) : "";
    return schema.node("doc", null, [schema.node("paragraph", null, text ? [schema.text(text)] : [])]);
  }
}

function extractText(n: unknown): string {
  if (!n || typeof n !== "object") return "";
  const o = n as { text?: string; content?: unknown[] };
  return (o.text ?? "") + (o.content ?? []).map(extractText).join(o.content && (n as { type?: string }).type === "doc" ? " " : "");
}

/** Rendu DOM identique à celui de l'éditeur, sans éditeur (mesures de comparaison). */
export function renderStatic(json: RtDoc): HTMLElement {
  const el = document.createElement("div");
  el.className = "spec-rt ProseMirror";
  el.append(DOMSerializer.fromSchema(schema).serializeFragment(docFromJSON(json).content));
  // Comme ProseMirror : un bloc de texte vide, ou terminé par un saut forcé, reçoit un <br> final qui rend sa
  // dernière ligne visible (sans lui, le navigateur l'écrase à une hauteur nulle).
  el.querySelectorAll("p,h1,h2,h3,pre > code").forEach(b => {
    const last = b.lastChild;
    if (!last || last.nodeName === "BR" || (last.nodeType === Node.TEXT_NODE && last.textContent!.endsWith("\n"))) {
      const br = document.createElement("br");
      br.className = "ProseMirror-trailingBreak";
      b.append(br);
    }
  });
  return el;
}

export const PX_PER_MM = 96 / 25.4;
