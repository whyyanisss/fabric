import type { Margins, Orientation, Page, PageSizeName, SpecDocument } from "../../core/model/types.ts";
import { PAGE_MAX, PAGE_MIN, type PageSetupInput } from "../../core/model/pageOps.ts";

/**
 * Fenêtres flottantes de la barre supérieure : mise en page de la page courante, et grille.
 * Toute modification est appliquée immédiatement (et annulable) : pas de bouton « OK ».
 */

export interface PageSetupContext {
  doc(): SpecDocument | null;
  editable(): boolean;
  apply(pageIds: string[], setup: PageSetupInput, asDefault: boolean): void;
}

let openPop: { el: HTMLElement; anchor: HTMLElement } | null = null;

export function closePopover(): boolean {
  if (!openPop) return false;
  openPop.el.remove();
  openPop.anchor.setAttribute("aria-expanded", "false");
  openPop = null;
  return true;
}

/** Fenêtre flottante sous un bouton (une seule ouverte à la fois ; Échap ou clic ailleurs la ferme). */
export function popover(anchor: HTMLElement, cls: string): HTMLElement {
  closePopover();
  const el = document.createElement("div");
  el.className = `popover ${cls}`;
  el.setAttribute("role", "dialog");
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  el.style.top = `${r.bottom + 4}px`;
  el.style.left = `${Math.max(4, r.left)}px`;
  anchor.setAttribute("aria-expanded", "true");
  openPop = { el, anchor };
  // Placement une fois le contenu écrit (juste après) : au-dessus du bouton s'il est en bas (barre d'état), dans l'écran.
  queueMicrotask(() => {
    const h = el.offsetHeight, w = el.offsetWidth;
    if (r.bottom + 4 + h > innerHeight - 4 && r.top - 4 - h > 4) el.style.top = `${r.top - 4 - h}px`;
    el.style.left = `${Math.max(4, Math.min(r.left, innerWidth - w - 4))}px`;
  });
  return el;
}

addEventListener("pointerdown", e => {
  if (openPop && !openPop.el.contains(e.target as Node) && !openPop.anchor.contains(e.target as Node)) closePopover();
}, true);
addEventListener("keydown", e => {
  if (openPop && e.key === "Escape") { closePopover(); e.stopPropagation(); }
}, true);

const FORMATS: [PageSizeName, string][] = [["A4", "A4 — 210 × 297"], ["A3", "A3 — 297 × 420"], ["A5", "A5 — 148 × 210"], ["Letter", "Letter — 216 × 279"], ["custom", "Personnalisé…"]];

