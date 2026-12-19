import type { SpecObject } from "../../core/model/types.ts";
import { setProps } from "../../core/model/index.ts";
import { asmPipeProps } from "../../core/asmpipe/asmpipe.ts";
import { openAsmEditor } from "../dialogs/asmEditor.ts";
import { edit, flash, fonts, sync } from "../app/context.ts";

/** Rouvre la fenêtre d'un pipeline assembleur déjà posé (double-clic, Entrée ou bouton du panneau). */
export function editAsmPipe(o: SpecObject): void {
  const page = sync.doc?.pages.find(p => p.id === o.page);
  if (!fonts || !page || !sync.editable) return;
  if (o.locked) { flash("Schéma verrouillé."); return; }
  openAsmEditor({
    fonts, create: false, pageWidth: page.size.w, props: asmPipeProps(o),
    apply: props => { edit(d => setProps(d, [o.id], { ...props })); flash("Schéma mis à jour."); }
  });
}
