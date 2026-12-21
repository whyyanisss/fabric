import type { Page, SpecDocument, SpecObject } from "../../core/model/types.ts";
import { objectsOutside } from "../../core/model/pageOps.ts";
import { fontEpoch, type FontSet } from "../../core/text/fonts.ts";
import type { ObjectCache } from "./objectCache.ts";
import { itemTransform } from "./render.ts";
import { bindFields, contentPages, fieldValues, flowObjects, hasFields, isMaster, masterOf, type Values } from "../../core/docs/docfields.ts";

/** 1 mm à 100 % : taille physique réelle à l'écran (96 px par pouce CSS). */
export const PX_PER_MM = 96 / 25.4;
const SVG_NS = "http://www.w3.org/2000/svg";
/** Marge de pré-rendu autour de la vue, en hauteurs de vue. */
const OVERSCAN = 1;

export interface WorkspaceContext {
  doc(): SpecDocument | null;
  fonts(): FontSet | null;
  zoom(): number;
  /** Objet en cours d'édition de texte (masqué sous la surcouche). */
  editingId(): string | null;
  objects: ObjectCache;
  onCurrentPage(pageId: string): void;
  /** Appelé après chaque mise à jour des feuilles (redessin de la sélection). */
  onRefreshed(): void;
  /** Après le redessin qui suit un défilement (il efface les aperçus d'un geste en cours). */
  onScrolled(): void;
  /** Clic sur l'avertissement d'une page (objets hors page). */
  onWarning(pageId: string, x: number, y: number): void;
}

interface Entry {
  g: SVGGElement;
  key: string;
  /** Transformation appliquée (position et rotation). */
  tf: string;
}

interface Slot {
  wrap: HTMLElement;
  label: HTMLElement;
  svg: SVGSVGElement;
  bg: SVGGElement;
  /** Page modèle (en-tête, pied, cartouche) : dessinée sous les objets, non sélectionnable. */
  master: SVGGElement;
  masterSig: string;
  objs: SVGGElement;
  /** Calque d'interface (sélection, guides, lasso) : jamais exporté, hors du rendu des objets. */
  overlay: SVGSVGElement;
  entries: Map<string, Entry>;
  bgSig: string;
  mounted: boolean;
}

/**
 * Zone de travail : les pages en colonne, à leur taille physique × zoom.
 *
 * - VIRTUALISÉE : toutes les feuilles existent (barre de défilement exacte) ; seules celles proches de la vue
 *   reçoivent leur contenu.
 * - RENDU RETENU : un `<g>` par objet, identifié par son id. Un objet n'est redessiné que si son rendu change
 *   (clé du cache) ; un déplacement ne modifie que sa translation ; l'ordre d'empilement est réconcilié par
 *   déplacements de nœuds.
 * - GLISSER : les objets saisis passent dans un calque dont seule la translation change à chaque image.
 */
export class Workspace {
  private readonly slots = new Map<string, Slot>();
  private current: string | null = null;
  private raf = 0;
  private drag: { slot: Slot; layer: SVGGElement; ids: string[]; copy: boolean } | null = null;
  private readonly ws: HTMLElement;
  private readonly pagesEl: HTMLElement;
  private readonly ctx: WorkspaceContext;

  constructor(ws: HTMLElement, pagesEl: HTMLElement, ctx: WorkspaceContext) {
    this.ws = ws;
    this.pagesEl = pagesEl;
    this.ctx = ctx;
    ws.addEventListener("scroll", () => this.schedule(), { passive: true });
    new ResizeObserver(() => this.schedule()).observe(ws);
  }

  get currentPageId(): string | null {
    return this.current;
  }

  /** px écran par mm. */
  get scale(): number {
    return PX_PER_MM * this.ctx.zoom();
  }

  /** Nombre de pages dont le contenu est monté (mesure de la virtualisation). */
  get mounted(): number {
    let n = 0;
    for (const s of this.slots.values()) if (s.mounted) n++;
    return n;
  }

  wrapOf(pageId: string): HTMLElement | null {
    return this.slots.get(pageId)?.wrap ?? null;
  }

  overlayOf(pageId: string): SVGSVGElement | null {
    return this.slots.get(pageId)?.overlay ?? null;
  }

  /** Élément SVG d'un objet (s'il est monté). */
  objectEl(id: string): SVGGElement | null {
    for (const s of this.slots.values()) { const e = s.entries.get(id); if (e) return e.g; }
    return null;
  }

