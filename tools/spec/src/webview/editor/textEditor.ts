import { linkMenu, type LinkChoice } from "./links.ts";
import { parsePhrase, type Phrase } from "../../core/library/phrase.ts";
import { EditorState, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { DOMSerializer, Node as PMNode, type MarkType, type NodeType } from "prosemirror-model";
import { keymap } from "prosemirror-keymap";
import { Plugin, PluginKey } from "prosemirror-state";
import { history, undo, redo } from "prosemirror-history";
import { baseKeymap, chainCommands, exitCode, lift, setBlockType, toggleMark, wrapIn } from "prosemirror-commands";
import { leaveList, slashMenu, type SlashItem } from "./slash.ts";
import { calloutSpare, leaveCallout, withSpare, withoutSpare } from "./callouts.ts";
import { BLOCK_STYLES, CALLOUT_STYLE, HIGHLIGHT_COLOR } from "../../core/text/styles.ts";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { selectLine } from "./line.ts";
import { codeAt, codeBlocks, codeEnter, codeTab, formatCode, rememberCode, setCode, toggleCode, type CodePatch } from "./codeBlock.ts";
import type { CodeProps } from "../../core/code/code.ts";
import type { FontSet } from "../../core/text/fonts.ts";
import { schema } from "./schema.ts";
import { toolbar, togglePop } from "./toolbar.ts";
import type { Files } from "./files.ts";
import { embedClick, type EmbedClick } from "./embedClick.ts";
import { pasteImages } from "./pasteImages.ts";
import { clearFormat, look, partial, runs, setColor, setHighlight, setLook, setSize, stepSize, wordSize } from "./words.ts";
import { leadCss } from "../../core/text/styles.ts";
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
  /** Polices du document : largeur d'un caractère du code. */
  fonts: FontSet;
  /** Le curseur a bougé ou le texte a changé (réglages du code dans le panneau). */
  onState?(): void;
  math?: MathHooks;
  /** Dossiers de cours du menu « / ». */
  files?: Files | null;
  /** Dessin (SVG) d'un objet ancré dans le texte, et sa largeur en mm ; null : une boîte le remplace. */
  drawn?(ref: string, kind: string): { svg: string; w: number } | null;
  onEmbed?: EmbedClick;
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
  /** Interligne des paragraphes (multiple du corps), s'il n'est pas celui du style. */
  lead?: number;
  /** Fond de la surcouche (cellule d'en-tête foncée, cellule colorée). */
  background?: string;
  /** Tab / Maj+Tab : valider puis passer à la cellule suivante / précédente (tableaux). */
  onTab?(back: boolean): void;
  /** Case de tableau : Entrée valide et rend la main aux flèches, Maj+Entrée passe à la ligne (`title` : au paragraphe suivant, le sous-titre). */
  cell?: "cell" | "title";
  /** Commande « / » ▸ Tableau : le tableau est ancré dans le texte en cours d'édition. */
  onTable?(): void;
  /** « [[ » : ce qu'on peut citer pour cette recherche ; `changed` quand la liste s'est complétée. */
  links?(query: string, changed: () => void): LinkChoice[];
  /** « / » suivi d'une phrase (« mux 4 ») : l'objet est ancré à la suite du paragraphe. */
  onPhrase?(p: Phrase): void;
  /** Ctrl+Entrée (Maj : refermer) : ouvrir de l'espace dans la page, sous la ligne du curseur (`clientY`). */
  onSpace?(dir: 1 | -1, clientY: number): void;
  /** Image collée dans le texte (Ctrl+V d'une capture d'écran). */
  onImage?(file: File): void;
  /** Tout le contenu sélectionné à l'ouverture (cellule atteinte par Tab : la frappe le remplace). */
  selectAll?: boolean;
  /** Validation : `null` si rien n'a changé (depuis le dernier `onSave`). */
  onClose(content: RtDoc | null): void;
  /** Contenu à écrire sans fermer : le fichier est enregistré pendant la saisie. */
  onSave(content: RtDoc): void;
  /** Formules composées après la fermeture (MathJax n'était pas encore chargé) ; `raw` : le contenu rendu à la fermeture. */
  onLate?(content: RtDoc, raw: RtDoc): void;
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
  /** Déjà écrit pendant la saisie, sans la mise en colonnes du code. */
  private saved = false;
  /** Grossissement du texte : un corps enregistré × k = le corps lu sur la page. */
  private readonly k: number;
  /** Espace de travail qui défile ; `off` retire ses écouteurs. */
  private readonly scroller: HTMLElement | null;
  private readonly off: () => void;

  constructor(o: TextEditorOptions) {
    this.opts = o;
    this.k = o.textScale ?? 1;
    this.scroller = o.host.closest<HTMLElement>("#ws");
    const follow = () => this.placeBar(), seen = new ResizeObserver(follow);
    const panel = document.querySelector("#props");
    if (panel) seen.observe(panel);
    if (this.scroller) { seen.observe(this.scroller); this.scroller.addEventListener("scroll", follow, { passive: true }); }
    this.off = () => { seen.disconnect(); this.scroller?.removeEventListener("scroll", follow); };
    // Tout est placé relativement au pivot, lui-même tourné : la surcouche épouse un objet tourné.
    const pv = o.pivot ?? { x: o.x, y: o.y };
    this.frame = document.createElement("div");
    this.frame.className = "spec-edit-frame";
    this.frame.style.cssText = `left:${pv.x * o.scale}px;top:${pv.y * o.scale}px${o.rot ? `;transform:rotate(${o.rot}deg)` : ""}`;
    this.root = document.createElement("div");
    this.root.className = `spec-edit${o.align ? " label" : ""}${o.align === "center" ? " align-center" : o.align === "right" ? " align-right" : ""}`;
    const z = (o.scale / PX_PER_MM) * (o.textScale ?? 1);
    this.root.style.cssText = `left:${(o.x - pv.x) * o.scale}px;top:${(o.y - pv.y) * o.scale}px;width:${o.w}mm;transform:scale(${z});--z:${z};--tk:${o.textScale ?? 1}${o.color ? `;--label-color:${o.color}` : ""}${o.background ? `;background:${o.background}` : ""}${o.family ? `;--spec-sans:"${o.family}"` : ""}${leadCss(o.lead)}`;
    this.bar = toolbar();
    // La barre de format reste horizontale : elle est placée hors du cadre tourné, au-dessus de la surcouche.
    this.frame.append(this.root);
    o.host.append(this.frame, this.bar);

    const doc = withSpare(docFromJSON(o.content));
    this.written = JSON.stringify(withoutSpare(doc).toJSON());
    this.view = new EditorView(this.root, {
      state: EditorState.create({ doc, plugins: [history(), codeBlocks(o.w, o.fonts), calloutSpare(), mathPair(o.math), markdownRules(o.math), pasteImages(o.onImage), ...(o.onEmbed ? [embedClick(o.onEmbed)] : []), ...(o.links ? [linkMenu(o.links)] : []), slashMenu(slashItems(o), o.onPhrase && (text => { const p = /^fsm\s|>|→/i.test(text) ? null : parsePhrase(text); return p && { label: p.label, hint: p.hint, run: () => o.onPhrase!(p) }; }), o.files), keymap(editorKeys(() => this.close(true), this.k, o.onTab ? back => { this.close(true); o.onTab!(back); } : undefined, o.cell, o.onSpace && (dir => { o.onSpace!(dir, this.view.coordsAtPos(this.view.state.selection.head).bottom); return true; }))), keymap(baseKeymap)] }),
      ...(o.drawn ? { nodeViews: { embed: (n: PMNode) => this.embedView(n) } } : {}),
      attributes: { class: `spec-rt${o.lead ? " lead" : ""}`, spellcheck: "true" }, // correcteur du navigateur : langues de son profil
      dispatchTransaction: (tr: Transaction) => {
        this.view.updateState(this.view.state.apply(tr));
        if (tr.docChanged) togglePop(this.bar);
        this.refreshBar();
        this.place();
        o.onState?.();
      }
    });
    if (o.color) this.view.dom.classList.add("label-color");
    this.place();
    this.bar.addEventListener("mousedown", e => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-cmd],[data-pop]");
      e.preventDefault(); // garde le focus et la sélection dans l'éditeur
      togglePop(this.bar, btn?.dataset.pop);
      if (btn?.dataset.cmd) this.run(btn.dataset.cmd);
    });
    this.view.focus();
    const d0 = this.view.state.doc;
    this.view.dispatch(this.view.state.tr.setSelection(o.selectAll ? TextSelection.between(d0.resolve(0), d0.resolve(d0.content.size)) : TextSelection.atEnd(d0)));
  }

  /** Un objet ancré se voit pendant qu'on écrit autour. */
  private embedView(node: PMNode): { dom: HTMLElement } {
    const { dom } = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node)) as { dom: HTMLElement }, a = node.attrs as { ref: string; kind: string; dx: number };
    const paint = () => {
      const d = this.opts.drawn!(a.ref, a.kind);
      if (!d) return;
      dom.classList.add("drawn");
      dom.innerHTML = d.svg;
      Object.assign((dom.firstElementChild as SVGElement).style, { width: `${d.w / this.k}mm`, marginLeft: `${a.dx / this.k}mm` });
    };
    paint();
    this.embeds.set(dom, paint);
    return { dom };
  }
  private readonly embeds = new Map<HTMLElement, () => void>();
  /** Images arrivées après l'ouverture. */
  redraw(): void { for (const [dom, paint] of this.embeds) { if (dom.isConnected) paint(); else this.embeds.delete(dom); } }

  /** Repère d'un objet ancré (tableau) après le bloc du curseur ; un paragraphe vide suit s'il est dernier. */
  insertEmbed(ref: string, h: number, kind = "", dx = 0): void {
    const { state } = this.view, at = state.selection.$from.depth ? state.selection.$from.after(1) : state.selection.from;
    // Paragraphe vide (« / » vient d'y être effacé) : l'objet prend sa place ; on continue d'écrire dessous.
    const $f = state.selection.$from, blank = $f.depth === 1 && $f.parent.type === N.paragraph && !$f.parent.content.size, from = blank ? $f.before(1) : at;
    const next = state.doc.resolve(at).nodeAfter, below = !!next && next.type !== N.embed;
    const nodes = [N.embed!.create({ ref, h, kind, dx }), ...(below ? [] : [N.paragraph!.create()])];
    const tr = state.tr.replaceWith(from, at, nodes);
    this.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(from + nodes[0]!.nodeSize))).scrollIntoView());
    this.view.focus();
  }

  /** Images importées, à la suite du bloc courant ; on continue dans un paragraphe à elles, dessous. */
  insertEmbeds(list: { ref: string; h: number; kind: string }[]): void {
    const { state } = this.view, $f = state.selection.$from, blank = $f.depth === 1 && $f.parent.type === N.paragraph && !$f.parent.content.size;
    const to = $f.depth ? $f.after(1) : $f.pos, from = blank ? $f.before(1) : to, nodes = [...list.map(e => N.embed!.create({ ...e, dx: 0 })), N.paragraph!.create()];
    const tr = state.tr.replaceWith(from, to, nodes);
    this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + list.length + 1)).scrollIntoView());
    this.view.focus();
  }

  /** Bloc de code tout fait, à la suite du bloc courant. */
  insertCode(source: string, language: string): void {
    const { state } = this.view, $f = state.selection.$from, blank = $f.depth === 1 && $f.parent.type === N.paragraph && !$f.parent.content.size;
    const to = $f.depth ? $f.after(1) : $f.pos, from = blank ? $f.before(1) : to, code = N.code_block!.create({ language, autoFormat: false }, source ? schema.text(source) : null);
    const tr = state.tr.replaceWith(from, to, [code, N.paragraph!.create()]);
    this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + code.nodeSize + 1)).scrollIntoView());
    this.view.focus();
  }

  get caret(): number { return this.view.state.selection.head; }
  /** Rang du bloc où est ce point. */
  blockAt(pos: number): number { const { doc } = this.view.state; return doc.resolve(Math.min(pos, doc.content.size)).index(0); }
  /** Curseur là où il était, ou au plus près si le texte a changé. */
  restore(pos: number): void {
    const { doc } = this.view.state;
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.near(doc.resolve(Math.min(pos, doc.content.size)))).scrollIntoView());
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
    // La barre reste dans l'espace de travail : sur deux lignes s'il est étroit, sous son bord haut quand le texte défile.
    const view = this.scroller?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight), gap = 8;
    // Fenêtre étroite : le panneau des propriétés flotte au-dessus de la page.
    const panel = document.querySelector("#props")?.getBoundingClientRect(), end = view.left + (this.scroller?.clientWidth ?? view.width);
    const limit = panel?.width && panel.left > view.left + 200 ? Math.min(end, panel.left) : end;
    this.bar.style.maxWidth = `${Math.max(200, limit - view.left - 2 * gap)}px`;
    const right = limit - gap - this.bar.offsetWidth;
    this.bar.style.left = `${Math.max(view.left + gap, Math.min(r.left, right)) - h.left}px`;
    this.bar.style.top = `${Math.min(Math.max(r.top, view.top + this.bar.offsetHeight + 2 * gap), Math.max(r.top, r.bottom)) - h.top}px`;
  }

  /** Écrit la saisie en cours dans le document, sans fermer. */
  save(): void {
    const json = withoutSpare(this.view.state.doc).toJSON() as RtDoc, s = JSON.stringify(json);
    if (s === this.written) return;
    this.written = s;
    this.saved = true;
    this.opts.onSave(json);
  }

  /** Ferme la surcouche ; `commit` : renvoie le contenu s'il a changé. */
  close(commit = true): boolean {
    if (this.closed) return true;
    this.closed = true;
    this.off();
    finishMathPair(this.view, this.opts.math);
    const { math } = this.opts, ts = math?.ready(), composed = ts && composeMath(this.view.state, ts);
    if (composed) this.view.dispatch(composed);
    const last = this.view.state;
    const raw = withoutSpare(this.view.state.doc).toJSON() as RtDoc, changed = JSON.stringify(raw) !== this.written || this.saved;
    const json = changed ? formatCode(raw, this.opts.content) : raw;
    this.view.destroy();
    this.frame.remove();
    this.bar.remove();
    this.opts.onClose(commit && changed ? json : null);
    if (commit && math && !ts && this.opts.onLate && last.doc.textContent.includes("$")) void math.load().then(() => {
      const t = math.ready(), tr = t && composeMath(last, t);
      if (tr) this.opts.onLate!(formatCode(withoutSpare(tr.doc).toJSON() as RtDoc, this.opts.content), json);
    }).catch(() => { /* chargement impossible : le code reste du texte */ });
    return true;
  }

  private run(cmd: string): void {
    const [name, value = ""] = cmd.split(":");
    const c = name === "smaller" || name === "bigger" ? stepSize(name === "bigger" ? 1 : -1, this.k) : name === "ink" ? setColor(value || null) : name === "mark" ? setHighlight(value === "none" ? null : value === HIGHLIGHT_COLOR ? "" : value) : COMMANDS[cmd];
    if (c) c(this.view.state, this.view.dispatch, this.view);
    this.view.focus();
  }

  /** Réglages du panneau (couleur, corps) sur les mots choisis ; faux s'il n'y en a pas : ils valent alors pour toute la zone. */
  formatWords(patch: { color?: string | null; size?: number }): boolean {
    if (this.view.state.selection.empty || !runs(this.view.state).length) return false;
    if (patch.color !== undefined) setColor(patch.color)(this.view.state, this.view.dispatch);
    if (patch.size !== undefined) setSize(patch.size / this.k)(this.view.state, this.view.dispatch);
    return true;
  }

  /** Bloc de code du curseur, son corps lu sur la page ; null ailleurs. */
  code(): CodeProps | null {
    const p = codeAt(this.view.state);
    return p && { ...p, size: Math.round((p.size ?? BLOCK_STYLES.code.size) * this.k * 10) / 10 };
  }

  setCode(patch: CodePatch): boolean {
    rememberCode(patch);
    return setCode({ ...patch, ...(patch.size ? { size: patch.size / this.k } : {}) })(this.view.state, this.view.dispatch);
  }

  /** Frappe reçue à l'ouverture (case choisie, puis une touche) : elle remplace le contenu. */
  typeOver(text: string): void {
    this.view.dispatch(this.view.state.tr.insertText(text).scrollIntoView());
  }

  private refreshBar(): void {
    const { state } = this.view, size = wordSize(state);
    this.bar.querySelector(".fmt-size")!.textContent = size ? String(Math.round(size * this.k * 10) / 10).replace(".", ",") : "–";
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

/** Titre : les mots choisis en prennent l'aspect ; sans sélection, ou la ligne entière choisie, c'est un vrai titre (plan, sommaire). */
const titleOf = (level: number): Command => (state, dispatch) =>
  partial(state) ? setLook(look(state) === level ? 0 : level)(state, dispatch) : toggleBlock(N.heading!, { level })(state, dispatch && (t => dispatch(plainWords(t))));

/** Paragraphe : les mots choisis prennent l'aspect du texte courant, même dans un titre ; sinon la ligne redevient un paragraphe. */
const toParagraph: Command = (state, dispatch) => {
  if (partial(state)) return setLook(0)(state, dispatch);
  const tr = state.tr.setBlockType(state.selection.from, state.selection.to, N.paragraph!);
  dispatch?.(plainWords(tr).scrollIntoView());
  return true;
};

/** Code : les mots choisis, en ligne ; sinon la ligne devient un bloc de code. */
const toCode: Command = (state, dispatch) => (partial(state) ? toggleMark(M.code!) : toggleCode)(state, dispatch);

/** Une ligne qui change d'aspect le donne à tous ses mots. */
function plainWords(tr: Transaction): Transaction {
  const spans: [number, number][] = [];
  tr.doc.nodesBetween(tr.selection.from, tr.selection.to, (n, pos) => { if (n.type === N.heading || n.type === N.paragraph) spans.push([pos, pos + n.nodeSize]); });
  for (const [a, b] of spans) tr.removeMark(a, b, M.title!).removeMark(a, b, M.size!);
  return tr;
}

const lookActive = (level: number) => (s: EditorState) => (partial(s) ? look(s) === level : level ? blockActive(N.heading!, { level })(s) : blockActive(N.paragraph!)(s));

/** Blocs de texte touchés par la sélection (hors code) : position de leur premier caractère, du dernier au premier. */
function textStarts(state: EditorState): number[] {
  const at: number[] = [];
  state.doc.nodesBetween(state.selection.from, state.selection.to, (n, pos) => { if (n.isTextblock && n.type !== N.code_block) at.unshift(pos + 1); });
  return at;
}

/** Tab dans un texte : une tabulation au curseur ; avec une sélection, en tête de chaque paragraphe (rien n'est effacé). */
const tabText: Command = (state, dispatch) => {
  const { empty, $from } = state.selection;
  if ($from.parent.type === N.code_block) return false;
  const at = empty ? [state.selection.from] : textStarts(state);
  if (!at.length) return false;
  const tr = state.tr;
  for (const p of at) tr.insertText("\t", p);
  if (dispatch) dispatch(tr.scrollIntoView());
  return true;
};

/** Maj+Tab : ôte la tabulation avant le curseur, sinon celle en tête de chaque paragraphe touché. */
const untabText: Command = (state, dispatch) => {
  const { empty, from } = state.selection, isTab = (p: number) => state.doc.textBetween(p, Math.min(p + 1, state.doc.content.size)) === "\t";
  const at = empty && state.selection.$from.parentOffset > 0 && isTab(from - 1) ? [from - 1] : textStarts(state).filter(isTab);
  if (!at.length) return false;
  const tr = state.tr;
  for (const p of at) tr.delete(p, p + 1);
  if (dispatch) dispatch(tr);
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

/** `$…$` : ni espace contre les `$`, ni chiffre après le fermant (« 5 $ et 6 $ », « $5/$6 » ne sont pas des formules). */
const MATH_SOURCE = /(?<!\\)\$([^$\s\0](?:[^$\0]*[^$\s\0])?)\$(?!\d)/g;

/** Compose les `$…$` restés en code (collés, ou écrits avant l'arrivée de MathJax), hors code ; null s'il n'y en a pas. */
export function composeMath(state: EditorState, ts: (tex: string) => RtMathRender): Transaction | null {
  const tr = state.tr;
  state.doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    if (n.type === N.code_block) return false;
    for (const m of n.textBetween(0, n.content.size, undefined, "\0").matchAll(MATH_SOURCE)) {
      const from = pos + 1 + m.index, to = from + m[0].length;
      if (state.doc.rangeHasMark(from, to, M.code!)) continue;
      let render: RtMathRender;
      try { render = ts(m[1]!); } catch { continue; } // TeX invalide : le texte reste tel quel
      tr.replaceWith(tr.mapping.map(from), tr.mapping.map(to), N.math!.create({ tex: m[1]!, render }, undefined, state.doc.resolve(from + 1).marks()));
    }
    return false;
  });
  return tr.docChanged ? tr : null;
}

