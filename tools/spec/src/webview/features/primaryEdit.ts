import { connectorProps, connectorScene } from "../../core/connectors/connectors.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { pieces, bitfieldProps } from "../../core/bitfield/bitfield.ts";
import { edit, fonts, sel, sync, workspace } from "../app/context.ts";
import { openInline } from "./inline.ts";
import { renameBlockInline } from "./blockInline.ts";
import { bitSel, editBitfieldInline } from "./bitfield.ts";
import { richEdit } from "./text.ts";

/**
 * Règle unique (V1) : double-clic ou Entrée = éditer le texte principal de l'objet, SUR PLACE (jamais dans le
 * panneau). Ce module couvre les objets dont le texte principal est une ligne : fil (étiquette), état (nom), bloc
 * (titre), légende (texte), formule (source TeX), barre de bits (case choisie). Texte, forme, tableau et code ont leur
 * propre éditeur posé sur la page.
 */

const clientRect = (o: SpecObject, x: number, y: number, w: number, h: number) => {
  const a = workspace.toClient(o.page, x, y), b = workspace.toClient(o.page, x + w, y + h);
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
};

const setProp = (id: string, k: string, v: string) => edit(d => { const t = d.objects[id]; if (t) t.props = { ...t.props, [k]: v }; });

/** Renvoie true si l'objet a été pris en charge. */
export function editPrimaryInline(o: SpecObject): boolean {
  if (!sync.editable || o.locked) return false;
  if (o.type === "block") { renameBlockInline(o.id); return true; }
  if (o.type === "bitfield") {
    const b = bitSel() ?? (() => { const p = pieces(bitfieldProps(o))[0]; return p ? { a: p.msb, b: p.lsb } : null; })();
    if (b) editBitfieldInline(o.id, b.a, b.b);
    return true;
  }
  if (o.type === "connector") {
    const p = connectorProps(o), f = fonts ? connectorScene(o, fonts).fragments.find(x => x.role === "label") : undefined;
    const pts = p.points ?? [], mid = pts[Math.floor(pts.length / 2)] ?? [0, 0];
    const r = f ? clientRect(o, o.x + f.x - 2, o.y + f.y - 4, Math.max(16, f.text.length * 2), 5) : clientRect(o, o.x + mid[0] - 10, o.y + mid[1] - 2.5, 20, 5);
    openInline({ rect: r, value: p.label ?? "", placeholder: "étiquette (condition / action)", minWidth: 140, onCommit: v => setProp(o.id, "label", v) });
    return true;
  }
  if (o.type === "state") {
    openInline({ rect: clientRect(o, o.x, o.y + o.h / 2 - 3, o.w, 6), value: String((o.props as { name?: string }).name ?? ""), placeholder: "nom de l'état", onCommit: v => setProp(o.id, "name", v) });
    return true;
  }
  if (o.type === "caption") {
    openInline({ rect: clientRect(o, o.x, o.y, o.w, Math.max(5, o.h)), value: String((o.props as { text?: string }).text ?? ""), placeholder: "texte de la légende", minWidth: 220, onCommit: v => setProp(o.id, "text", v) });
    return true;
  }
  if (o.type === "math") {
    openInline({
      rect: clientRect(o, o.x, o.y, o.w, Math.max(6, o.h)), value: String((o.props as { tex?: string }).tex ?? ""), placeholder: "source TeX", minWidth: 260,
      onCommit: v => { if (sel.ids[0] !== o.id) sel.select([o.id]); richEdit("math", { tex: v }); }
    });
    return true;
  }
  return false;
}