  /** Page sous un point écran et coordonnées locales (mm) ; la page la plus proche si le point est entre deux. */
  pageAt(clientX: number, clientY: number, nearest = false): { pageId: string; x: number; y: number; inside: boolean } | null {
    const k = this.scale;
    let best: { pageId: string; x: number; y: number; inside: boolean; d: number } | null = null;
    for (const [id, s] of this.slots) {
      const r = s.svg.getBoundingClientRect();
      const inside = clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
      const d = inside ? 0 : Math.max(0, r.top - clientY, clientY - r.bottom);
      if (inside || (nearest && (!best || d < best.d))) {
        best = { pageId: id, x: (clientX - r.left) / k, y: (clientY - r.top) / k, inside, d };
        if (inside) break;
      }
    }
    return best;
  }

  /** Point écran (px) d'un point d'une page (mm) : inverse de toPage. */
  toClient(pageId: string, x: number, y: number): { x: number; y: number } {
    const s = this.slots.get(pageId);
    const r = s ? s.svg.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: r.left + x * this.scale, y: r.top + y * this.scale };
  }

  /** Coordonnées locales (mm) d'un point écran dans une page donnée. */
  toPage(pageId: string, clientX: number, clientY: number): { x: number; y: number } {
    const s = this.slots.get(pageId);
    const r = s ? s.svg.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: (clientX - r.left) / this.scale, y: (clientY - r.top) / this.scale };
  }

  /** Réconcilie les feuilles avec le document (ordre, tailles, étiquettes), puis le contenu visible. */
  render(): void {
    const doc = this.ctx.doc();
    if (!doc) {
      this.pagesEl.replaceChildren();
      this.slots.clear();
      return;
    }
    const zoom = this.ctx.zoom();
    const live = new Set(doc.pages.map(p => p.id));
    for (const [id, s] of this.slots) if (!live.has(id)) { s.wrap.remove(); this.slots.delete(id); }
    const content = contentPages(doc);
    doc.pages.forEach((p, i) => {
      let s = this.slots.get(p.id);
      if (!s) { s = this.createSlot(p.id); this.slots.set(p.id, s); }
      if (this.pagesEl.children[i] !== s.wrap) this.pagesEl.insertBefore(s.wrap, this.pagesEl.children[i] ?? null);
      const out = objectsOutside(doc, p);
      const head = isMaster(p) ? `Page modèle · ${p.name}` : `${content.indexOf(p) + 1} / ${content.length} · ${p.name}${masterOf(doc, p) ? ` · modèle « ${masterOf(doc, p)!.name} »` : ""}`;
      s.label.textContent = `${head} · ${formatLabel(p)}${out ? ` · ⚠ ${out} objet${out > 1 ? "s" : ""} hors page — régler` : ""}`;
      s.wrap.classList.toggle("master", isMaster(p));
      s.label.classList.toggle("warn", out > 0);
      const w = String(p.size.w * PX_PER_MM * zoom), h = String(p.size.h * PX_PER_MM * zoom);
      if (s.svg.getAttribute("width") !== w || s.svg.getAttribute("height") !== h) {
        for (const el of [s.svg, s.overlay]) {
          el.setAttribute("width", w);
          el.setAttribute("height", h);
          el.setAttribute("viewBox", `0 0 ${p.size.w} ${p.size.h}`);
        }
      }
    });
    this.refresh();
  }

  /** Recalcule la page courante et le contenu des feuilles visibles. */
  refresh(): void {
    const doc = this.ctx.doc(), fonts = this.ctx.fonts();
    if (!doc || !fonts) return;
    const vTop = this.ws.scrollTop, vH = this.ws.clientHeight, mid = vTop + vH / 2;
    const lo = vTop - OVERSCAN * vH, hi = vTop + vH + OVERSCAN * vH;
    const editing = this.ctx.editingId();
    const editingPage = editing ? doc.objects[editing]?.page ?? null : null;
    const values = fieldValues(doc); // champs ({{page}}, {{section}}…) : une fois par rafraîchissement
    let best: { id: string; d: number } | null = null;
    for (const p of doc.pages) {
      const s = this.slots.get(p.id);
      if (!s) continue;
      const top = s.wrap.offsetTop, bottom = top + s.wrap.offsetHeight;
      const d = mid < top ? top - mid : mid > bottom ? mid - bottom : 0;
      if (!best || d < best.d) best = { id: p.id, d };
      const visible = (bottom >= lo && top <= hi) || p.id === editingPage || this.drag?.slot === s;
      if (!visible) { this.unmount(s); continue; }
      this.paint(s, p, doc, fonts, editing, values.get(p.id) ?? {});
    }
    if (best && best.id !== this.current) {
      this.current = best.id;
      this.ctx.onCurrentPage(best.id);
    }
    this.ctx.onRefreshed();
  }

  /** Force le redessin du fond (changement de zoom, de grille). */
  invalidate(): void {
    for (const s of this.slots.values()) s.bgSig = "";
  }

  scrollToPage(pageId: string, smooth = true): void {
    const s = this.slots.get(pageId);
    if (!s) return;
    this.ws.scrollTo({ top: Math.max(0, s.wrap.offsetTop - 28), behavior: smooth ? "smooth" : "auto" });
  }

  /** Centre horizontalement la page donnée (ouverture, page plus étroite que les autres). */
  centerHorizontally(pageId: string): void {
    const s = this.slots.get(pageId);
    if (s) this.ws.scrollLeft = s.wrap.offsetLeft + s.wrap.offsetWidth / 2 - this.ws.clientWidth / 2;
  }

  /* ---------- Glisser ---------- */

  /**
   * Place les objets saisis dans un calque de glisser (au premier plan pendant le geste). `copy` : ce sont des
   * clones qui se déplacent, les originaux restent en place (Alt+glisser).
   */
  beginDrag(pageId: string, ids: string[], copy = false): void {
    this.endDrag();
    const s = this.slots.get(pageId);
    if (!s) return;
    const layer = document.createElementNS(SVG_NS, "g") as SVGGElement;
    layer.classList.add("dragging");
    for (const id of ids) {
      const e = s.entries.get(id);
      if (e) layer.append(copy ? e.g.cloneNode(true) : e.g);
    }
    s.objs.append(layer);
    this.drag = { slot: s, layer, ids, copy };
  }

  /** Translation du calque de glisser (mm) : une seule écriture d'attribut par image, quel que soit le nombre d'objets. */
  dragTo(dx: number, dy: number): void {
    this.drag?.layer.setAttribute("transform", `translate(${dx} ${dy})`);
  }

  /** Remet les objets à leur place dans l'ordre d'empilement (la réconciliation suivante les repositionne). */
  endDrag(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.copy) for (const g of [...d.layer.children]) d.slot.objs.append(g);
    d.layer.remove();
    const doc = this.ctx.doc(), p = doc?.pages.find(x => this.slots.get(x.id) === d.slot);
    if (doc && p) this.reorderNodes(d.slot, p);
  }

  /** Aperçu d'un objet modifié (redimensionnement en cours) sans toucher au document. */
  preview(o: SpecObject): void {
    const fonts = this.ctx.fonts();
    if (!fonts) return;
    for (const s of this.slots.values()) {
      const e = s.entries.get(o.id);
      if (!e) continue;
      const r = this.ctx.objects.get(o, fonts);
      if (r && r.key !== e.key) { e.g.innerHTML = r.inner; e.key = r.key; }
      const tf = itemTransform({ ...o, h: r?.h ?? o.h });
      if (e.tf !== tf) { e.g.setAttribute("transform", tf); e.tf = tf; }
    }
  }

  /* ---------- Interne ---------- */

  private paint(s: Slot, p: Page, doc: SpecDocument, fonts: FontSet, editing: string | null, values: Values): void {
    const grid = doc.settings.grid.visible ? doc.settings.grid.size : 0;
    const bgSig = `${p.size.w}|${p.size.h}|${p.margins.join(",")}|${grid}`;
    if (s.bgSig !== bgSig) { s.bg.innerHTML = pageBackground(p, grid); s.bgSig = bgSig; }
    s.mounted = true;
    // Page modèle : objets (champs remplacés pour cette page) dessinés sous la page, redessinés s'ils changent.
    // Même calque pour les suites des tableaux des pages précédentes (J12) : dessinées dessous, non sélectionnables.
    const master = masterOf(doc, p);
    const under: SpecObject[] = [];
    if (master) for (const id of master.order) { const o = doc.objects[id]; if (o) under.push(hasFields(o) ? bindFields(o, values) : o); }
    under.push(...(editing && p.continues === editing ? [] : flowObjects(doc, p))); // en édition, le texte entier recouvre ses parties
    let msig = under.length ? `${fontEpoch.n}|` : "";
    for (const o of under) msig += `${o.id}@${o.x},${o.y},${o.rot},${o.hidden ? 1 : 0}:${this.ctx.objects.keyOf(o)}|`;
    if (s.masterSig !== msig) {
      let html = "";
      for (const o of under) {
        const r = this.ctx.objects.get(o, fonts);
        if (r) html += `<g transform="${itemTransform({ ...o, h: r.h })}">${r.inner}</g>`;
      }
      s.master.innerHTML = html;
      s.masterSig = msig;
    }
    const seen = new Set<string>();
    for (const id of p.order) {
      const o0 = doc.objects[id];
      // Champs : rendu de la copie où ils sont remplacés (la source reste {{page}} dans le document).
      const o = o0 && hasFields(o0) ? bindFields(o0, values) : o0;
      const r = o ? this.ctx.objects.get(o, fonts) : null;
      if (!o || !r) continue;
      seen.add(id);
      let e = s.entries.get(id);
      if (!e) {
        const g = document.createElementNS(SVG_NS, "g") as SVGGElement;
        g.dataset.id = id;
        e = { g, key: "", tf: "" };
        s.entries.set(id, e);
        s.objs.append(g);
      }
      if (e.key !== r.key) { e.g.innerHTML = r.inner; e.key = r.key; }
      const tf = itemTransform({ ...o, h: r.h });
      if (e.tf !== tf) { e.g.setAttribute("transform", tf); e.tf = tf; }
      e.g.setAttribute("class", `obj ${o.type}${o.locked ? " locked" : ""}${id === editing ? " editing" : ""}`);
    }
    for (const [id, e] of s.entries) if (!seen.has(id)) { e.g.remove(); s.entries.delete(id); }
    if (this.drag?.slot !== s) this.reorderNodes(s, p);
  }

  /** Ordre des nœuds = ordre d'empilement (seuls les nœuds mal placés sont déplacés). */
  private reorderNodes(s: Slot, p: Page): void {
    let i = 0;
    for (const id of p.order) {
      const e = s.entries.get(id);
      if (!e) continue;
      if (s.objs.children[i] !== e.g) s.objs.insertBefore(e.g, s.objs.children[i] ?? null);
      i++;
    }
  }

  private unmount(s: Slot): void {
    if (!s.mounted) return;
    s.objs.replaceChildren();
    s.entries.clear();
    s.bg.replaceChildren();
    s.bgSig = "";
    s.master.replaceChildren();
    s.masterSig = "";
    s.mounted = false;
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.refresh();
      this.ctx.onScrolled();
    });
  }

  private createSlot(id: string): Slot {
    const wrap = document.createElement("section");
    wrap.className = "pagewrap";
    wrap.dataset.page = id;
    const label = document.createElement("div");
    label.className = "plabel";
    label.addEventListener("click", e => { if (label.classList.contains("warn")) { e.stopPropagation(); this.ctx.onWarning(id, e.clientX, e.clientY); } });
    const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
    svg.classList.add("page");
    const bg = document.createElementNS(SVG_NS, "g") as SVGGElement;
    bg.classList.add("bg");
    const master = document.createElementNS(SVG_NS, "g") as SVGGElement;
    master.classList.add("master");
    const objs = document.createElementNS(SVG_NS, "g") as SVGGElement;
    objs.classList.add("objs");
    svg.append(bg, master, objs);
    const overlay = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
    overlay.classList.add("overlay");
    wrap.append(label, svg, overlay);
    return { wrap, label, svg, bg, master, masterSig: "", objs, overlay, entries: new Map(), bgSig: "", mounted: false };
  }
}

export function formatLabel(p: Page): string {
  if (p.format === "custom") return `${+p.size.w.toFixed(1)} × ${+p.size.h.toFixed(1)} mm`;
  return `${p.format} ${p.orientation === "portrait" ? "portrait" : "paysage"}`;
}

/** Fond de page : grille (dans la zone utile) et marges. Jamais exporté. */
function pageBackground(p: Page, grid: number): string {
  const [mt, mr, mb, ml] = p.margins;
  const iw = p.size.w - ml - mr, ih = p.size.h - mt - mb;
  let s = "";
  if (grid > 0 && iw > 0 && ih > 0) {
    s += `<defs><pattern id="g-${p.id}" width="${grid}" height="${grid}" patternUnits="userSpaceOnUse" x="${ml}" y="${mt}">`
      + `<circle cx="0" cy="0" r="${Math.min(0.22, grid / 12)}" class="gdot"/></pattern></defs>`
      + `<rect x="${ml}" y="${mt}" width="${iw}" height="${ih}" fill="url(#g-${p.id})"/>`;
  }
  if (iw > 0 && ih > 0) s += `<rect class="margin" x="${ml}" y="${mt}" width="${iw}" height="${ih}"/>`;
  return s;
}