/** Mise en page de la page `pageId`. Rouvrir le même bouton ferme la fenêtre. */
export function openPageSetup(anchor: HTMLElement, pageId: string, ctx: PageSetupContext): void {
  if (openPop?.anchor === anchor) { closePopover(); return; }
  const doc = ctx.doc();
  const page = doc?.pages.find(p => p.id === pageId);
  if (!doc || !page) return;
  const el = popover(anchor, "setup");
  const idx = doc.pages.indexOf(page) + 1;
  el.innerHTML = `
    <h4>Mise en page · page ${idx}</h4>
    <label class="row">Format <select data-f="format">${FORMATS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
    <div class="row custom"><span>Taille</span><span class="pair"><input type="number" data-f="w" min="${PAGE_MIN}" max="${PAGE_MAX}" step="0.5" aria-label="Largeur (mm)"><span>×</span><input type="number" data-f="h" min="${PAGE_MIN}" max="${PAGE_MAX}" step="0.5" aria-label="Hauteur (mm)"><span class="u">mm</span></span></div>
    <div class="row orient"><span>Orientation</span><span class="seg"><button data-o="portrait">Portrait</button><button data-o="landscape">Paysage</button></span></div>
    <div class="row"><span>Marges <span class="u">mm</span></span><label class="chk"><input type="checkbox" data-f="same"> identiques</label></div>
    <div class="margins">
      <label>Haut<input type="number" data-m="0" min="0" step="0.5"></label><label>Droite<input type="number" data-m="1" min="0" step="0.5"></label>
      <label>Bas<input type="number" data-m="2" min="0" step="0.5"></label><label>Gauche<input type="number" data-m="3" min="0" step="0.5"></label>
    </div>
    <hr>
    <div class="row actions"><button data-a2="all" title="Appliquer cette mise en page à toutes les pages">Appliquer à toutes les pages</button></div>
    <label class="chk"><input type="checkbox" data-f="default"> Format des nouvelles pages</label>`;
  const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const fmt = $<HTMLSelectElement>('[data-f="format"]');
  const w = $<HTMLInputElement>('[data-f="w"]'), h = $<HTMLInputElement>('[data-f="h"]');
  const same = $<HTMLInputElement>('[data-f="same"]'), asDefault = $<HTMLInputElement>('[data-f="default"]');
  const m = [0, 1, 2, 3].map(i => $<HTMLInputElement>(`[data-m="${i}"]`));
  let orientation: Orientation = page.orientation;

  const fill = (p: Page) => {
    fmt.value = p.format;
    w.value = String(+p.size.w.toFixed(2));
    h.value = String(+p.size.h.toFixed(2));
    orientation = p.orientation;
    p.margins.forEach((v, i) => { m[i]!.value = String(+v.toFixed(2)); });
    same.checked = p.margins.every(v => Math.abs(v - p.margins[0]) < 1e-6);
    const d = doc.settings.defaultPage;
    asDefault.checked = d.size === p.format && d.orientation === p.orientation && d.margins.every((v, i) => Math.abs(v - p.margins[i]!) < 1e-6)
      && (p.format !== "custom" || (!!d.customSize && Math.abs(d.customSize.w - p.size.w) < 1e-6 && Math.abs(d.customSize.h - p.size.h) < 1e-6));
    sync();
  };
  const sync = () => {
    el.classList.toggle("is-custom", fmt.value === "custom");
    el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach(b => {
      b.classList.toggle("on", b.dataset.o === orientation);
      b.disabled = fmt.value === "custom" || !ctx.editable();
    });
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input,select,[data-a2]").forEach(x => { if (!x.dataset.o) x.disabled = !ctx.editable(); });
  };
  const read = (): PageSetupInput => {
    const num = (i: HTMLInputElement, def: number) => (Number.isFinite(i.valueAsNumber) ? i.valueAsNumber : def);
    const margins = m.map((i, k) => num(i, page.margins[k]!)) as Margins;
    return { format: fmt.value as PageSizeName, orientation, size: { w: num(w, page.size.w), h: num(h, page.size.h) }, margins };
  };
  const apply = (ids: string[]) => {
    ctx.apply(ids, read(), asDefault.checked);
    const fresh = ctx.doc()?.pages.find(p => p.id === pageId);
    if (fresh) fill(fresh);
  };

  fmt.addEventListener("change", () => {
    if (fmt.value === "custom") { w.value = String(+page.size.w.toFixed(2)); h.value = String(+page.size.h.toFixed(2)); }
    apply([pageId]);
  });
  for (const i of [w, h]) i.addEventListener("change", () => apply([pageId]));
  el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach(b => b.addEventListener("click", () => { orientation = b.dataset.o as Orientation; apply([pageId]); }));
  m.forEach(i => i.addEventListener("change", () => {
    if (same.checked) m.forEach(o => { o.value = i.value; });
    apply([pageId]);
  }));
  same.addEventListener("change", () => { if (same.checked) { m.forEach(o => { o.value = m[0]!.value; }); apply([pageId]); } });
  asDefault.addEventListener("change", () => apply([pageId]));
  $('[data-a2="all"]').addEventListener("click", () => apply(ctx.doc()?.pages.map(p => p.id) ?? [pageId]));
  el.addEventListener("keydown", e => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") (e.target as HTMLInputElement).dispatchEvent(new Event("change")); });

  fill(page);
  fmt.focus();
}

export interface GridContext {
  doc(): SpecDocument | null;
  editable(): boolean;
  set(patch: { visible?: boolean; size?: number; snap?: boolean }): void;
}

const GRID_SIZES = [1, 2, 2.5, 5, 10, 20];

export function openGrid(anchor: HTMLElement, ctx: GridContext): void {
  if (openPop?.anchor === anchor) { closePopover(); return; }
  const g = ctx.doc()?.settings.grid;
  if (!g) return;
  const el = popover(anchor, "grid");
  el.innerHTML = `
    <h4>Grille</h4>
    <label class="chk"><input type="checkbox" data-g="visible"> Afficher la grille</label>
    <label class="row">Pas <select data-g="size">${GRID_SIZES.map(s => `<option value="${s}">${String(s).replace(".", ",")} mm</option>`).join("")}</select></label>
    <label class="chk"><input type="checkbox" data-g="snap"> Magnétisme (aligne les objets sur la grille)</label>`;
  const vis = el.querySelector<HTMLInputElement>('[data-g="visible"]')!;
  const size = el.querySelector<HTMLSelectElement>('[data-g="size"]')!;
  const snap = el.querySelector<HTMLInputElement>('[data-g="snap"]')!;
  vis.checked = g.visible;
  size.value = String(g.size);
  if (!GRID_SIZES.includes(g.size)) size.append(new Option(`${g.size} mm`, String(g.size), true, true));
  snap.checked = g.snap;
  for (const x of [vis, size, snap]) x.disabled = !ctx.editable();
  vis.addEventListener("change", () => ctx.set({ visible: vis.checked }));
  size.addEventListener("change", () => ctx.set({ size: Number(size.value) }));
  snap.addEventListener("change", () => ctx.set({ snap: snap.checked }));
  vis.focus();
}