/**
 * « / » ▸ Formule : la paire `$…$` est ouverte ET fermée, le curseur au milieu. En sortir (Entrée, Tab, →, `$`, un clic
 * ailleurs, la fin de l'édition) compose la formule ; une paire restée vide disparaît. Une formule composée se rouvre
 * de la même façon : ← juste après elle, → juste avant, Retour arrière, ou un clic dessus.
 */
interface Pair { open: number; close: number }
const pairKey = new PluginKey<Pair | null>("math-pair");

export function openMathPair(view: EditorView, math?: MathHooks): void {
  void math?.load().catch(() => { /* chargement impossible : le code reste du texte */ });
  const at = view.state.selection.from, tr = view.state.tr.insertText("$$", at);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).setMeta(pairKey, { open: at, close: at + 1 }));
}

/** Rouvre la formule qui commence en `pos` : son code entre deux `$`, le curseur à la fin (ou au début). */
function reopenMath(view: EditorView, pos: number, atEnd: boolean, math?: MathHooks): boolean {
  const node = view.state.doc.nodeAt(pos);
  if (node?.type !== N.math) return false;
  void math?.load().catch(() => { /* le code reste du texte */ });
  const tex = node.attrs.tex as string, tr = view.state.tr.replaceWith(pos, pos + 1, schema.text(`$${tex}$`, node.marks));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1 + (atEnd ? tex.length : 0))).setMeta(pairKey, { open: pos, close: pos + 1 + tex.length }).scrollIntoView());
  return true;
}

