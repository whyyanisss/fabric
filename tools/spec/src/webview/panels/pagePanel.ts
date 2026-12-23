import type { Page, SpecDocument } from "../../core/model/types.ts";
import type { FontSet } from "../../core/text/fonts.ts";
import type { ObjectCache } from "../canvas/objectCache.ts";
import { formatLabel } from "../canvas/workspace.ts";
import { showMenu, type MenuItem } from "../dialogs/menu.ts";
import { contentPages, headings, isMaster, masterOf, masterPages, type MasterKind } from "../../core/docs/docfields.ts";
import { masterMenuItem } from "./docPanel.ts";
import { outlineRows } from "../../core/docs/outline.ts";
import { icon } from "../app/icons.ts";

export interface PagePanelContext {
  doc(): SpecDocument | null;
  fonts(): FontSet | null;
  editable(): boolean;
  currentPageId(): string | null;
  objects: ObjectCache;
  goTo(pageId: string): void;
  insert(index: number): void;
  duplicate(pageId: string): void;
  remove(pageId: string): void;
  move(pageId: string, to: number): void;
  rename(pageId: string, name: string): void;
  setup(pageId: string): void;
  /** Applique une page modèle (null : aucune) à des pages. */
  setMaster(pageIds: string[], masterId: string | null): void;
  /** Nouvelle page modèle standard, aux dimensions de la page donnée, appliquée aux pages qui n'en ont pas. */
  newMaster(likeId: string, kind: MasterKind): void;
  /** Choix d'une page de garde, ajoutée en tête du document. */
  cover(): void;
  /** Plan : montre et sélectionne la zone de texte d'un titre. */
  reveal(objId: string): void;
  /** Plan : masque ou montre, sur la page et à l'export, la section d'un titre (bloc `block` du texte `objId`). */
  toggleHidden(objId: string, block: number): void;
}

const THUMB_W = 150; // px

interface Card {
  el: HTMLElement;
  thumb: SVGSVGElement;
  name: HTMLElement;
  meta: HTMLElement;
  shown: string | null;
}

/**
 * Panneau « Pages » : vignettes réelles (même scène que la page, dessinée en réduction), page courante
 * surlignée, glisser pour réordonner, double-clic pour renommer, menu contextuel. Les vignettes ne sont dessinées
 * que lorsqu'elles deviennent visibles dans le panneau.
 */
export class PagePanel {
  private readonly cards = new Map<string, Card>();
  private readonly list: HTMLElement;
  private readonly outline: HTMLElement;
  private outlineKey = "";
  /** Titres repliés dans le plan (`objet:bloc`) : affichage seulement, le document n'en sait rien. */
  private readonly collapsed = new Set<string>();
  private readonly io: IntersectionObserver;
  private readonly visible = new Set<string>();
  private drag: { id: string; y0: number; active: boolean; to: number; pointer: number } | null = null;
  private readonly marker: HTMLElement;
  private readonly ctx: PagePanelContext;

