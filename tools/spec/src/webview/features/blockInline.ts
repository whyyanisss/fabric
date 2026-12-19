import { blockNaturalSize, blockProps, fitBlock, portPlaces, type Side } from "../../core/blocks/blocks.ts";
import { newPort } from "../../core/blocks/catalog.ts";
import type { Id, SpecObject } from "../../core/model/types.ts";
import { edit, flash, fonts, sel, sync, workspace } from "../app/context.ts";
import { openInline } from "./inline.ts";

/**
 * Blocs : édition sur le dessin. Double-clic sur un port (ou son nom) : le renommer, Tab : port suivant ; double-clic
 * sur le titre : le renommer ; « + » d'un côté (bloc sélectionné) : un port de plus, nommé aussitôt.
 */

const rectOf = (o: SpecObject, x: number, y: number, w: number, h: number) => {
  const a = workspace.toClient(o.page, o.x + x, o.y + y), b = workspace.toClient(o.page, o.x + x + w, o.y + y + h);
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
};

/** Port d'un bloc sous un point de page (près du port ou de son nom), ou null. */
export function portUnder(o: SpecObject, x: number, y: number): string | null {
  if (o.type !== "block" || o.rot) return null;
  const u = x - o.x, v = y - o.y;
  let best: { id: string; d: number } | null = null;
  for (const pl of portPlaces(o)) {
    const vertical = pl.port.side === "left" || pl.port.side === "right";
    const along = vertical ? Math.abs(v - pl.y) : Math.abs(u - pl.x), across = vertical ? Math.abs(u - pl.x) : Math.abs(v - pl.y);
    if (along > 2.6 || across > 14) continue;
    const d = along * 3 + across;
    if (!best || d < best.d) best = { id: pl.port.id, d };
  }
  return best?.id ?? null;
}

/** Renomme un port sur place (Tab : port suivant du bloc, Maj+Tab : précédent). */
export function renamePortInline(id: Id, portId: string): void {
  const o = sync.doc?.objects[id];
  if (!o || o.type !== "block" || !sync.editable) return;
  if (sel.ids.length !== 1 || sel.ids[0] !== id) sel.select([id]);
  const pl = portPlaces(o).find(q => q.port.id === portId);
  if (!pl) return;
  const vertical = pl.port.side === "left" || pl.port.side === "right";
  const r = vertical ? rectOf(o, pl.x - 6, pl.y - 2.2, 12, 4.4) : rectOf(o, pl.x - 6, pl.y - 2.2, 12, 4.4);
  openInline({
    rect: r, value: pl.port.name, placeholder: "nom du port",
    onCommit: v => edit(d => { const t = d.objects[id]!; t.props = { ...t.props, ports: blockProps(t).ports.map(p => (p.id === portId ? { ...p, name: v } : p)) }; }),
    onTab: back => {
      const ports = blockProps(sync.doc!.objects[id]!).ports, i = ports.findIndex(p => p.id === portId), next = ports[(i + (back ? -1 : 1) + ports.length) % ports.length];
      if (next) renamePortInline(id, next.id);
    }
  });
}

/** Renomme le bloc sur place (son nom, écrit en bas du bloc). */
export function renameBlockInline(id: Id): void {
  const o = sync.doc?.objects[id];
  if (!o || o.type !== "block" || !sync.editable) return;
  const p = blockProps(o), r = rectOf(o, 0, o.h - 6.5, o.w, 5);
  openInline({ rect: r, value: p.title, placeholder: p.preset === "tf" ? "numérateur, Maj+Entrée, dénominateur" : "nom (Maj+Entrée : nouvelle ligne)", multiline: true, onCommit: v => edit(d => {
    // Un bloc à sa taille confortable le reste : il s'élargit pour un nom (ou une fonction de transfert) plus long.
    const t = d.objects[id]!, n = blockNaturalSize(t, fonts!), roomy = t.w >= n.w - 1e-6 && t.h >= n.h - 1e-6;
    t.props = { ...t.props, title: v };
    if (roomy) fitBlock(t, fonts!);
  }) });
}

/** « + » d'un côté : ajoute un port (entrée à gauche, en haut et en bas ; sortie à droite), puis le fait nommer. */
export function addPortInline(id: Id, side: Side): void {
  const o = sync.doc?.objects[id];
  if (!o || o.type !== "block" || !sync.editable) return;
  const names = new Set(blockProps(o).ports.map(p => p.name)), base = side === "right" ? "out" : "in";
  let n = 0;
  while (names.has(`${base}${n}`)) n++;
  const pt = newPort({ name: `${base}${n}`, dir: side === "right" ? "out" : "in", width: 1, side });
  edit(d => { const t = d.objects[id]!; t.props = { ...t.props, ports: [...blockProps(t).ports, pt] }; });
  flash("Port ajouté : taper son nom, Entrée.");
  renamePortInline(id, pt.id);
}
