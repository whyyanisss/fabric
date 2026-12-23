import { textScale } from "../../core/text/styles.ts";
import { TEXT_SIZE } from "../../core/scene/scene.ts";
import { HEAD_LABELS } from "../../core/shapes/shapes.ts";
import { icon } from "../app/icons.ts";
import { reversedConnector } from "./connPanel.ts";
import { formatCells, isBooktabs, rulesOf, toBooktabs, toGrid } from "../../core/tables/tables.ts";
import type { TimingEdit } from "../canvas/interact.ts";
import { timingSection } from "./timingPanel.ts";
import { asmPipeSection } from "./asmPipePanel.ts";
import { installObjectPanel, objectSection } from "./objectPanel.ts";
import { bitfieldChange, bitfieldSection } from "./bitfieldPanel.ts";
import type { BitfieldEdit } from "../features/bitfield.ts";
import { parseWaveDrom, textToSignals } from "../../core/timing/timing.ts";
import { docFamilies } from "../../core/text/fonts.ts";
import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import type { AlignMode } from "../../core/geometry/geometry.ts";
import { union } from "../../core/geometry/geometry.ts";
import { boxOf, type ZMove } from "../../core/model/objectOps.ts";
import { blockAction, blockChange, blockSections, variantSection } from "./blockPanel.ts";
import type { Variant } from "../../core/blocks/blocks.ts";
import { installPortList } from "./portList.ts";
import { connectorAction, connectorChange, connectorSections } from "./connPanel.ts";
import { selectedMachine, stateChange, stateSections } from "./fsmPanel.ts";
import { tableSections, type CellRange } from "./tablePanel.ts";
import { codeSection, richChange } from "./richObjects.ts";
import type { CodeProps } from "../../core/code/code.ts";
import { captionSection, tocSection } from "./docPanel.ts";
import { gridSpan, setCells, setColWidth, type Align, type TableProps } from "../../core/tables/tables.ts";
import { connectorProps } from "../../core/connectors/connectors.ts";
import { KIND_LABEL, STROKE_WIDTHS, isLinear, labelFrame, shapeProps, shapeStyle, type Head, type ShapeKind } from "../../core/shapes/shapes.ts";

/**
 * Panneau « Propriétés » contextuel : position, taille et rotation, style des formes (fond, contour, épaisseur, type
 * de trait, rayon, opacité, couleur de l'étiquette, extrémités des traits), verrou, ordre, et pour une sélection
 * multiple l'alignement, la répartition et le groupement. Toute saisie est appliquée à la validation (Entrée / sortie du
 * champ) et constitue une étape d'annulation.
 */
export interface PropsContext {
  doc(): SpecDocument | null;
  /** Titre et auteur du document (panneau sans sélection). */
  setMeta(patch: { title?: string; author?: string; fields?: Record<string, string> }): void;
  flash(msg: string): void;
  /** Chronogramme : cycles choisis, modification, valeur et couleur de bus courantes. */
  tcell(): { id: string; r1: number; c1: number; r2: number; c2: number } | null;
  timingEdit(op: TimingEdit): void;
  /** Bits choisis dans des champs de bits sélectionnés, et leur modification. */
  bsel(): { a: number; b: number } | null;
  bitfieldEdit(op: BitfieldEdit): void;
  bus(label?: string, color?: string): { label: string; color: string };
  /** Police d'une zone de texte (nom de famille ; vide : police du document) ; noms proposés. */
  textFont(name: string): void;
  fontNames(): string[];
  editable(): boolean;
  selection(): SpecObject[];
  setGeometry(field: "x" | "y" | "w" | "h", value: number): void;
  setLocked(locked: boolean): void;
  align(mode: AlignMode): void;
  distribute(axis: "h" | "v"): void;
  group(): void;
  ungroup(): void;
  zorder(move: ZMove): void;
  editText(): void;
  setStyle(patch: Record<string, unknown>): void;
  setProps(patch: Record<string, unknown>, step?: string): void;
  setRotation(deg: number): void;
  /** Propriétés d'un ou plusieurs blocs (la taille suit les ports). */
  setBlock(patch: Record<string, unknown>): void;
  /** Variante plein / document de tous les blocs de la sélection. */
  setVariant(variant: Variant): void;
  /** Section « Composant » (instance d'un composant de bibliothèque). */
  componentHtml(o: SpecObject | null, dis: string): string;
  componentParam(key: string, value: string): void;
  componentUpdate(key: string): void;
  componentDissociate(): void;
  /** Section « Source Verilog » d'un bloc lié (J13), mise à jour des ports, déliaison. */
  verilogHtml(o: SpecObject | null, dis: string): string;
  verilogSync(): void;
  verilogUnlink(): void;
  /** Bloc de code ou formule : propriétés modifiées (la formule est recomposée, le code remis en page). */
  richEdit(kind: "code" | "math", patch: Record<string, unknown>, step?: string): void;
  /** Code dont les réglages s'affichent : l'objet choisi, le bloc du curseur, ou ceux du texte choisi. */
  codes(): CodeProps[];
  /** Copie le renvoi de la légende sélectionnée ({{ref:étiquette}}). */
  copyRef(): void;
  /** Cellules sélectionnées du tableau sélectionné. */
  cell(): CellRange | null;
  /** Nouvelles propriétés du tableau sélectionné. */
  tableEdit(fn: (p: TableProps, c: CellRange | null) => TableProps): void;
  /** Opération nommée sur les lignes, colonnes, fusions (mêmes que le menu contextuel). */
  tableOp(name: string): void;
  /** Ramène le bloc à sa taille minimale. */
  fitBlockMin(): void;
  /** Action sur la machine à états des états sélectionnés (voir features/fsm.ts). */
  fsmAction(kind: string): void;
  /** Style par défaut du genre de l'objet sélectionné : enregistrer ou oublier ; l'objet a-t-il un style enregistré ? */
  defaultAction(kind: "save" | "clear"): void;
  hasDefault(o: SpecObject): boolean;
  /** Bloc sélectionné → tableau de ses signaux. */
  signalTable(): void;
  /** Sélectionne ces objets (défaut signalé par la vérification d'une machine). */
  selectIds(ids: string[]): void;
  /** Deux objets sélectionnés : flèche du premier vers le second, entre leurs bords qui se font face. */
  linkSelection(): void;
  duplicate(): void;
  remove(): void;
}