/** Compose la formule de la paire en cours (ou l'ôte, vide). */
export function finishMathPair(view: EditorView, math?: MathHooks): void {
  const p = pairKey.getState(view.state);
  if (!p) return;
  const raw = view.state.doc.textBetween(p.open + 1, p.close), tex = raw.trim(), tr = view.state.tr.setMeta(pairKey, false);
  if (!tex) tr.delete(p.open, p.close + 1);
  else if (raw !== tex) tr.insertText(tex, p.open + 1, p.close);
  view.dispatch(tr);
  if (tex && math) typesetInline(view, p.open, p.open + tex.length + 2, tex, math);
}

export function mathPair(math?: MathHooks): Plugin<Pair | null> {
  const leave = (view: EditorView, p: Pair) => { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, p.close + 1))); return true; };
  return new Plugin<Pair | null>({
    key: pairKey,
    state: {
      init: () => null,
      apply(tr, v) {
        const meta = tr.getMeta(pairKey) as Pair | false | undefined;
        if (meta !== undefined) return meta || null;
        if (!v || !tr.docChanged) return v;
        const open = tr.mapping.map(v.open, 1), close = tr.mapping.map(v.close, 1), at = (p: number) => tr.doc.textBetween(p, Math.min(p + 1, tr.doc.content.size));
        return open < close && at(open) === "$" && at(close) === "$" && tr.doc.resolve(open).sameParent(tr.doc.resolve(close)) ? { open, close } : null;
      }
    },
    view: () => ({
      update(view) {
        const p = pairKey.getState(view.state), { from, to } = view.state.selection;
        if (p && (from <= p.open || to > p.close)) finishMathPair(view, math);
      }
    }),
    props: {
      handleTextInput(view, _from, _to, text) {
        const p = pairKey.getState(view.state);
        if (!p || text !== "$") return false;
        return p.close === p.open + 1 || leave(view, p); // `$` retapé dans la paire encore vide : déjà là
      },
      handlePaste(view, event) {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (!text.includes("$") || !math) return false;
        if (pairKey.getState(view.state)) {
          // Dans la paire : la formule collée perd ses propres `$`.
          const m = /^\s*(\$\$?)([^$]+)\1\s*$/.exec(text);
          if (!m) return false;
          view.dispatch(view.state.tr.insertText(m[2]!.trim().replace(/\s+/g, " ")).scrollIntoView());
          return true;
        }
        // Ailleurs : le collage se fait normalement, puis ses formules sont composées.
        void math.load().then(() => {
          const ts = math.ready();
          if (!ts || view.isDestroyed || pairKey.getState(view.state)) return;
          const tr = composeMath(view.state, ts);
          if (tr) view.dispatch(tr);
        }).catch(() => { /* chargement impossible : le code reste du texte */ });
        return false;
      },
      handleClickOn(view, _pos, node, nodePos) {
        return node.type === N.math && !pairKey.getState(view.state) && reopenMath(view, nodePos, true, math);
      },
      handleKeyDown(view, e) {
        const p = pairKey.getState(view.state), { empty, $from } = view.state.selection;
        if (!p && empty && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          if ((e.key === "ArrowLeft" || e.key === "Backspace") && $from.nodeBefore?.type === N.math) return reopenMath(view, $from.pos - 1, true, math);
          if (e.key === "ArrowRight" && $from.nodeAfter?.type === N.math) return reopenMath(view, $from.pos, false, math);
        }
        if (!p || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
        if (e.key === "Enter" || e.key === "Tab" || (e.key === "ArrowRight" && view.state.selection.empty && view.state.selection.from === p.close)) return leave(view, p);
        return false;
      }
    }
  });
}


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

