import { alignPorts, blockShift, resetPorts, straightenWire } from "../../core/blocks/align.ts";
import type { Id, SpecDocument } from "../../core/model/types.ts";
import { blockProps } from "../../core/blocks/blocks.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { edit, flash, sel, sync } from "../app/context.ts";
import { autoHelp } from "./help.ts";

/** Fils droits (clic droit sur des blocs ou des fils) : chaque action est une étape d'annulation. */

const blocksOf = (objs: SpecObject[]) => objs.filter(o => o.type === "block");
export const hasManualPorts = (objs: SpecObject[]) => blocksOf(objs).some(o => blockProps(o).ports.some(p => p.at !== undefined));

/** Déplace les ports des blocs sélectionnés en face des fils qui leur font face. */
export function straightenByPorts(): void {
  let n = 0;
  edit(d => { for (const o of blocksOf(sel.selectedObjects())) n += alignPorts(d, o.id); });
  flash(n ? `${n} port${n > 1 ? "s alignés" : " aligné"} : fils redressés.` : "Aucun port à aligner (fils déjà droits, ou en face d'un autre port).");
}

/** Déplace le bloc sélectionné pour redresser le plus de fils possible. */
export function straightenByBlock(): void {
  const o = blocksOf(sel.selectedObjects())[0], doc = sync.doc;
  if (!o || !doc) return;
  const s = blockShift(doc, o.id);
  if (!s) { flash("Aucun fil à redresser en déplaçant ce bloc."); return; }
  edit(d => { const t = d.objects[o.id]!; t.x += s.dx; t.y += s.dy; });
  flash(`Bloc déplacé de ${Math.abs(s.dx || s.dy)} mm : ${s.count} fil${s.count > 1 ? "s redressés" : " redressé"}.`);
}

/** Redresse les fils sélectionnés (le port d'arrivée vient en face du départ). */
export function straightenWires(): void {
  let n = 0;
  edit(d => { for (const c of sel.selectedObjects().filter(x => x.type === "connector")) if (straightenWire(d, c.id)) n++; });
  flash(n ? `${n} fil${n > 1 ? "s redressés" : " redressé"}.` : "Impossible sans sortir le port de son côté : essayer « Redresser les fils (déplacer le bloc) ».");
}

/** Retour à la répartition automatique des ports des blocs sélectionnés. */
export function autoPorts(): void {
  let n = 0;
  edit(d => { for (const o of blocksOf(sel.selectedObjects())) n += resetPorts(d.objects[o.id]!); });
  flash(`${n} port${n > 1 ? "s" : ""} replacé${n > 1 ? "s" : ""} automatiquement.`);
}

/**
 * Fil tout juste tiré : si ses deux ports se font face avec un petit décalage, le port d'arrivée (ou de départ) vient
 * en face de l'autre. Sans cela, chaque connexion faite à la main garde son petit Z et il faut redresser fil par fil.
 */
export function snapNewWire(d: SpecDocument, id: Id): void {
  if (autoHelp() && straightenWire(d, id)) setTimeout(() => flash("Port aligné : fil droit (Ctrl+Z pour annuler l'alignement)."), 0);
}

/**
 * Aimant des ports (après un déplacement à la souris) : les ports des blocs déplacés se mettent en face des fils qui
 * leur font face, quand c'est possible ; un fil qui pouvait être droit le devient. Seuls les fils vers des objets
 * restés en place comptent.
 */
export function snapMovedPorts(d: SpecDocument, ids: Id[]): void {
  if (!autoHelp()) return; // aide automatique coupée (barre d'état)
  let n = 0;
  for (const id of ids) if (d.objects[id]?.type === "block") n += alignPorts(d, id);
  if (n) setTimeout(() => flash(`${n} port${n > 1 ? "s alignés" : " aligné"} sur ${n > 1 ? "leurs fils" : "son fil"} (Ctrl+Z pour annuler).`), 0);
}