/**
 * Sections repliables : un clic sur le titre replie ou déplie ; l'état est retenu (par titre) d'une sélection à
 * l'autre et d'une session à l'autre. Par défaut, seule « Position et taille » est repliée.
 */
const FOLD_KEY = "spec.folded";
const folded: Set<string> = (() => { try { return new Set<string>(JSON.parse(localStorage.getItem(FOLD_KEY) ?? "null") ?? ["Position et taille", "Polices"]); } catch { return new Set(["Position et taille", "Polices"]); } })();
function foldSections(root: HTMLElement): void {
  for (const h of root.querySelectorAll<HTMLElement>("section > h5")) {
    const key = (h.firstChild?.textContent ?? h.textContent ?? "").trim();
    h.parentElement!.classList.toggle("folded", folded.has(key));
    h.onclick = e => {
      if ((e.target as Element).closest("button,input,select")) return;
      if (folded.has(key)) folded.delete(key); else folded.add(key);
      h.parentElement!.classList.toggle("folded", folded.has(key));
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folded])); } catch { /* sans stockage : le temps de la session */ }
    };
  }
}

const TYPE_LABEL: Record<string, string> = { text: "Zone de texte", block: "Bloc", connector: "Connexion", state: "État", table: "Tableau", instance: "Composant", code: "Code", math: "Formule", caption: "Légende", toc: "Sommaire", image: "Image", timing: "Chronogramme", asmpipe: "Pipeline assembleur", filetree: "Arborescence", bitfield: "Champs de bits", plot: "Graphique" };
const fmt = (v: number) => String(Math.round(v * 100) / 100);
/** Position et taille : millimètres entiers à l'affichage (une saisie décimale reste possible). */
const mm = (v: number) => String(Math.round(v));

/** Nuancier : neutres, teintes claires (fonds) et teintes soutenues (contours, texte). */
const FILLS = ["#FFFFFF", "#F3F4F6", "#E5E7EB", "#FEF3C7", "#FFEDD5", "#FEE2E2", "#DCFCE7", "#DBEAFE", "#EDE9FE", "#1F2937"];
const STROKES = ["#1F2937", "#64748B", "#CDD2D9", "#B91C1C", "#E8590C", "#D97706", "#15803D", "#1D4ED8", "#7C3AED", "#FFFFFF"];
const HEADS: [Head, string][] = HEAD_LABELS;
const DASHES: [string, string][] = [["solid", "Continu"], ["dashed", "Tirets"], ["dotted", "Pointillés"]];
const WITH_RADIUS = new Set<ShapeKind>(["rect", "zone", "container"]);

/** Identifiant stable d'un objet de propriétés ou de style (remplacés à chaque modification, jamais mutés). */
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c] as string);
const ident = new WeakMap<object, number>();
let identNext = 0;
const idOf = (x: object) => { let v = ident.get(x); if (v === undefined) ident.set(x, v = ++identNext); return v; };

/**
 * Couleurs récentes : les dernières appliquées (nuancier ou sélecteur), partagées par tous les nuanciers et gardées
 * d'une ouverture à l'autre. Les plus récentes d'abord.
 */
