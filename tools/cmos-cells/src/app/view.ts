/**
 * Zone de dessin SVG commune au schéma et au layout : zoom, déplacement de la vue, conversion des coordonnées.
 *   Molette : défiler (Maj : horizontalement) ; Ctrl + molette : zoom autour du pointeur ;
 *   bouton du milieu ou Espace + glisser : déplacer la vue.
 */

export interface Box { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }
const NS = "http://www.w3.org/2000/svg";

export const isTyping = (e: Event): boolean => {
  const t = e.target instanceof Element ? e.target : null;
  return !!t?.closest("input,select,textarea,[contenteditable]");
};

export abstract class View {
  readonly svg: SVGSVGElement;
  /** Pixels par unité, position de l'origine en pixels. */
  protected s: number;
  protected tx = 40;
  protected ty = 40;
  protected space = false;
  private panFrom: { x: number; y: number; tx: number; ty: number } | null = null;
  protected readonly host: HTMLElement;
  /** Position du pointeur (unités), ou null. */
  onCursor: (p: Pt | null) => void = () => {};
  /** Rappel après un changement de vue. */
  onView: () => void = () => {};

  private readonly baseScale: number;
  /** Échelles minimale et maximale. */
  private readonly limits: [number, number];

  protected constructor(host: HTMLElement, baseScale: number, limits: [number, number]) {
    this.baseScale = baseScale;
    this.limits = limits;
    this.host = host;
    this.s = baseScale;
    this.svg = document.createElementNS(NS, "svg");
    this.svg.setAttribute("class", "canvas");
    host.append(this.svg);
    new ResizeObserver(() => this.visible && this.render()).observe(host);
    this.svg.addEventListener("pointerdown", e => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      // Sans cela, le clic reprend le focus à une fenêtre que le geste vient d’ouvrir (nom d’un port).
      e.preventDefault();
      this.svg.setPointerCapture(e.pointerId);
      if (e.button === 1 || (e.button === 0 && this.space)) this.panFrom = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty };
      else if (e.button === 0) this.down(e, this.toUnits(e));
    });
    this.svg.addEventListener("pointermove", e => {
      const p = this.toUnits(e);
      this.onCursor(p);
      if (this.panFrom) {
        this.tx = this.panFrom.tx + e.clientX - this.panFrom.x;
        this.ty = this.panFrom.ty + e.clientY - this.panFrom.y;
        this.render();
      } else this.move(e, p);
    });
    this.svg.addEventListener("pointerup", e => {
      if (this.svg.hasPointerCapture(e.pointerId)) this.svg.releasePointerCapture(e.pointerId);
      if (this.panFrom) { this.panFrom = null; return; }
      // La position du relâchement compte, même sans mouvement signalé avant lui.
      const p = this.toUnits(e);
      this.move(e, p);
      this.up(e, p);
    });
    // Clic droit : abandonner.
    this.svg.addEventListener("contextmenu", e => { e.preventDefault(); this.cancel(); });
    this.svg.addEventListener("dblclick", e => this.double(this.toUnits(e)));
    this.svg.addEventListener("pointerleave", () => this.onCursor(null));
    this.svg.addEventListener("wheel", e => this.wheel(e), { passive: false });
    addEventListener("keydown", e => { if (e.key === " " && !isTyping(e)) { this.space = true; this.svg.classList.add("pan"); e.preventDefault(); } });
    addEventListener("keyup", e => { if (e.key === " ") { this.space = false; this.svg.classList.remove("pan"); } });
  }

  set visible(v: boolean) { this.svg.style.display = v ? "" : "none"; }
  get visible(): boolean { return this.svg.style.display !== "none"; }
  /** Zoom relatif à l'échelle de référence, en %. */
  get zoom(): number { return Math.round((this.s / this.baseScale) * 100); }

  abstract render(): void;
  abstract bounds(): Box;
  /** Abandonne le geste ou l'outil en cours ; false s'il n'y avait rien. */
  abstract cancel(): boolean;
  protected abstract down(e: PointerEvent, p: Pt): void;
  protected abstract move(e: PointerEvent, p: Pt): void;
  protected abstract up(e: PointerEvent, p: Pt): void;
  protected double(_p: Pt): void {}

  fit(): void {
    const b = this.bounds(), r = this.host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.s = Math.max(this.limits[0], Math.min((r.width - 60) / Math.max(b.w, 1), (r.height - 60) / Math.max(b.h, 1), this.baseScale * 3));
    this.tx = (r.width - b.w * this.s) / 2 - b.x * this.s;
    this.ty = (r.height - b.h * this.s) / 2 - b.y * this.s;
    this.render();
  }

  zoomBy(f: number, cx?: number, cy?: number): void {
    const r = this.host.getBoundingClientRect();
    const px = cx ?? r.width / 2, py = cy ?? r.height / 2;
    const ns = Math.max(this.limits[0], Math.min(this.limits[1], this.s * f));
    this.tx = px - ((px - this.tx) / this.s) * ns;
    this.ty = py - ((py - this.ty) / this.s) * ns;
    this.s = ns;
    this.render();
  }

  protected toUnits(e: { clientX: number; clientY: number }): Pt {
    const r = this.svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.tx) / this.s, y: (e.clientY - r.top - this.ty) / this.s };
  }

  /** Grille (points ou lignes, au pas `fine` renforcé tous les `coarse`) puis dessin, dans le repère en unités. */
  protected paint(body: string, grid: { id: string; fine: number; coarse: number; dots?: boolean }): void {
    const ext = 600, s = this.s, px = 1 / s;
    const pattern = (n: number, color: string, id: string, width: number) => `<pattern id="${id}" width="${n}" height="${n}" patternUnits="userSpaceOnUse">`
      + (grid.dots ? `<rect width="${width * px}" height="${width * px}" fill="${color}"/>` : `<path d="M${n} 0H0V${n}" fill="none" stroke="${color}" stroke-width="${width * px}"/>`) + "</pattern>";
    const fill = (id: string) => `<rect x="${-ext}" y="${-ext}" width="${2 * ext}" height="${2 * ext}" fill="url(#${id})"/>`;
    const fine = grid.dots ? pattern(grid.fine, "#C5CBD3", `${grid.id}f`, 1.5) : pattern(grid.fine, "#E1E4E8", `${grid.id}f`, 1);
    const coarse = grid.dots ? pattern(grid.coarse, "#9AA3AF", `${grid.id}c`, 2) : pattern(grid.coarse, "#CDD2D9", `${grid.id}c`, 1);
    this.svg.innerHTML = `<defs>${fine}${coarse}</defs><g transform="translate(${this.tx} ${this.ty}) scale(${s})">`
      + (s * grid.fine >= 6 ? fill(`${grid.id}f`) : "") + (s * grid.coarse >= 8 ? fill(`${grid.id}c`) : "")
      + body + "</g>";
    this.onView();
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const r = this.svg.getBoundingClientRect();
      this.zoomBy(Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
      return;
    }
    if (e.shiftKey) this.tx -= e.deltaY || e.deltaX;
    else { this.tx -= e.deltaX; this.ty -= e.deltaY; }
    this.render();
  }
}
