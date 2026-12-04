import type { SpecObject } from "../../core/model/types.ts";
import { bitAt, bitfieldProps, busRange, edgeLimits, fieldAt, moveEdge, nearestBit, nearestEdge, pieceAt, resizeBus, splitAt } from "../../core/bitfield/bitfield.ts";
import type { Gesture } from "./gesture.ts";
import type { Interaction } from "./interact.ts";

/**
 * Gestes sur des champs de bits sélectionnés : clic sur un champ (le champ entier), glisser sur des bits (une plage,
 * Maj : étendre), glisser une frontière entre deux champs, « + » (un bit de plus côté poids fort).
 */

type BitGesture = Extract<Gesture, { kind: "bsel" | "bfedge" }>;
const asProps = (p: unknown) => p as Record<string, unknown>;

/** Poignées propres aux champs de bits ; true si traitée. */
export function bitfieldHandle(ix: Interaction, o: SpecObject, handle: string): boolean {
  if (handle === "bfadd") {
    const p = bitfieldProps(o), r = busRange(p);
    ix.ctx.edit(d => { d.objects[o.id]!.props = asProps(resizeBus(p, r.hi - r.lo + 2)); });
    return true;
  }
  if (handle.startsWith("bfe:")) {
    const k = Number(handle.slice(4));
    ix.g = { kind: "bfedge", pageId: o.page, id: o.id, k, n: k };
    return true;
  }
  return false;
}

/**
 * Appui dans une case :
 * - simple : la case (champ ou zone réservée) est choisie ET le geste continue comme un déplacement de l'objet ;
 * - Alt (objet déjà sélectionné) : coupe la case à la frontière la plus proche, puis on nomme la partie droite ;
 * - Maj (objet déjà sélectionné) : glisser choisit une plage de bits quelconque.
 * Renvoie true si le geste est pris ici (sinon : sélection / déplacement habituels).
 */
export function bitfieldDown(ix: Interaction, o: SpecObject, x: number, y: number, mods: { shift: boolean; alt: boolean; selected: boolean }): boolean {
  const p = bitfieldProps(o), fonts = ix.ctx.fonts()!, bit = bitAt(p, fonts, x - o.x, y - o.y);
  if (bit === null) return false;
  const pc = pieceAt(p, bit);
  if (mods.selected && mods.alt && !o.locked) {
    const k = Math.max(pc.lsb + 1, Math.min(pc.msb, nearestEdge(p, fonts, x - o.x, y - o.y)));
    if (pc.msb === pc.lsb) return true;
    if (pc.field) ix.ctx.edit(d => { const t = d.objects[o.id]!; t.props = asProps(splitAt(bitfieldProps(t), k)); });
    ix.bsel = { id: o.id, a: k - 1, b: pc.lsb };
    ix.ctx.changed();
    ix.draw();
    ix.ctx.editBitfield(o.id, k - 1, pc.lsb);
    return true;
  }
  if (mods.selected && mods.shift) {
    ix.bsel = ix.bsel?.id === o.id ? { ...ix.bsel, b: bit } : { id: o.id, a: bit, b: bit };
    ix.g = { kind: "bsel", pageId: o.page, id: o.id, moved: true };
    ix.ctx.changed();
    ix.draw();
    return true;
  }
  ix.bsel = { id: o.id, a: pc.msb, b: pc.lsb };
  ix.ctx.changed();
  ix.draw();
  return false;
}

export function bitfieldMove(ix: Interaction, g: BitGesture, clientX: number, clientY: number): void {
  const o = ix.ctx.doc()!.objects[g.id], pt = ix.ctx.workspace.toPage(g.pageId, clientX, clientY);
  if (!o) return;
  const p = bitfieldProps(o), x = pt.x - o.x, y = pt.y - o.y;
  if (g.kind === "bsel") {
    const b = nearestBit(p, ix.ctx.fonts()!, x, y);
    if (ix.bsel && b !== ix.bsel.b) { ix.bsel = { ...ix.bsel, b }; g.moved = true; ix.ctx.changed(); ix.draw(); }
    return;
  }
  const lim = edgeLimits(p, g.k), n = Math.max(lim.min, Math.min(lim.max, nearestEdge(p, ix.ctx.fonts()!, x, y)));
  if (n !== g.n) { g.n = n; ix.draw(); }
}

export function bitfieldUp(ix: Interaction, g: BitGesture): void {
  const o = ix.ctx.doc()!.objects[g.id];
  if (g.kind === "bsel") {
    // Simple clic sur un champ nommé : tout le champ.
    if (!g.moved && o && ix.bsel) {
      const f = fieldAt(bitfieldProps(o), ix.bsel.a);
      if (f?.name) ix.bsel = { id: g.id, a: f.msb, b: f.lsb };
    }
    ix.ctx.changed();
  } else if (g.n !== g.k) {
    const { k, n } = g;
    ix.ctx.edit(d => { const t = d.objects[g.id]!; t.props = asProps(moveEdge(bitfieldProps(t), k, n)); });
    if (ix.bsel?.id === g.id) ix.bsel = null;
    ix.ctx.changed();
  }
  ix.draw();
}
