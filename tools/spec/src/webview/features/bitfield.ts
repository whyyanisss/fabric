import { bitBoxes, bitfieldProps, busRange, clearBits, mergeAt, pieceAt, pieces, resizeBus, setField, splitAt, type BitfieldProps } from "../../core/bitfield/bitfield.ts";
import { edit, flash, fonts, props, sel, sync, workspace } from "../app/context.ts";

/**
 * Champs de bits : édition à la souris et au clavier.
 * - clic sur une case : la choisir (le glisser déplace l'objet) ; double-clic ou Entrée : la renommer SUR PLACE,
 *   Tab / Maj+Tab passe à la case voisine (on nomme toute la barre d'affilée) ;
 * - Alt+clic : couper la case à cet endroit (puis nommer la partie droite) ; double-clic sur une frontière : fusionner ;
 * - Suppr : la case redevient réservée ; ← → : case voisine ; Maj+glisser : plage de bits quelconque.
 */

export type BitfieldEdit =
  | { op: "name"; name: string }
  | { op: "value"; value: string }
  | { op: "color"; color: string }
  | { op: "clear" }
  | { op: "split" }
  | { op: "merge"; dir: 1 | -1 }
  | { op: "size"; bits: number };

/** Bits choisis dans l'objet sélectionné (ou null). */
export const bitSel = () => (sel.bsel && sel.ids.length === 1 && sel.ids[0] === sel.bsel.id ? sel.bsel : null);
const asProps = (p: BitfieldProps) => p as unknown as Record<string, unknown>;

export function bitfieldEdit(op: BitfieldEdit): void {
  const id = sel.ids[0], o = id ? sync.doc?.objects[id] : undefined;
  if (!o || o.type !== "bitfield") return;
  const b = bitSel();
  const apply = (fn: (p: BitfieldProps) => BitfieldProps) => edit(d => { const t = d.objects[o.id]!; t.props = asProps(fn(bitfieldProps(t))); });
  const hi = b ? Math.max(b.a, b.b) : 0, lo = b ? Math.min(b.a, b.b) : 0;
  if (op.op === "size") apply(p => resizeBus(p, op.bits));
  else if (!b) return;
  else if (op.op === "clear") apply(p => clearBits(p, hi, lo));
  else if (op.op === "split") {
    if (hi === lo) return;
    const k = lo + Math.ceil((hi - lo + 1) / 2);
    apply(p => (pieceAt(p, hi).field ? splitAt(p, k) : p));
    sel.bsel = { id: o.id, a: hi, b: k };
  } else if (op.op === "merge") {
    const k = op.dir > 0 ? hi + 1 : lo;
    apply(p => mergeAt(p, k));
    const pc = pieceAt(bitfieldProps(sync.doc!.objects[o.id]!), hi);
    sel.bsel = { id: o.id, a: pc.msb, b: pc.lsb };
  } else apply(p => setField(p, hi, lo, op.op === "name" ? { name: op.name } : op.op === "value" ? { value: op.value } : { color: op.color }));
  // La plage choisie reste dans le bus (il a pu rétrécir).
  if (sel.bsel) {
    const r = busRange(bitfieldProps(sync.doc!.objects[o.id]!)), cl = (v: number) => Math.max(r.lo, Math.min(r.hi, v));
    sel.bsel = { ...sel.bsel, a: cl(sel.bsel.a), b: cl(sel.bsel.b) };
  }
  sel.draw();
  props.render(true);
}

/* ---------- Renommer sur place ---------- */

let inline: { el: HTMLInputElement; id: string; hi: number; lo: number } | null = null;

export function closeBitInline(commit: boolean): void {
  const cur = inline;
  if (!cur) return;
  inline = null;
  cur.el.remove();
  if (!commit) return;
  const name = cur.el.value.trim(), o = sync.doc?.objects[cur.id];
  if (!o) return;
  const pc = pieceAt(bitfieldProps(o), cur.hi);
  const same = pc.msb === cur.hi && pc.lsb === cur.lo && (pc.field?.name ?? "") === name;
  if (!name || same) return;
  sel.bsel = { id: cur.id, a: cur.hi, b: cur.lo };
  bitfieldEdit({ op: "name", name });
}

