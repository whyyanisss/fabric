import type { SpecObject } from "../../core/model/types.ts";
import { setProps } from "../../core/model/index.ts";
import { fileTreeProps, rowRect, visibleRows } from "../../core/filetree/filetree.ts";
import { openTreeEditor } from "../dialogs/treeEditor.ts";
import { edit, flash, fonts, sync, workspace } from "../app/context.ts";
import { treeEdit } from "../panels/objectPanel.ts";
import { openInline } from "./inline.ts";

/** Grande fenêtre (icônes, collage), à la demande depuis le panneau. */
export function editFileTree(o: SpecObject): void {
  const page = sync.doc?.pages.find(p => p.id === o.page);
  if (!fonts || !page || !sync.editable) return;
  if (o.locked) { flash("Arborescence verrouillée."); return; }
  openTreeEditor({
    fonts, create: false, pageWidth: page.size.w, props: fileTreeProps(o),
    apply: props => { edit(d => setProps(d, [o.id], { ...props })); flash("Arborescence mise à jour."); }
  });
}

/** Renomme la `r`-ième ligne affichée, sur la page. Tab : ligne suivante (ajoutée au bout), Maj+Tab : précédente. */
export function renameTreeRow(id: string, r: number): void {
  const o = sync.doc?.objects[id];
  if (!o || o.type !== "filetree" || !sync.editable || o.locked) return;
  const rows = visibleRows(fileTreeProps(o)), index = rows[r];
  if (index === undefined) return;
  const box = rowRect(o, r), a = workspace.toClient(o.page, o.x + box.x, o.y + box.y), b = workspace.toClient(o.page, o.x + o.w, o.y + box.y + box.h);
  const nodes = () => fileTreeProps(sync.doc!.objects[id]!).nodes;
  openInline({
    rect: { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, value: fileTreeProps(o).nodes[index]!.name, placeholder: "nom", minWidth: 160,
    onCommit: v => edit(d => setProps(d, [id], { nodes: treeEdit(nodes(), `n${index}`, v) })),
    onTab: back => {
      const next = r + (back ? -1 : 1);
      if (next >= visibleRows(fileTreeProps(sync.doc!.objects[id]!)).length) edit(d => setProps(d, [id], { nodes: treeEdit(nodes(), "add") }));
      renameTreeRow(id, Math.max(0, next));
    }
  });
}