/** Objets posés par « / » : nom, ce qu'on peut taper à la suite pour les remplir, mots-clés, phrase de départ. */
const OBJECTS: [string, string, string, string][] = [
  ["Chronogramme", "⎍", "timing signaux", "chrono clk rst_n req data"],
  ["Champs de bits", "▭", "bits registre instruction format", "registre 32 opcode:6 rs:5 rt:5 rd:5 shamt:5 funct:6"]
];

/** Entrées du menu « / », rangées par groupe : titres, listes, encadrés, ce qui s'insère. */
function slashItems(o: TextEditorOptions): SlashItem[] {
  const block = (group: string, label: string, sign: string, words: string, run: (v: EditorView) => void): SlashItem => ({ group, label, sign, words, block: true, run });
  const plain = (c: Command) => (v: EditorView) => { leaveList(v); c(v.state, v.dispatch); }, list = (c: Command) => (v: EditorView) => void c(v.state, v.dispatch);
  const put = (label: string, sign: string, words: string, run: (v: EditorView) => void): SlashItem => ({ group: "insérer", label, sign, words, run });
  return [
    block("titres", "Titre 1", "#", "heading h1", plain(COMMANDS.h1!)),
    block("titres", "Titre 2", "##", "heading h2", plain(COMMANDS.h2!)),
    block("titres", "Titre 3", "###", "heading h3", plain(COMMANDS.h3!)),
    block("titres", "Titre 4", "####", "heading h4", plain(COMMANDS.h4!)),
    block("listes", "Liste à puces", "-", "bullet", v => { if (!inList(N.bullet_list!)(v.state)) list(COMMANDS.ul!)(v); }),
    block("listes", "Liste numérotée", "1.", "ordered", v => { if (!inList(N.ordered_list!)(v.state)) list(COMMANDS.ol!)(v); }),
    block("listes", "Liste de tâches", "[]", "cases cocher todo", v => { if (inList(N.bullet_list!)(v.state) || COMMANDS.ul!(v.state, v.dispatch)) setTasks(v, false); }),
    ...Object.entries(CALLOUT_STYLE).map(([k, s]) => block("encadrés", s.label, s.color, `${k} bloc cours encadre`, plain(callout(k)))),
    ...(o.onTable ? [put("Tableau", "▦", "table grille", () => o.onTable!())] : []),
    put("Formule", "∑", "math tex equation", v => openMathPair(v, o.math)),
    block("insérer", "Bloc de code", "```", "code pre", plain(COMMANDS.pre!)),
    ...(o.onPhrase ? OBJECTS.map(([label, sign, words, text]) => put(label, sign, words, () => o.onPhrase!(parsePhrase(text)!))) : []),
    ...(o.links ? [put("Lien", "[[", "link url adresse citer renvoi", (v: EditorView) => v.dispatch(v.state.tr.insertText("[[")))] : []),
    block("insérer", "Séparateur", "---", "filet ligne rule", v => { leaveList(v); insertRule(v); })
  ];
}