/** Ouvre un champ de saisie posé sur les bits a..b (une case) ; `seed` : texte de départ. */
export function editBitfieldInline(id: string, a: number, b: number, seed?: string): void {
  closeBitInline(true);
  const o = sync.doc?.objects[id];
  if (!o || o.type !== "bitfield" || !fonts || !sync.editable) return;
  const hi = Math.max(a, b), lo = Math.min(a, b), p = bitfieldProps(o);
  if (sel.ids.length !== 1 || sel.ids[0] !== id) sel.select([id]);
  sel.bsel = { id, a: hi, b: lo };
  sel.draw();
  props.render(true);
  const box = bitBoxes(p, fonts, hi, lo)[0];
  if (!box) return;
  const tl = workspace.toClient(o.page, o.x + box.x, o.y + box.y), br = workspace.toClient(o.page, o.x + box.x + box.w, o.y + box.y + box.h);
  const el = document.createElement("input");
  el.className = "bf-inline";
  el.spellcheck = false;
  const w = Math.max(70, br.x - tl.x), h = Math.max(20, br.y - tl.y);
  Object.assign(el.style, { left: `${tl.x + (br.x - tl.x) / 2 - w / 2}px`, top: `${tl.y + (br.y - tl.y) / 2 - h / 2}px`, width: `${w}px`, height: `${h}px`, fontSize: `${Math.max(11, Math.min(22, h * 0.5))}px` });
  el.value = seed ?? pieceAt(p, hi).field?.name ?? "";
  el.placeholder = `[${hi === lo ? hi : `${hi}:${lo}`}]`;
  el.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); closeBitInline(true); }
    else if (e.key === "Escape") { e.preventDefault(); closeBitInline(false); }
    else if (e.key === "Tab") {
      // Nommer d'affilée : case suivante (Maj : précédente), dans l'ordre du dessin.
      e.preventDefault();
      closeBitInline(true);
      const t = sync.doc?.objects[id];
      if (!t) return;
      const list = pieces(bitfieldProps(t)), i = list.findIndex(x => x.msb >= hi && x.lsb <= hi), next = list[i + (e.shiftKey ? -1 : 1)];
      if (next) editBitfieldInline(id, next.msb, next.lsb);
    }
  });
  el.addEventListener("blur", () => { if (inline?.el === el) closeBitInline(true); });
  document.body.appendChild(el);
  inline = { el, id, hi, lo };
  // Après le geste en cours (sinon le relâchement du pointeur reprend le focus).
  setTimeout(() => { el.focus(); if (seed === undefined) el.select(); else el.setSelectionRange(el.value.length, el.value.length); }, 0);
}

/** Double-clic sur une case : la renommer sur place. */
export function renameBitfieldAt(id: string, x: number, y: number): boolean {
  const o = sync.doc?.objects[id];
  if (!o || !fonts) return false;
  const p = bitfieldProps(o), L = bitBoxes(p, fonts, busRange(p).hi, busRange(p).lo);
  const hit = L.find(r => x - o.x >= r.x && x - o.x <= r.x + r.w && y - o.y >= r.y && y - o.y <= r.y + r.h);
  if (!hit) return false;
  // Bit sous le pointeur, depuis les cases de la rangée touchée.
  const all = pieces(p), boxes = all.map(pc => ({ pc, rs: bitBoxes(p, fonts!, pc.msb, pc.lsb) }));
  const found = boxes.find(({ rs }) => rs.some(r => x - o.x >= r.x && x - o.x <= r.x + r.w && y - o.y >= r.y && y - o.y <= r.y + r.h));
  if (!found) return false;
  editBitfieldInline(id, found.pc.msb, found.pc.lsb);
  return true;
}

/** Double-clic sur une frontière : les deux cases fusionnent. */
export function mergeBitfieldEdge(id: string, k: number): void {
  edit(d => { const t = d.objects[id]!; t.props = asProps(mergeAt(bitfieldProps(t), k)); });
  const pc = pieceAt(bitfieldProps(sync.doc!.objects[id]!), k);
  sel.bsel = { id, a: pc.msb, b: pc.lsb };
  sel.draw();
  props.render(true);
  flash("Cases fusionnées.");
}

/** Touches quand une case est choisie : Entrée / F2 renommer, Suppr réserver, ← → case voisine (Maj : étendre). */
export function bitfieldKey(e: KeyboardEvent): boolean {
  const b = sel.bsel!, o = sync.doc?.objects[b.id], k = e.key;
  if (!o) return false;
  const hi = Math.max(b.a, b.b), lo = Math.min(b.a, b.b);
  if (k === "Enter" || k === "F2") editBitfieldInline(b.id, hi, lo);
  else if (k === "Delete" || k === "Backspace") bitfieldEdit({ op: "clear" });
  else if (k === "ArrowLeft" || k === "ArrowRight") {
    const p = bitfieldProps(o), r = busRange(p), d = k === "ArrowLeft" ? 1 : -1;
    if (e.shiftKey) sel.bsel = { ...b, b: Math.max(r.lo, Math.min(r.hi, b.b + d)) };
    else {
      const bit = Math.max(r.lo, Math.min(r.hi, d > 0 ? hi + 1 : lo - 1)), pc = pieceAt(p, bit);
      sel.bsel = { id: b.id, a: pc.msb, b: pc.lsb };
    }
    sel.draw();
    props.render(true);
  } else return false;
  return true;
}