  constructor(root: HTMLElement, ctx: PagePanelContext) {
    this.ctx = ctx;
    root.innerHTML = `<div class="ph-title ptabs" role="tablist"><button data-tab="pages" role="tab" aria-selected="true">Pages</button><button data-tab="objs" role="tab" aria-selected="false" title="Objets de la page : choisir, masquer, verrouiller, ordonner">Objets</button><span class="grow"></span><button data-pp="add" title="Ajouter une page à la fin" aria-label="Ajouter une page à la fin">+</button></div><div class="plist" role="listbox" aria-label="Pages"></div>
      <div class="ph-title outline-title"><span>Plan</span></div><nav class="outline" aria-label="Plan du document"></nav>`;
    this.list = root.querySelector(".plist")!;
    this.outline = root.querySelector(".outline")!;
    this.outline.addEventListener("click", e => {
      const f = (e.target as HTMLElement).closest<HTMLElement>("[data-fold]"), doc = this.ctx.doc();
      if (f) {
        const k = f.dataset.fold!;
        if (!this.collapsed.delete(k)) this.collapsed.add(k);
        if (doc) this.renderOutline(doc);
        this.outline.querySelector<HTMLElement>(`[data-fold="${k}"]`)?.focus();
        return;
      }
      const h = (e.target as HTMLElement).closest<HTMLElement>("[data-hide]");
      if (h) { if (this.ctx.editable()) this.ctx.toggleHidden(h.dataset.obj!, Number(h.dataset.hide)); return; }
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-obj]");
      if (b) this.ctx.reveal(b.dataset.obj!);
    });
    this.marker = document.createElement("div");
    this.marker.className = "drop-marker";
    this.io = new IntersectionObserver(entries => {
      for (const e of entries) {
        const id = (e.target as HTMLElement).dataset.page!;
        if (e.isIntersecting) this.visible.add(id); else this.visible.delete(id);
      }
      this.paint();
    }, { root: this.list, rootMargin: "200px 0px" });
    root.querySelector('[data-pp="add"]')!.addEventListener("click", () => {
      const doc = ctx.doc();
      if (doc && ctx.editable()) ctx.insert(doc.pages.length);
    });
    this.list.addEventListener("pointerdown", e => this.down(e));
    this.list.addEventListener("pointermove", e => this.moveDrag(e));
    this.list.addEventListener("pointerup", e => this.up(e));
    this.list.addEventListener("pointercancel", () => this.endDrag());
    this.list.addEventListener("dblclick", e => {
      const card = this.cardOf(e.target);
      if (card && ctx.editable() && (e.target as HTMLElement).closest(".pname")) this.startRename(card);
    });
    this.list.addEventListener("contextmenu", e => {
      const card = this.cardOf(e.target);
      if (!card) return;
      e.preventDefault();
      this.menu(card.dataset.page!, e.clientX, e.clientY);
    });
    this.list.dataset.arrows = "y"; // ↑ ↓ sont prises ici (sdk/arrows.ts)
    this.list.addEventListener("keydown", e => this.key(e));
  }

  /** Plan du document : titres (Titre 1, 2, 3) des zones de texte, par page ; un clic y mène. */
  private renderOutline(doc: SpecDocument): void {
    const rows = outlineRows(doc, headings(doc), this.collapsed), key = JSON.stringify(rows);
    if (key === this.outlineKey) return;
    this.outlineKey = key;
    const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    this.outline.innerHTML = rows.length
      ? rows.map(r => {
          const fold = r.children ? `<button class="ofold" data-fold="${r.key}" aria-expanded="${!r.collapsed}" title="${r.collapsed ? "Déplier" : "Replier"} dans le plan" aria-label="${r.collapsed ? "Déplier" : "Replier"} dans le plan">${r.collapsed ? "▸" : "▾"}</button>` : `<span class="ofold"></span>`;
          const tip = r.hides ? "Section masquée : absente de la page et de l'export. Cliquer pour la montrer" : "Masquer la section sur la page et à l'export";
          const hide = r.hides || r.hideable ? `<button class="ohide${r.hides ? " on" : ""}" data-obj="${r.obj}" data-hide="${r.block}" aria-pressed="${r.hides}" title="${tip}" aria-label="Masquer la section sur la page et à l'export">${icon(r.hides ? "eyeOff" : "eye", 13)}</button>` : "";
          return `<div class="olr${r.hidden ? " off" : ""}">${fold}<button class="ol l${r.level}" data-obj="${r.obj}" title="Page ${r.page}"><span>${esc(r.text)}</span><i>${r.page}</i></button>${hide}</div>`;
        }).join("")
      : `<p class="ol-empty">aucun titre</p>`;
  }

  render(): void {
    const doc = this.ctx.doc();
    if (!doc) { this.list.replaceChildren(); this.cards.clear(); return; }
    this.renderOutline(doc);
    const live = new Set(doc.pages.map(p => p.id));
    for (const [id, c] of this.cards) if (!live.has(id)) { this.io.unobserve(c.el); c.el.remove(); this.cards.delete(id); this.visible.delete(id); }
    const cur = this.ctx.currentPageId();
    doc.pages.forEach((p, i) => {
      let c = this.cards.get(p.id);
      if (!c) { c = this.createCard(p.id); this.cards.set(p.id, c); this.io.observe(c.el); }
      if (this.list.children[i] !== c.el) this.list.insertBefore(c.el, this.list.children[i] ?? null);
      c.el.classList.toggle("current", p.id === cur);
      c.el.setAttribute("aria-selected", String(p.id === cur));
      c.el.tabIndex = p.id === cur ? 0 : -1;
      const content = contentPages(doc);
      c.name.textContent = isMaster(p) ? `Modèle · ${p.name}` : `${content.indexOf(p) + 1}. ${p.name}`;
      c.meta.textContent = isMaster(p) ? "page modèle — non exportée" : `${formatLabel(p)}${masterOf(doc, p) ? ` · ${masterOf(doc, p)!.name}` : ""}`;
      c.el.classList.toggle("master", isMaster(p));
      void i;
      const h = (THUMB_W * p.size.h) / p.size.w;
      c.thumb.setAttribute("viewBox", `0 0 ${p.size.w} ${p.size.h}`);
      c.thumb.setAttribute("width", String(THUMB_W));
      c.thumb.setAttribute("height", String(Math.min(h, THUMB_W * 2)));
    });
    this.paint();
  }

  /** Met en évidence la page courante et la fait défiler dans le panneau si besoin. */
  setCurrent(pageId: string): void {
    for (const [id, c] of this.cards) {
      c.el.classList.toggle("current", id === pageId);
      c.el.setAttribute("aria-selected", String(id === pageId));
      c.el.tabIndex = id === pageId ? 0 : -1;
    }
    const c = this.cards.get(pageId);
    if (c && !this.drag) c.el.scrollIntoView({ block: "nearest" });
  }

  /** Dessine les vignettes visibles dont le contenu a changé. */
  private paint(): void {
    const doc = this.ctx.doc(), fonts = this.ctx.fonts();
    if (!doc || !fonts) return;
    for (const p of doc.pages) {
      if (!this.visible.has(p.id)) continue;
      const c = this.cards.get(p.id);
      if (!c) continue;
      const sig = this.ctx.objects.pageSignature(doc, p);
      if (c.shown === sig) continue;
      c.thumb.innerHTML = `<rect width="${p.size.w}" height="${p.size.h}" fill="#fff"/>` + this.ctx.objects.pageSvg(doc, p, fonts);
      c.shown = sig;
    }
  }

  private createCard(id: string): Card {
    const el = document.createElement("div");
    el.className = "pcard";
    el.dataset.page = id;
    el.setAttribute("role", "option");
    el.innerHTML = `<div class="pthumb"><svg xmlns="http://www.w3.org/2000/svg"></svg></div><div class="pinfo"><span class="pname"></span><span class="pmeta"></span></div><button class="pmore" title="Actions de la page">⋯</button>`;
    el.querySelector(".pmore")!.addEventListener("click", e => {
      e.stopPropagation();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      this.menu(id, r.left, r.bottom + 2);
    });
    return { el, thumb: el.querySelector("svg")!, name: el.querySelector(".pname")!, meta: el.querySelector(".pmeta")!, shown: null };
  }

  private cardOf(t: EventTarget | null): HTMLElement | null {
    return (t as HTMLElement | null)?.closest?.<HTMLElement>(".pcard") ?? null;
  }

  private menu(id: string, x: number, y: number): void {
    const doc = this.ctx.doc();
    if (!doc) return;
    const i = doc.pages.findIndex(p => p.id === id);
    const ro = !this.ctx.editable();
    const page = doc.pages[i]!, all = contentPages(doc).map(p => p.id);
    const masters: (MenuItem | "-")[] = isMaster(page) ? [] : [
      ...masterPages(doc).flatMap(m => [
        { label: `Page modèle « ${m.name} »`, checked: page.master === m.id, disabled: ro, run: () => this.ctx.setMaster([id], m.id) } as MenuItem,
        { label: `« ${m.name} » sur toutes les pages`, disabled: ro, run: () => this.ctx.setMaster(all, m.id) } as MenuItem
      ]),
      ...(page.master ? [{ label: "Sans page modèle", disabled: ro, run: () => this.ctx.setMaster([id], null) } as MenuItem] : []),
      "-"
    ];
    showMenu(x, y, [
      ...masters,
      { label: "Page de garde…", disabled: ro, run: () => this.ctx.cover() },
      masterMenuItem(ro, kind => this.ctx.newMaster(id, kind)),
      "-",
      { label: "Aller à la page", run: () => this.ctx.goTo(id) },
      "-",
      { label: "Insérer une page avant", disabled: ro, run: () => this.ctx.insert(i) },
      { label: "Insérer une page après", disabled: ro, run: () => this.ctx.insert(i + 1) },
      { label: "Dupliquer", hint: "Ctrl+D", disabled: ro, run: () => this.ctx.duplicate(id) },
      { label: "Renommer", hint: "F2", disabled: ro, run: () => { const c = this.cards.get(id); if (c) this.startRename(c.el); } },
      { label: "Mise en page…", disabled: ro, run: () => this.ctx.setup(id) },
      "-",
      { label: "Monter", hint: "Alt+↑", disabled: ro || i === 0, run: () => this.ctx.move(id, i - 1) },
      { label: "Descendre", hint: "Alt+↓", disabled: ro || i === doc.pages.length - 1, run: () => this.ctx.move(id, i + 1) },
      "-",
      { label: "Supprimer la page", hint: "Suppr", danger: true, disabled: ro || doc.pages.length <= 1, run: () => this.ctx.remove(id) }
    ]);
  }

  private startRename(card: HTMLElement): void {
    const id = card.dataset.page!, doc = this.ctx.doc(), p = doc?.pages.find(x => x.id === id);
    if (!p) return;
    const nameEl = card.querySelector<HTMLElement>(".pname")!;
    const input = document.createElement("input");
    input.className = "prename";
    input.value = p.name;
    input.maxLength = 120;
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      input.replaceWith(nameEl);
      if (save && input.value.trim() !== p.name) this.ctx.rename(id, input.value);
      else this.render();
      card.focus();
    };
    input.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      else if (e.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
  }

  /* ----- Clavier : ↑/↓ naviguer, Alt+↑/↓ déplacer, Entrée aller, F2 renommer, Suppr supprimer, Ctrl+D dupliquer ----- */
  private key(e: KeyboardEvent): void {
    const card = this.cardOf(e.target);
    const doc = this.ctx.doc();
    if (!card || !doc || (e.target as HTMLElement).tagName === "INPUT") return;
    const id = card.dataset.page!, i = doc.pages.findIndex(p => p.id === id);
    const go = (j: number) => {
      const p = doc.pages[Math.max(0, Math.min(doc.pages.length - 1, j))];
      if (p) { this.ctx.goTo(p.id); this.cards.get(p.id)?.el.focus(); }
    };
    const ed = this.ctx.editable();
    let handled = true;
    if (e.altKey && e.key === "ArrowUp" && ed && i > 0) { this.ctx.move(id, i - 1); requestAnimationFrame(() => this.cards.get(id)?.el.focus()); }
    else if (e.altKey && e.key === "ArrowDown" && ed && i < doc.pages.length - 1) { this.ctx.move(id, i + 1); requestAnimationFrame(() => this.cards.get(id)?.el.focus()); }
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(doc.pages.length - 1);
    else if (e.key === "Enter") this.ctx.goTo(id);
    else if (e.key === "F2" && ed) this.startRename(card);
    else if ((e.key === "Delete" || e.key === "Backspace") && ed && doc.pages.length > 1) this.ctx.remove(id);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && ed) this.ctx.duplicate(id);
    else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { const r = card.getBoundingClientRect(); this.menu(id, r.left + 20, r.top + 20); }
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  /* ----- Glisser pour réordonner (pointeur : seuil de 4 px avant de démarrer) ----- */
  private down(e: PointerEvent): void {
    const card = this.cardOf(e.target);
    if (!card || e.button !== 0 || (e.target as HTMLElement).closest(".pmore,input")) return;
    this.drag = { id: card.dataset.page!, y0: e.clientY, active: false, to: -1, pointer: e.pointerId };
  }

  private moveDrag(e: PointerEvent): void {
    const d = this.drag;
    if (!d || !this.ctx.editable()) return;
    if (!d.active) {
      if (Math.abs(e.clientY - d.y0) < 4) return;
      d.active = true;
      this.list.setPointerCapture(d.pointer);
      this.cards.get(d.id)?.el.classList.add("dragging");
      this.list.classList.add("reordering");
    }
    const to = this.dropIndex(e.clientY);
    d.to = to;
    const ref = [...this.list.querySelectorAll<HTMLElement>(".pcard")][to];
    if (ref) this.list.insertBefore(this.marker, ref); else this.list.append(this.marker);
    // Défilement automatique près des bords du panneau.
    const lr = this.list.getBoundingClientRect();
    if (e.clientY < lr.top + 30) this.list.scrollTop -= 12;
    else if (e.clientY > lr.bottom - 30) this.list.scrollTop += 12;
  }

  /** Indice d'insertion : avant la première carte dont le milieu est sous le pointeur. */
  private dropIndex(y: number): number {
    const cards = [...this.list.querySelectorAll<HTMLElement>(".pcard")];
    for (let k = 0; k < cards.length; k++) {
      const r = cards[k]!.getBoundingClientRect();
      if (y < r.top + r.height / 2) return k;
    }
    return cards.length;
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    // Relâché loin du départ sans mouvement intermédiaire reçu (geste très rapide) : c'est quand même un glisser.
    if (!d.active && this.ctx.editable() && Math.abs(e.clientY - d.y0) >= 4) {
      d.active = true;
      d.to = this.dropIndex(e.clientY);
    }
    if (!d.active) {
      this.drag = null;
      if (!(e.target as HTMLElement).closest(".pmore,input")) this.ctx.goTo(d.id);
      return;
    }
    const doc = this.ctx.doc();
    const from = doc ? doc.pages.findIndex(p => p.id === d.id) : -1;
    this.endDrag();
    if (doc && from >= 0 && d.to >= 0) {
      const to = d.to > from ? d.to - 1 : d.to; // indice final, la carte déplacée étant retirée de la liste
      if (to !== from) this.ctx.move(d.id, to);
    }
  }

  private endDrag(): void {
    if (this.drag) this.cards.get(this.drag.id)?.el.classList.remove("dragging");
    this.drag = null;
    this.marker.remove();
    this.list.classList.remove("reordering");
  }
}

export type { Page };