/** Filet à la place du paragraphe vide courant (menu `/`) ; le curseur passe au paragraphe suivant. */
function insertRule(view: EditorView): void {
  const { $from } = view.state.selection;
  if ($from.depth !== 1) return;
  // Du texte suit le curseur : il reste sous le filet.
  const a = $from.before(), blank = !$from.parent.content.size;
  const tr = blank ? view.state.tr.replaceWith(a, $from.after(), [N.rule!.create(), N.paragraph!.create()]) : view.state.tr.insert(a, N.rule!.create());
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
  p: toParagraph,
  h1: titleOf(1),
  h2: titleOf(2),
  h3: titleOf(3),
  h4: titleOf(4),
  pre: toCode,
  clear: clearFormat,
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
  p: lookActive(0),
  h1: lookActive(1),
  h2: lookActive(2),
  h3: lookActive(3),
  h4: lookActive(4),
  pre: blockActive(N.code_block!),
  ul: inList(N.bullet_list!),
  ol: inList(N.ordered_list!),
  left: alignActive("left"),
  center: alignActive("center"),
  right: alignActive("right"),
  justify: alignActive("justify")
};

/** Entrée ordinaire : élément de liste, ligne de code ou paragraphe suivant. */
const newBlock: Command = (state, dispatch, view) => splitItem(state, dispatch, view) || baseKeymap.Enter!(state, dispatch, view);