const RECENT_MAX = 8;
let recentColors: string[] = (() => {
  try { const v = JSON.parse(localStorage.getItem("spec.colors") ?? "[]"); return Array.isArray(v) ? v.filter(c => /^#[0-9A-F]{6}$/.test(c)).slice(0, RECENT_MAX) : []; } catch { return []; }
})();
function rememberColor(c: string | null): void {
  if (!c || !/^#[0-9a-fA-F]{6}$/.test(c)) return;
  const u = c.toUpperCase();
  recentColors = [u, ...recentColors.filter(x => x !== u)].slice(0, RECENT_MAX);
  try { localStorage.setItem("spec.colors", JSON.stringify(recentColors)); } catch { /* stockage indisponible */ }
}

function swatches(key: string, colors: string[], cur: string | null, allowNone: boolean, dis: string): string {
  let s = `<div class="pp-sw">`;
  if (allowNone) s += `<button class="sw none${cur === null ? " on" : ""}" data-s="${key}" data-v="" title="Aucun"${dis}></button>`;
  for (const c of colors) s += `<button class="sw${cur?.toUpperCase() === c ? " on" : ""}" style="--c:${c}" data-s="${key}" data-v="${c}" title="${c}"${dis}></button>`;
  // Récentes absentes du nuancier : une rangée à part, sous lui.
  const recent = recentColors.filter(c => !colors.includes(c));
  const custom = !!cur && !colors.includes(cur.toUpperCase()) && !recent.includes(cur.toUpperCase());
  if (recent.length) {
    s += `<label class="sw pick${custom ? " on" : ""}" title="Autre couleur"${custom ? ` style="--c:${cur}"` : ""}><input type="color" data-c="${key}" value="${(cur ?? "#000000").toLowerCase()}"${dis}></label></div><div class="pp-sw recent" title="Couleurs récentes">`;
    for (const c of recent) s += `<button class="sw${cur?.toUpperCase() === c ? " on" : ""}" style="--c:${c}" data-s="${key}" data-v="${c}" title="${c} (récente)"${dis}></button>`;
    return s + `</div>`;
  }
  return s + `<label class="sw pick${custom ? " on" : ""}" title="Autre couleur"${custom ? ` style="--c:${cur}"` : ""}><input type="color" data-c="${key}" value="${(cur ?? "#000000").toLowerCase()}"${dis}></label></div>`;
}

/** Objets dont la taille du texte se règle ici (formules, code et champs de bits ont leur propre réglage). */
const SCALABLE = new Set(["text", "block", "connector", "state", "table", "timing", "asmpipe", "filetree", "plot", "caption", "toc", "instance"]);
/** Objets écrits dans une police du document (le texte a la sienne, réglée dans sa section). */
const DOC_FONT = new Set(["code", "table", "caption", "toc"]);
/** Taille du texte de toute la sélection, et police du document qu'elle suit. */
function lettering(doc: SpecDocument | null, objs: SpecObject[], dis: string): string {
  const single = objs.length === 1 ? objs[0]! : null;
  if (single?.type === "text") return "";
  const withText = objs.filter(o => SCALABLE.has(o.type) || (o.type === "shape" && !!labelFrame(o)));
  let size = "", font = "";
  if (withText.length) {
    const of = (o: SpecObject) => Math.round((o.type === "text" ? ((o.style.textSize as number | null) ?? TEXT_SIZE) / TEXT_SIZE : textScale(o)) * 100) / 100;
    const cur = new Set(withText.map(of)), one = cur.size === 1 ? [...cur][0]! : null;
    const steps = [0.35, 0.5, 0.6, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
    size = `<label class="pp-line"><span>Taille</span><select data-s="textScale"${dis}>`
      + (one !== null && steps.includes(one) ? "" : `<option selected disabled>—</option>`)
      + steps.map(v => `<option value="${v}"${v === one ? " selected" : ""}>${v * 100} %</option>`).join("")
      + `</select></label>`;
  }
  if (single && DOC_FONT.has(single.type)) {
    const f = doc?.meta.fonts, name = single.type === "code" ? f?.mono ?? "IBM Plex Mono" : f?.sans ?? "Google Sans";
    font = `<div class="pp-font"><span>Police</span><button data-a="fonts" title="Changer les polices du document"${dis}>${esc(name)}…</button></div>`;
  }
  return size || font ? `<section><h5>${size && font ? "Taille et police" : size ? "Taille du texte" : "Police"}</h5>${size}${font}</section>` : "";
}

/** Document sans aucun objet. */
const isBlank = (d: SpecDocument | null) => !d || !Object.keys(d.objects).length;

export class PropsPanel {
  private readonly root: HTMLElement;
  private readonly ctx: PropsContext;
  private sig = "";
  /** Modification venue d'une frappe dans le panneau : le champ garde son curseur, il n'est pas redessiné. */
  private typing = false;
  /** Un bouton du panneau est enfoncé ; un redessin attend qu'il soit relâché. */
  private pressed = false;
  private late = false;

  constructor(root: HTMLElement, ctx: PropsContext) {
    this.root = root;
    this.ctx = ctx;
    root.addEventListener("change", e => this.onChange(e));
    // Bouton du panneau enfoncé : pas de redessin avant le clic. Appuyer valide le champ qu'on quitte ; redessiner à ce
    // moment-là remplacerait le bouton sous le pointeur, et le navigateur perdrait le clic.
    root.addEventListener("pointerdown", e => { if ((e.target as Element).closest("button")) this.pressed = true; }, true);
    const release = () => {
      if (this.pressed) setTimeout(() => { this.pressed = false; if (this.late) { this.late = false; this.render(true); } });
    };
    addEventListener("pointerup", release);
    addEventListener("pointercancel", release);
    installPortList(root, ctx);
    installObjectPanel(root, ctx, fn => { this.typing = true; try { fn(); } finally { this.typing = false; } }, () => this.render(true));
    root.addEventListener("click", e => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-p],button[data-s],button[data-pa],button[data-bv],button[data-cr],button[data-cx],button[data-tal],button[data-to],button[data-cu],button[data-cdis],button[data-capref],button[data-vsync],button[data-vunlink],button[data-tp],button[data-trule],button[data-tlook],button[data-ccor],button[data-sla],button[data-mfa],[data-fsmsel]");
      if (!b || b.disabled) return;
      if (b.dataset.to) { ctx.tableOp(b.dataset.to); this.sig = ""; return; }
      if (b.dataset.cu) { ctx.componentUpdate(b.dataset.cu); this.sig = ""; return; }
      if (b.hasAttribute("data-cdis")) { ctx.componentDissociate(); this.sig = ""; return; }
      if (b.hasAttribute("data-capref")) { ctx.copyRef(); return; }
      if (b.dataset.tlook) { ctx.tableEdit(b.dataset.tlook === "grid" ? toGrid : toBooktabs); this.sig = ""; return; }
      if (b.dataset.trule) {
        // Bordures : un interrupteur par famille de traits (le réglage remplace l'ancien choix « Toutes / Aucune… »).
        const k = b.dataset.trule as "outer" | "h" | "v";
        ctx.tableEdit(p => { const r = rulesOf(p); return { ...p, rules: { outer: r.outer, h: r.h, v: r.v, [k]: !r[k] } }; });
        this.sig = "";
        return;
      }
      if (b.dataset.tp) {
        const v = b.dataset.tp, bus = ctx.bus();
        ctx.timingEdit(v === "continue" ? { op: "continue" } : v === "bus" ? { op: "set", ch: bus.color, label: bus.label }
          : v === "+sig" ? { op: "addSignal" } : v === "-sig" ? { op: "removeSignals" } : v === "+cyc" ? { op: "cycles", k: 1 } : v === "-cyc" ? { op: "cycles", k: -1 } : { op: "set", ch: v });
        this.sig = "";
        return;
      }
      if (b.dataset.fsmsel) { ctx.selectIds(b.dataset.fsmsel.split(",")); return; }
      if (b.hasAttribute("data-vsync")) { ctx.verilogSync(); this.sig = ""; return; }
      if (b.hasAttribute("data-vunlink")) { ctx.verilogUnlink(); this.sig = ""; return; }
      if (b.dataset.tal) {
        const al = b.dataset.tal as Align;
        ctx.tableEdit((p, c) => (c ? setCells(p, c.r1, c.c1, c.r2, c.c2, { align: al === "left" && !isBooktabs(p) ? null : al }) : p));
        this.sig = "";
        return;
      }
      const objs = ctx.selection();
      if (b.dataset.cx === "reverse" && objs.length === 1 && objs[0]!.type === "connector") {
        ctx.setProps(reversedConnector(objs[0]!));
        this.sig = "";
        return;
      }
      if (b.dataset.cr || b.dataset.cx || b.dataset.ccor !== undefined) {
        const patch = connectorAction(b);
        if (patch) { ctx.setProps(patch); this.sig = ""; }
        return;
      }
      if (b.dataset.mfa) {
        const cur = { ...(ctx.doc()?.meta.fields ?? {}) };
        if (b.dataset.mfa === "add") { let n = 1; while (`champ${n}` in cur) n++; cur[`champ${n}`] = ""; }
        else delete cur[b.closest<HTMLElement>("[data-mfk]")!.dataset.mfk!];
        ctx.setMeta({ fields: Object.keys(cur).length ? cur : undefined });
        this.sig = "";
        return;
      }
      if (b.dataset.bv) { ctx.setVariant(b.dataset.bv as Variant); this.sig = ""; return; }
      if ((b.dataset.pa || b.dataset.sla) && objs.length) {
        const patch = blockAction(b, objs[0]!);
        if (patch) { ctx.setBlock(patch); this.sig = ""; }
        return;
      }
      if (b.dataset.s) { this.applyStyle(b.dataset.s, b.dataset.v || null); return; }
      const [cmd, arg] = b.dataset.p!.split(":");
      if (cmd === "align") ctx.align(arg as AlignMode);
      else if (cmd === "dist") ctx.distribute(arg as "h" | "v");
      else if (cmd === "z") ctx.zorder(arg as ZMove);
      else if (cmd === "group") ctx.group();
      else if (cmd === "ungroup") ctx.ungroup();
      else if (cmd === "edit") ctx.editText();
      else if (cmd === "fitblock") ctx.fitBlockMin();
      else if (cmd === "fsm") { ctx.fsmAction(arg!); this.sig = ""; }
      else if (cmd === "sigtable") ctx.signalTable();
      else if (cmd === "default") { ctx.defaultAction(arg === "clear" ? "clear" : "save"); this.sig = ""; }
      else if (cmd === "bf") { ctx.bitfieldEdit(arg === "clear" ? { op: "clear" } : arg === "split" ? { op: "split" } : arg === "merge-" ? { op: "merge", dir: 1 } : arg === "merge+" ? { op: "merge", dir: -1 } : { op: "color", color: arg!.slice(1) }); this.sig = ""; }
      else if (cmd === "link") ctx.linkSelection();
      else if (cmd === "dup") ctx.duplicate();
      else if (cmd === "del") ctx.remove();
    });
    root.addEventListener("keydown", e => {
      const t = e.target as HTMLInputElement;
      if (t.tagName === "TEXTAREA") {
        // Source TeX : Ctrl+Entrée applique (Entrée seule passe à la ligne).
        e.stopPropagation();
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); t.dispatchEvent(new Event("change", { bubbles: true })); }
        return;
      }
      if (t.tagName !== "INPUT" && t.tagName !== "SELECT") return;
      e.stopPropagation(); // les flèches et Suppr agissent sur le champ, pas sur la sélection
      if (e.key === "Enter") t.dispatchEvent(new Event("change", { bubbles: true }));
      else if (e.key === "Escape") { this.sig = ""; this.render(); }
    });
  }

  render(force = false): void {
    if (this.pressed) { this.late = true; return; }
    if (force) this.sig = "";
    const objs = this.ctx.selection();
    const ro = !this.ctx.editable();
    let sig = `${ro}|${this.ctx.codes().map(c => `${c.language},${c.size},${c.lineNumbers},${c.autoFormat}`).join(";")}`;
    sig += `|cell:${JSON.stringify(this.ctx.cell())}|t:${JSON.stringify(this.ctx.tcell())}|b:${JSON.stringify(this.ctx.bsel())}`;
    for (const o of objs) sig += `|${o.id}:${o.x},${o.y},${o.w},${o.h},${o.rot},${o.locked ? 1 : 0},${o.group ?? ""},${idOf(o.style)},${idOf(o.props)}`;
    // États : la vérification de leur machine dépend des autres états et des transitions.
    const m = selectedMachine(this.ctx.doc(), objs);
    if (m) for (const o of [...m.states, ...m.transitions.map(t => t.o)]) sig += `|m${o.id}:${idOf(o.props)}`;
    if (!objs.length) { const d = this.ctx.doc(); sig += `|doc:${isBlank(d)}|${d?.meta.title}|${d?.meta.author}|${JSON.stringify(d?.meta.fonts ?? null)}|${JSON.stringify(d?.meta.fields ?? null)}`; }
    if (sig === this.sig) return; // rien n'a changé : ne pas détruire un champ en cours de saisie
    this.sig = sig;
    if (this.typing) return;
    // Champ en cours (sections formule, graphique, arborescence) : le redessin lui rend le curseur.
    const active = document.activeElement as HTMLInputElement | null, key = active && this.root.contains(active) ? active.dataset.x : undefined;
    // Poignée d'un port (déplacé au clavier) : elle garde le focus, pour l'appui suivant.
    const grip = active?.matches(".pp-grip") ? active.closest<HTMLElement>("[data-port]")?.dataset.port : undefined;
    if (grip) queueMicrotask(() => [...this.root.querySelectorAll<HTMLElement>("[data-port]")].find(r => r.dataset.port === grip)?.querySelector<HTMLElement>(".pp-grip")?.focus());
    const from = key === undefined ? null : active!.selectionStart, to = key === undefined ? null : active!.selectionEnd;
    if (key !== undefined) queueMicrotask(() => {
      const next = this.root.querySelector<HTMLInputElement>(`[data-x="${key}"]`);
      next?.focus();
      if (from !== null && to !== null) next?.setSelectionRange(from, to);
    });
    if (!objs.length) {
      const d = this.ctx.doc(), f = d?.meta.fonts, dd = ro ? " disabled" : "";
      // Page blanche : de quoi commencer. Dès le premier objet, la section laisse la place.
      const start = isBlank(d) ? `<section class="pp-home"><h5>Démarrer</h5>
          <div class="pp-quick">
            <button data-a="toolText"${dd}>${icon("text")}<span>Texte</span><kbd>T</kbd></button>
            <button data-a="blocks"${dd}>${icon("block")}<span>Bloc</span><kbd>B</kbd></button>
            <button data-a="toolConnector"${dd}>${icon("connector")}<span>Fil</span><kbd>C</kbd></button>
            <button data-a="toolState"${dd}>${icon("state")}<span>État</span><kbd>S</kbd></button>
            <button data-a="toc"${dd} title="Sommaire à partir des titres (Titre 1, 2, 3)">${icon("document")}<span>Sommaire</span></button>
            <button data-a="insertMenu"${dd}>${icon("insert")}<span>Insérer…</span></button>
            <button data-a="help" title="Aide-mémoire des gestes et raccourcis">${icon("help")}<span>Aide</span><kbd>?</kbd></button>
          </div>
        </section>` : "";
      this.root.innerHTML = `<div class="ph-title"><span>Document</span></div>
        ${start}
        ${d ? `<section>
          <label class="pp-text"><span>Titre</span><input data-meta="title" value="${esc(d.meta.title)}"${dd}></label>
          <label class="pp-text"><span>Auteur</span><input data-meta="author" value="${esc(d.meta.author)}" placeholder="(aucun)"${dd}></label>
        </section>
        <section><h5>Champs <span>{{nom}}</span></h5>
          ${Object.entries(d.meta.fields ?? {}).map(([k, v]) => `<div class="pp-mf" data-mfk="${esc(k)}"><input data-mf="name" value="${esc(k)}" aria-label="Nom" spellcheck="false"${dd}><input data-mf="value" value="${esc(v)}" placeholder="valeur" aria-label="Valeur"${dd}><button data-mfa="del" class="danger" title="Supprimer le champ"${dd}>✕</button></div>`).join("")}
          <button data-mfa="add" class="pp-add" title="Pour en poser un sur la page : Insérer ▸ Champ"${dd}>+ Ajouter un champ</button>
        </section>
        <section><h5>Polices</h5>
          <div class="pp-font"><span>Texte</span><b style="font-family:'${esc(f?.sans ?? "SPEC Sans")}','SPEC Sans'">${esc(f?.sans ?? "Google Sans")}</b></div>
          <div class="pp-font"><span>Code</span><b style="font-family:'${esc(f?.mono ?? "SPEC Mono")}','SPEC Mono'">${esc(f?.mono ?? "IBM Plex Mono")}</b></div>
          <button data-a="fonts" class="pp-add"${dd}>Changer les polices…</button>
        </section>` : ""}`;
      foldSections(this.root);
      return;
    }
    const u = union(objs.map(boxOf))!;
    const single = objs.length === 1 ? objs[0]! : null;
    const locked = objs.every(o => o.locked), someLocked = objs.some(o => o.locked);
    const grouped = objs.some(o => o.group);
    const textH = single?.type === "text";
    const dis = (cond: boolean) => (cond || ro ? " disabled" : "");
    const shapes = objs.every(o => o.type === "shape") ? objs : [];
    const first = shapes[0];
    const kinds = new Set(shapes.map(o => shapeProps(o).shape));
    const kind = kinds.size === 1 ? [...kinds][0]! : null;
    const title = single ? (single.type === "shape" ? KIND_LABEL[shapeProps(single).shape] ?? "Forme" : TYPE_LABEL[single.type] ?? single.type) : `${objs.length} objets`;
    const canRotate = objs.every(o => !(o.type === "shape" && shapeProps(o).shape === "line") && !["connector", "state", "table", "instance", "math"].includes(o.type));
    const wire = objs.some(o => o.type === "connector");
    let styleHtml = "";
    if (first) {
      const st = shapeStyle(first), linear = [...kinds].every(isLinear), d = dis(false);
      const pick = (key: string, opts: [string, string][], cur: string) =>
        `<select data-s="${key}"${d}>${opts.map(([v, l]) => `<option value="${v}"${v === cur ? " selected" : ""}>${l}</option>`).join("")}</select>`;
      const heads = kind === "line" && single ? shapeProps(single).heads ?? { start: "none", end: "none" } : null;
      const hasLabel = [...kinds].some(k => labelFrame({ w: 10, h: 10, props: { shape: k } }));
      styleHtml = `<section><h5>Style</h5>
        ${linear ? "" : `<div class="pp-field"><span>Fond</span>${swatches("fill", FILLS, st.fill, true, d)}</div>
        <label class="pp-line"><span>Opacité du fond</span><input data-n="fillOpacity" type="number" min="0" max="100" step="5" value="${Math.round(st.fillOpacity * 100)}"${d}><i>%</i></label>`}
        <div class="pp-field"><span>Contour</span>${swatches("stroke", STROKES, st.stroke, !linear, d)}</div>
        <div class="pp-grid2">
          <label><span>Épaisseur</span>${pick("strokeWidth", STROKE_WIDTHS.map(w => [String(w), `${String(w).replace(".", ",")} mm`]), String(st.strokeWidth))}</label>
          <label><span>Trait</span>${pick("dash", DASHES, st.dash)}</label>
        </div>
        ${heads ? `<div class="pp-grid2 heads"><label><span>Début</span>${pick("head:start", HEADS, heads.start)}</label><label><span>Fin</span>${pick("head:end", HEADS, heads.end)}</label></div>` : ""}
        ${kind && WITH_RADIUS.has(kind) ? `<label class="pp-line"><span>Rayon</span><input data-n="radius" type="number" min="0" max="50" step="0.5" value="${fmt(st.radius)}"${d}><i>mm</i></label>` : ""}
        <label class="pp-line"><span>Opacité</span><input data-n="opacity" type="number" min="5" max="100" step="5" value="${Math.round(st.opacity * 100)}"${d}><i>%</i></label>
        ${hasLabel ? `<div class="pp-field"><span>Texte de l'étiquette <button class="pp-auto${st.textColor === null ? " on" : ""}" data-s="textColor" data-v=""${d}>Auto</button></span>${swatches("textColor", STROKES, st.textColor, false, d)}</div>` : ""}
      </section>`;
    }
    // Ce qui est propre à l'objet d'abord ; ce que tous partagent (taille du texte, position) ensuite.
    this.root.innerHTML = `
      <div class="ph-title"><span>${title}</span>${grouped ? `<span class="tag">groupe</span>` : ""}</div>
      ${variantSection(objs, dis(false))}
      ${styleHtml}
      ${blockSections(objs, dis(false), swatches)}
      ${connectorSections(this.ctx.doc(), objs, dis(false), swatches)}
      ${stateSections(this.ctx.doc(), objs, dis(false), swatches)}
      ${this.ctx.componentHtml(single, dis(false))}
      ${this.ctx.verilogHtml(single, dis(false))}
      ${single?.type === "text" ? this.textSection(single, dis(false)) : ""}
      ${single?.type === "timing" ? timingSection(single, this.ctx.tcell(), this.ctx.bus(), dis(false)) : ""}
      ${single?.type === "asmpipe" ? asmPipeSection(single, dis(false)) : ""}
      ${objectSection(single, dis(false))}
      ${single?.type === "bitfield" ? bitfieldSection(single, this.ctx.bsel(), dis(false)) : ""}
      ${codeSection(this.ctx.codes(), dis(false))}
      ${captionSection(single, dis(false))}
      ${tocSection(single, dis(false))}
      ${tableSections(single?.type === "table" ? single : null, this.ctx.cell(), dis(false), swatches)}
      ${lettering(this.ctx.doc(), objs, dis(false))}
      <section><h5>Position et taille <span>mm</span></h5>
        <div class="pp-grid">
          <label><span>X</span><input data-g="x" type="number" step="1" value="${mm(u.x)}"${dis(locked)}></label>
          <label><span>Y</span><input data-g="y" type="number" step="1" value="${mm(u.y)}"${dis(locked)}></label>
          <label><span>L</span><input data-g="w" type="number" step="1" min="1" value="${mm(u.w)}"${dis(!single || locked || wire || single?.type === "instance" || single?.type === "filetree")}></label>
          <label title="${textH ? "La hauteur d'un texte suit son contenu" : ""}"><span>H</span><input data-g="h" type="number" step="1" min="1" value="${mm(u.h)}"${dis(!single || locked || textH || wire || ["table", "instance", "code", "math", "filetree"].includes(single?.type ?? ""))}></label>
        </div>
        ${canRotate ? `<label class="pp-line"><span>Rotation</span><input data-r="rot" type="number" step="1" min="-180" max="180" value="${fmt(objs[0]!.rot)}"${dis(locked)}><i>°</i></label>` : ""}
        <label class="pp-chk"><input type="checkbox" data-l="lock"${locked ? " checked" : ""}${someLocked && !locked ? " data-mixed" : ""}${ro ? " disabled" : ""}> Verrouillé <kbd>Ctrl+L</kbd></label>
      </section>`;
    foldSections(this.root);
    this.root.querySelectorAll<HTMLButtonElement>("[data-p]").forEach(b => { if (ro) b.disabled = true; });
  }

  /** Applique le champ en cours de saisie sans le quitter (enregistrement du document). */
  commit(): void {
    const t = document.activeElement as HTMLInputElement | null;
    if (!t || !this.root.contains(t) || !t.matches("input:not([type=checkbox]):not([type=color]),textarea")) return;
    const probe = t.tagName + [...t.attributes].filter(a => a.name.startsWith("data-")).map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join("");
    const nth = [...this.root.querySelectorAll(probe)].indexOf(t), from = t.selectionStart, to = t.selectionEnd;
    t.dispatchEvent(new Event("change", { bubbles: true }));
    this.render(); // tout de suite : redessiné plus tard, le panneau emporterait le curseur
    if (t.isConnected) return;
    const next = this.root.querySelectorAll<HTMLInputElement>(probe)[nth];
    next?.focus();
    if (from !== null && to !== null) next?.setSelectionRange(from, to);
    else if (next?.type === "number") {
      // Un champ de nombre ne dit pas où est son curseur : à la fin, pour que « 12 » puis « 5 » donne 125 et non 512.
      next.type = "text";
      next.setSelectionRange(next.value.length, next.value.length);
      next.type = "number";
    }
  }

  /** Donne le focus au titre du bloc sélectionné (double-clic, Entrée). */
  focusTitle(): void {
    // Double-clic sur un bloc, un fil… : le panneau masqué se rouvre pour montrer le champ.
    if (document.body.classList.contains("noprops")) document.querySelector<HTMLElement>("#propsbtn")?.click();
    this.sig = "";
    this.render();
    const i = this.root.querySelector<HTMLInputElement>('[data-b="title"],[data-cl],[data-tc],[data-st="name"],textarea[data-x],input.op-in,[data-cap="text"],[data-tv="label"],[data-tm="signals"],[data-bfr="name"]');
    i?.focus();
    i?.select();
  }

  /** Police, corps et couleur d'une zone de texte (J15). */
  private textSection(o: SpecObject, dis: string): string {
    const d = this.ctx.doc(), st = o.style as { font?: string; textSize?: number; textColor?: string | null };
    const fam = d ? docFamilies(d) : null;
    const name = st.font && fam ? fam[st.font as "x1"] : fam?.sans ?? "Google Sans";
    const names = this.ctx.fontNames();
    return `<section><h5>Texte</h5>
      <label class="pp-text"><span>Police</span><input data-tf list="tf-list" value="${esc(name)}" spellcheck="false"${dis}>
        <datalist id="tf-list">${[fam?.sans ?? "Google Sans", ...names].map(n => `<option value="${esc(n)}">`).join("")}</datalist></label>
      <label class="pp-chk2" title="Le texte qui dépasse la marge du bas continue en haut des pages suivantes (pages ajoutées si besoin)"><input type="checkbox" data-tfl${o.props.flow ? " checked" : ""}${dis}> Suite sur les pages suivantes${Array.isArray(o.props.breaks) && o.props.breaks.length ? ` <i>(${o.props.breaks.length + 1} pages)</i>` : ""}</label>
      <label class="pp-line"><span>Taille</span><input data-ts type="number" min="4" max="96" step="0.5" value="${st.textSize ?? 10.5}"${dis}><i>pt</i></label>
      <div class="pp-field"><span>Couleur <button class="pp-auto${st.textColor ? "" : " on"}" data-s="textColor" data-v=""${dis}>Auto</button></span>${swatches("textColor", STROKES, st.textColor ?? null, false, dis)}</div>
    </section>`;
  }

  private applyStyle(key: string, v: string | null): void {
    rememberColor(v);
    if (key === "cellText") {
      // Couleur du texte des cases choisies (marque de couleur sur tout leur texte).
      this.ctx.tableEdit((p, c) => (c ? formatCells(p, c.r1, c.c1, c.r2, c.c2, { op: "color", color: v }) : p));
      this.sig = "";
      return;
    }
    if (key === "cellFill") {
      // Fond des cellules sélectionnées (propriété de la cellule, pas un style du tableau).
      this.ctx.tableEdit((p, c) => (c ? setCells(p, c.r1, c.c1, c.r2, c.c2, { fill: v }) : p));
      this.sig = "";
      return;
    }
    this.ctx.setStyle({ [key]: v });
    this.sig = "";
  }

  private onChange(e: Event): void {
    const t = e.target as HTMLInputElement;
    if (t.dataset.meta) { this.ctx.setMeta({ [t.dataset.meta]: t.value }); this.sig = ""; return; }
    if (t.dataset.mf) {
      // Champ personnalisé : renommé (nom nettoyé, ordre gardé) ou valeur changée.
      const old = t.closest<HTMLElement>("[data-mfk]")!.dataset.mfk!, cur = this.ctx.doc()?.meta.fields ?? {};
      const name = t.dataset.mf === "name" ? (t.value.trim().replace(/[^\w-]+/g, "_").replace(/^([^A-Za-z_])/, "_$1").slice(0, 40) || old) : old;
      const next = Object.fromEntries(Object.entries(cur).map(([k, v]) => (k === old ? [name, t.dataset.mf === "value" ? t.value : v] : [k, v])));
      this.ctx.setMeta({ fields: next });
      this.sig = "";
      return;
    }
    if (t.hasAttribute("data-tf")) { this.ctx.textFont(t.value); this.sig = ""; return; }
    if (t.dataset.tv !== undefined) {
      // Valeur de bus : appliquée aux cycles choisis (avec la couleur choisie).
      const b = this.ctx.bus(t.dataset.tv === "label" ? t.value : undefined, t.dataset.tv === "color" ? t.value : undefined);
      if (this.ctx.tcell()) this.ctx.timingEdit({ op: "set", ch: b.color, label: b.label });
      this.sig = "";
      return;
    }
    if (t.hasAttribute("data-tbw")) {
      const v = Math.max(0.05, Math.min(2, Math.round((t.valueAsNumber || 0.2) * 100) / 100));
      this.ctx.setStyle({ borderWidth: v === 0.2 ? null : v });
      this.sig = "";
      return;
    }
    if (t.dataset.bfr) {
      this.ctx.bitfieldEdit(t.dataset.bfr === "name" ? { op: "name", name: t.value.trim() } : { op: "value", value: t.value.trim() });
      this.sig = "";
      return;
    }
    if (t.dataset.bf === "size") {
      if (Number.isFinite(t.valueAsNumber)) this.ctx.bitfieldEdit({ op: "size", bits: t.valueAsNumber });
      this.sig = "";
      return;
    }
    if (t.dataset.bf) {
      const r = bitfieldChange(t);
      if (r.patch) this.ctx.setProps(r.patch);
      if (r.error) this.ctx.flash(r.error);
      this.sig = "";
      return;
    }
    if (t.dataset.tn !== undefined) { this.ctx.timingEdit({ op: "rename", name: t.value.trim() }); this.sig = ""; return; }
    if (t.dataset.tm) {
      const k = t.dataset.tm;
      if (k === "signals") {
        const v = t.value.trim();
        try {
          const signals = v.startsWith("{") ? parseWaveDrom(v) : textToSignals(t.value);
          this.ctx.setProps({ signals });
        } catch (err) { this.ctx.flash(`WaveDrom : ${(err as Error).message}`); }
      } else if (k === "cycleW") this.ctx.setProps({ cycleW: Math.max(2, Math.min(60, t.valueAsNumber || 8)) });
      else this.ctx.setProps({ [k]: (t as HTMLInputElement).checked || undefined });
      this.sig = "";
      return;
    }
    if (t.hasAttribute("data-tfl")) {
      this.ctx.setProps({ flow: (t as HTMLInputElement).checked || undefined });
      this.sig = "";
      return;
    }
    if (t.hasAttribute("data-ts")) {
      const v = Math.max(4, Math.min(96, Math.round((t.valueAsNumber || 10.5) * 2) / 2));
      this.ctx.setStyle({ textSize: v === 10.5 ? null : v });
      this.sig = "";
      return;
    }
    if (t.dataset.cap || t.dataset.toc) {
      const k = t.dataset.cap ?? t.dataset.toc!;
      let v = t.value;
      if (k === "label") v = v.trim().replace(/[^\w.-]+/g, "-") || "fig";
      if (k === "numbered") { this.ctx.setProps({ numbered: (t as HTMLInputElement).checked || undefined }); this.sig = ""; return; }
      if (k === "depth") { this.ctx.setProps({ depth: Number(v) === 2 ? undefined : Number(v) }); this.sig = ""; return; }
      this.ctx.setProps({ [k]: v });
      this.sig = "";
      return;
    }
    if (t.dataset.ck || t.dataset.mk) {
      const r = richChange(t);
      if (r) this.ctx.richEdit(r.kind, r.patch);
      this.sig = "";
      return;
    }
    if (t.dataset.cp) {
      this.ctx.componentParam(t.dataset.cp, t.value);
      this.sig = "";
      return;
    }
    if (t.dataset.tw) {
      const i = Number(t.dataset.tw), v = t.valueAsNumber;
      if (Number.isFinite(v)) this.ctx.tableEdit(p => setColWidth(p, i, v));
      this.sig = "";
      return;
    }
    if (t.dataset.tt) {
      const k = t.dataset.tt;
      const v = k === "zebra" || k === "split" ? (t.checked || undefined) : k === "headerRows" ? Math.max(0, Math.round(t.valueAsNumber) || 0) : t.value;
      this.ctx.tableEdit(p => {
        const q = { ...p, [k]: v } as TableProps;
        if (k === "headerRows") { const [top, end] = gridSpan(p); q.headerRows = Math.min(top + q.headerRows, end); }
        if (v === undefined) delete (q as unknown as Record<string, unknown>)[k];
        return q;
      });
      this.sig = "";
      return;
    }
    if (t.dataset.st) {
      const patch = stateChange(t);
      if (patch) this.ctx.setBlock(patch);
      this.sig = "";
      return;
    }
    if (t.dataset.ch || t.hasAttribute("data-cl") || t.hasAttribute("data-ct") || t.hasAttribute("data-tb") || t.hasAttribute("data-tc") || t.hasAttribute("data-ta")) {
      let patch = connectorChange(t);
      const o = this.ctx.selection()[0];
      if (patch && "__heads" in patch && o) {
        const [k, v] = patch.__heads as [string, string];
        patch = { heads: { ...connectorProps(o).heads, [k]: v } };
      }
      if (patch) this.ctx.setProps(patch);
      this.sig = "";
      return;
    }
    if (t.dataset.b || t.dataset.pf || t.dataset.sl || t.dataset.so) {
      const o = this.ctx.selection()[0];
      const patch = o ? blockChange(t, o) : null;
      if (patch) this.ctx.setBlock(patch);
      this.sig = "";
      return;
    }
    if (t.dataset.g) {
      const v = t.valueAsNumber;
      if (Number.isFinite(v)) this.ctx.setGeometry(t.dataset.g as "x" | "y" | "w" | "h", v);
      this.sig = "";
    } else if (t.dataset.r) {
      const v = t.valueAsNumber;
      if (Number.isFinite(v)) this.ctx.setRotation(v);
      this.sig = "";
    } else if (t.dataset.n) {
      const v = t.valueAsNumber;
      if (!Number.isFinite(v)) return;
      const k = t.dataset.n;
      this.ctx.setStyle({ [k]: k === "radius" ? Math.max(0, Math.min(50, v)) : Math.max(k === "opacity" ? 0.05 : 0, Math.min(1, v / 100)) });
      this.sig = "";
    } else if (t.dataset.c) {
      this.applyStyle(t.dataset.c, t.value.toUpperCase());
    } else if (t.tagName === "SELECT" && t.dataset.s) {
      const key = t.dataset.s, v = t.value;
      if (key.startsWith("head:")) {
        const o = this.ctx.selection()[0];
        if (!o || o.type !== "shape") return;
        this.ctx.setProps({ heads: { start: "none", end: "none", ...shapeProps(o).heads, [key.slice(5)]: v } });
      } else this.ctx.setStyle({ [key]: key === "strokeWidth" ? Number(v) : key === "headScale" || key === "textScale" ? (Number(v) === 1 ? null : Number(v)) : v });
      this.sig = "";
    } else if (t.dataset.l === "lock") {
      this.ctx.setLocked(t.checked);
      this.sig = "";
    }
  }
}
