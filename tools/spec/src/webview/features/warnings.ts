/** Avertissements cliquables : chacun propose de quoi le régler. */
import { bringInside, outsideObjects } from "../../core/model/pageOps.ts";
import { brokenRefs } from "../../core/docs/docfields.ts";
import { blockProps } from "../../core/blocks/blocks.ts";
import { connectorProps, portWidths } from "../../core/connectors/connectors.ts";
import type { Id, SpecObject } from "../../core/model/types.ts";
import { showMenu, type MenuItem } from "../dialogs/menu.ts";
import { edit, flash, sel, sync, workspace } from "../app/context.ts";

const KIND: Record<string, string> = { text: "Texte", block: "Bloc", shape: "Forme", connector: "Fil", state: "État", table: "Tableau", image: "Image", code: "Code", math: "Formule", plot: "Graphique" };
function nameOf(o: SpecObject): string {
  const p = o.props as { title?: unknown; name?: unknown };
  const n = typeof p.title === "string" && p.title ? p.title : typeof p.name === "string" ? p.name : "";
  return (KIND[o.type] ?? "Objet") + (n ? ` « ${n.split("\n")[0]!.slice(0, 30)} »` : "");
}

const show = (o: SpecObject) => { workspace.scrollToPage(o.page); sel.select([o.id]); };

function repair(pageId: Id, ids?: Id[]): void {
  if (!sync.editable) return;
  edit(d => bringInside(d, d.pages.find(p => p.id === pageId)!, ids));
  const doc = sync.doc!, left = outsideObjects(doc, doc.pages.find(p => p.id === pageId)!).length;
  flash(left ? `${left} objet${left > 1 ? "s dépassent" : " dépasse"} encore (plus grand que la page : agrandir la page ou le réduire). Ctrl+Z pour annuler.` : "Ramené dans la page (Ctrl+Z pour annuler).");
}

/** Clic sur « ⚠ n objets hors page ». */
export function offPageMenu(pageId: Id, x: number, y: number): void {
  const doc = sync.doc, page = doc?.pages.find(p => p.id === pageId);
  if (!doc || !page) return;
  const out = outsideObjects(doc, page), ro = !sync.editable;
  if (!out.length) return;
  const items: (MenuItem | "-")[] = [{ label: "Tout ramener dans la page", disabled: ro, run: () => repair(pageId) }, "-"];
  for (const o of out.slice(0, 12)) items.push({ label: nameOf(o), run: () => show(o), items: [
    { label: "Ramener dans la page", disabled: ro, run: () => { repair(pageId, [o.id]); show(sync.doc!.objects[o.id]!); } },
    { label: "Sélectionner", run: () => show(o) },
    { label: "Supprimer", disabled: ro, danger: true, run: () => { sel.select([o.id]); edit(d => { delete d.objects[o.id]; const p = d.pages.find(q => q.id === pageId)!; p.order = p.order.filter(i => i !== o.id); }); flash("Supprimé (Ctrl+Z pour annuler)."); } }
  ] });
  showMenu(x, y, items);
}

/** Entrées du menu Document pour les renvois vers une légende qui n'existe pas. */
export function brokenRefItems(): MenuItem[] {
  const doc = sync.doc;
  if (!doc) return [];
  return brokenRefs(doc).map(key => {
    const token = `{{ref:${key}}}`, holders = Object.values(doc.objects).filter(o => JSON.stringify(o.props).includes(token));
    return { label: `⚠ Renvoi cassé : ${key}`, run: () => holders[0] && show(holders[0]), items: [
      { label: "Aller au texte", run: () => holders[0] && show(holders[0]) },
      { label: "Retirer le renvoi", disabled: !sync.editable, run: () => edit(d => {
        for (const h of holders) { const o = d.objects[h.id]!; o.props = JSON.parse(JSON.stringify(o.props).split(token).join("")) as Record<string, unknown>; }
      }) }
    ] };
  });
}

/** Fil entre deux ports de largeurs différentes : l'un des deux prend la largeur de l'autre. */
export function matchWidth(wireId: Id, change: "from" | "to"): void {
  const doc = sync.doc, wire = doc?.objects[wireId];
  if (!doc || !wire || !sync.editable) return;
  const widths = portWidths(doc, wire), end = connectorProps(wire)[change];
  if (!widths || !("port" in end)) return;
  const width = widths[change === "from" ? 1 : 0];
  edit(d => { const b = d.objects[end.obj]!; b.props = { ...b.props, ports: blockProps(b).ports.map(p => (p.id === end.port ? { ...p, width } : p)) }; });
  flash(`Port passé à ${width} bit${width > 1 ? "s" : ""} (Ctrl+Z pour annuler).`);
}