/** Maj+Entrée dans une case : la ligne suivante, ou l'élément suivant d'une liste. */
export const cellNewline = (kind: "cell" | "title"): Command => (state, dispatch, view) => {
  const { $from } = state.selection;
  const nested = $from.parent.type === N.code_block || ($from.depth > 1 && $from.node($from.depth - 1).type === N.list_item);
  return (kind === "title" || nested ? newBlock : hardBreak)(state, dispatch, view);
};

function editorKeys(close: () => void, k: number, tab?: (back: boolean) => void, cell?: "cell" | "title", space?: (dir: 1 | -1) => boolean): Record<string, Command> {
  return {
    "Mod-z": undo,
    "Mod-y": redo,
    "Shift-Mod-z": redo,
    "Mod-l": selectLine,
    "Mod-b": COMMANDS.strong!,
    "Mod-i": COMMANDS.em!,
    "Mod-`": COMMANDS.code!,
    "Mod-u": COMMANDS.underline!,
    "Shift-Mod-x": COMMANDS.strike!,
    "Shift-Mod-h": COMMANDS.highlight!,
    "Mod-.": COMMANDS.sup!,
    "Mod-,": COMMANDS.sub!,
    "Shift-Mod-.": stepSize(1, k),
    "Shift-Mod->": stepSize(1, k),
    "Shift-Mod-,": stepSize(-1, k),
    "Shift-Mod-<": stepSize(-1, k),
    "Mod-\\": clearFormat,
    "Mod-Alt-0": COMMANDS.p!,
    "Mod-Alt-1": COMMANDS.h1!,
    "Mod-Alt-2": COMMANDS.h2!,
    "Mod-Alt-3": COMMANDS.h3!,
    "Mod-Alt-c": COMMANDS.pre!,
    "Shift-Mod-8": COMMANDS.ul!,
    "Shift-Mod-7": COMMANDS.ol!,
    "Shift-Enter": cell ? cellNewline(cell) : hardBreak,
    "Mod-Enter": chainCommands(leaveCallout, exitCode, () => space?.(1) ?? false),
    "Shift-Mod-Enter": () => space?.(-1) ?? false,
    Enter: cell ? () => { close(); return true; } : chainCommands(codeEnter, splitItem),
    // Dans une liste, Tab indente ; dans une cellule de tableau (hors liste), il passe à la cellule suivante.
    Tab: chainCommands(...(tab ? [] : [codeTab(false)]), arrowTab, sinkListItem(N.list_item!), tab ? () => { tab(false); return true; } : tabText, () => true),
    "Shift-Tab": chainCommands(...(tab ? [] : [codeTab(true)]), liftListItem(N.list_item!), tab ? () => { tab(true); return true; } : untabText, () => true),
    Escape: () => { close(); return true; }
  };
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
