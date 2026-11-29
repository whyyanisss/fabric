import { EditorState, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { DOMSerializer, Node as PMNode, type MarkType, type NodeType } from "prosemirror-model";
import { keymap } from "prosemirror-keymap";
import { history, undo, redo } from "prosemirror-history";
import { baseKeymap, chainCommands, exitCode, setBlockType, toggleMark } from "prosemirror-commands";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { schema } from "./schema.ts";
import { TAB } from "../../core/text/styles.ts";
import type { Align, RtDoc } from "../../core/text/richtext.ts";

/**
 * Surcouche d'édition du texte riche. Elle n'existe QUE pendant l'édition (double-clic) ; le reste du temps le
 * texte est dessiné par le moteur SPEC. Elle utilise les mêmes polices et le CSS généré depuis les mêmes styles
 * (`editorCss`) : les retours à la ligne coïncident avec ceux du moteur (mesuré par `compareBreaks`).
 */

const N = schema.nodes, M = schema.marks;

export interface TextEditorOptions {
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
  /** Tout le contenu sélectionné à l'ouverture (cellule atteinte par Tab : la frappe le remplace). */
  selectAll?: boolean;
  /** Validation : `null` si rien n'a changé. */
  onClose(content: RtDoc | null): void;
}

export class TextEditor {
  readonly view: EditorView;
  private readonly root: HTMLElement;
  /** Conteneur tourné (pivot au centre de l'objet) qui porte la surcouche et la barre de format. */
  private readonly frame: HTMLElement;
  private readonly opts: TextEditorOptions;
  private readonly bar: HTMLElement;
  private readonly initial: string;
  private closed = false;
  private readonly onClose: (c: RtDoc | null) => void;

  constructor(o: TextEditorOptions) {
    this.onClose = o.onClose;
    this.opts = o;
    // Tout est placé relativement au pivot, lui-même tourné : la surcouche épouse un objet tourné.
    const pv = o.pivot ?? { x: o.x, y: o.y };
    this.frame = document.createElement("div");
    this.frame.className = "spec-edit-frame";
    this.frame.style.cssText = `left:${pv.x * o.scale}px;top:${pv.y * o.scale}px${o.rot ? `;transform:rotate(${o.rot}deg)` : ""}`;
    this.root = document.createElement("div");
    this.root.className = `spec-edit${o.align ? " label" : ""}${o.align === "center" ? " align-center" : o.align === "right" ? " align-right" : ""}`;
    const z = (o.scale / PX_PER_MM) * (o.textScale ?? 1);
    this.root.style.cssText = `left:${(o.x - pv.x) * o.scale}px;top:${(o.y - pv.y) * o.scale}px;width:${o.w}mm;transform:scale(${z});--z:${z}${o.color ? `;--label-color:${o.color}` : ""}${o.background ? `;background:${o.background}` : ""}${o.family ? `;--spec-sans:"${o.family}"` : ""}`;
    this.bar = toolbar();
    // La barre de format reste horizontale : elle est placée hors du cadre tourné, au-dessus de la surcouche.
    this.frame.append(this.root);
    o.host.append(this.frame, this.bar);

    const doc = docFromJSON(o.content);
    this.initial = JSON.stringify(doc.toJSON());
    this.view = new EditorView(this.root, {
      state: EditorState.create({ doc, plugins: [history(), keymap(editorKeys(() => this.close(true), o.onTab ? back => { this.close(true); o.onTab!(back); } : undefined)), keymap(baseKeymap)] }),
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

  /** Ferme la surcouche ; `commit` : renvoie le contenu s'il a changé. */
  close(commit = true): boolean {
    if (this.closed) return true;
    this.closed = true;
    const json = this.view.state.doc.toJSON() as RtDoc;
    const changed = JSON.stringify(json) !== this.initial;
    this.view.destroy();
    this.frame.remove();
    this.bar.remove();
    this.onClose(commit && changed ? json : null);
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
  if (dispatch) dispatch(state.tr.insertText(TAB));
  return true;
};

const hardBreak: Command = chainCommands(exitCode, (state, dispatch) => {
  if (dispatch) dispatch(state.tr.replaceSelectionWith(N.hard_break!.create()).scrollIntoView());
  return true;
});

const COMMANDS: Record<string, Command> = {
  strong: toggleMark(M.strong!),
  em: toggleMark(M.em!),
  code: toggleMark(M.code!),
  p: setBlockType(N.paragraph!),
  h1: toggleBlock(N.heading!, { level: 1 }),
  h2: toggleBlock(N.heading!, { level: 2 }),
  h3: toggleBlock(N.heading!, { level: 3 }),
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
  em: markActive(M.em!),
  code: markActive(M.code!),
  p: blockActive(N.paragraph!),
  h1: blockActive(N.heading!, { level: 1 }),
  h2: blockActive(N.heading!, { level: 2 }),
  h3: blockActive(N.heading!, { level: 3 }),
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
    "Mod-b": COMMANDS.strong!,
    "Mod-i": COMMANDS.em!,
    "Mod-`": COMMANDS.code!,
    "Mod-Alt-0": COMMANDS.p!,
    "Mod-Alt-1": COMMANDS.h1!,
    "Mod-Alt-2": COMMANDS.h2!,
    "Mod-Alt-3": COMMANDS.h3!,
    "Mod-Alt-c": COMMANDS.pre!,
    "Shift-Mod-8": COMMANDS.ul!,
    "Shift-Mod-7": COMMANDS.ol!,
    "Shift-Enter": hardBreak,
    Enter: splitListItem(N.list_item!),
    // Dans une liste, Tab indente ; dans une cellule de tableau (hors liste), il passe à la cellule suivante.
    Tab: chainCommands(sinkListItem(N.list_item!), tab ? () => { tab(false); return true; } : insertTab, () => true),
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
