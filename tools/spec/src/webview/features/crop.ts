import { cropTo, dragCrop, fullBox, imageCrop, imageProps, type Crop } from "../../core/images/image.ts";
import { sel, sync, workspace, ws, edit, flash } from "../app/context.ts";
import { assetUrls } from "./images.ts";
import { closeEditor } from "./text.ts";

/**
 * Recadrer une image sur la page : l'image entière réapparaît, estompée hors du cadre, et le cadre se tire par ses
 * poignées ou se déplace. Chaque geste s'applique aussitôt (une étape d'annulation) ; un clic ailleurs, Entrée ou Échap
 * termine. Le fichier n'est pas touché : tirer le cadre vers l'extérieur retrouve ce qui était coupé.
 */

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

let cur: { id: string; layer: HTMLElement; lit: HTMLElement; win: HTMLElement; drag: Crop | null } | null = null;

const object = () => (cur ? sync.doc?.objects[cur.id] : undefined);

export const cropping = (): boolean => cur !== null;

export function cropImage(id: string): void {
  closeCrop();
  closeEditor(true);
  const o = sync.doc?.objects[id], wrap = o ? workspace.wrapOf(o.page) : null;
  if (!o || !wrap || o.type !== "image" || !sync.editable) return;
  if (o.locked) { flash("Verrouillé (Ctrl+L)."); return; }
  const path = sync.doc!.assets[imageProps(o).asset]?.path, url = path ? assetUrls.get(path) : null;
  if (!url) { flash("Image introuvable : rien à recadrer."); return; }
  if (sel.ids.length !== 1 || sel.ids[0] !== id) sel.select([id]);
  const layer = document.createElement("div"), win = document.createElement("div");
  const [dim, lit] = ["dim", "lit"].map(c => {
    const im = document.createElement("img");
    im.className = c;
    im.src = url;
    im.alt = "";
    im.draggable = false;
    return im;
  }) as [HTMLImageElement, HTMLImageElement];
  layer.className = "crop-layer";
  win.className = "win";
  for (const h of HANDLES) { const i = document.createElement("i"); i.dataset.h = h; win.append(i); }
  layer.append(dim, lit, win);
  layer.addEventListener("pointerdown", down);
  wrap.append(layer);
  cur = { id, layer, lit, win, drag: null };
  document.body.classList.add("cropping");
  draw();
  flash("Tirer le cadre · Entrée : terminer");
}

export function closeCrop(): boolean {
  if (!cur) return false;
  cur.layer.remove();
  cur = null;
  document.body.classList.remove("cropping");
  sel.draw();
  return true;
}

function down(e: PointerEvent): void {
  const s = cur, o = object();
  if (!s || !o || e.button === 1) return; // bouton du milieu : déplacer la vue
  e.stopPropagation();
  e.preventDefault();
  if (e.button !== 0 || !s.win.contains(e.target as Node)) return;
  const handle = (e.target as HTMLElement).dataset.h ?? "", start = imageCrop(o), full = fullBox(o), k = workspace.scale;
  // Le mouvement de la souris, dans le repère tourné de l'image.
  const a = -o.rot * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  const move = (m: PointerEvent) => {
    const dx = (m.clientX - e.clientX) / k, dy = (m.clientY - e.clientY) / k;
    s.drag = dragCrop(start, handle, (dx * cos - dy * sin) / full.w, (dx * sin + dy * cos) / full.h, { w: 3 / full.w, h: 3 / full.h });
    draw();
  };
  const end = (m: PointerEvent) => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    const next = s.drag;
    s.drag = null;
    if (cur !== s) return;
    if (next && m.type === "pointerup") edit(d => { const t = d.objects[s.id]; if (t) cropTo(t, next); });
    draw();
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}

function draw(): void {
  const s = cur, o = object();
  if (!s) return;
  if (!o || !sync.editable || !workspace.wrapOf(o.page)?.contains(s.layer)) { closeCrop(); return; }
  const k = workspace.scale, f = fullBox(o), c = s.drag ?? imageCrop(o), pc = (v: number) => `${v * 100}%`;
  s.layer.style.cssText = `left:${f.x * k}px;top:${f.y * k}px;width:${f.w * k}px;height:${f.h * k}px;transform:rotate(${o.rot}deg)`;
  s.lit.style.clipPath = `inset(${pc(c.y)} ${pc(1 - c.x - c.w)} ${pc(1 - c.y - c.h)} ${pc(c.x)})`;
  s.win.style.cssText = `left:${pc(c.x)};top:${pc(c.y)};width:${pc(c.w)};height:${pc(c.h)}`;
}

/** Branchements (appelé une fois au démarrage). */
export function install(): void {
  // Zoom, annulation, document rechargé : le cadre suit l'image.
  const inner = sel.draw.bind(sel);
  sel.draw = () => { inner(); if (cur) { if (sel.ids.length === 1 && sel.ids[0] === cur.id) draw(); else closeCrop(); } };
  ws.addEventListener("pointerdown", e => { if (cur && e.button !== 1 && !cur.layer.contains(e.target as Node)) closeCrop(); }, true);
  addEventListener("keydown", e => {
    if (!cur || (e.key !== "Enter" && e.key !== "Escape") || document.querySelector(".fx-back")) return;
    e.preventDefault();
    e.stopPropagation();
    closeCrop();
  }, true);
}
