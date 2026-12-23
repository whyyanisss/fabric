import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { plainText, type RtDoc } from "../text/richtext.ts";

/** Les objets d'une page vus en liste : leur nom, leur ordre, ceux qui se ressemblent. */

const KIND: Record<string, string> = {
  text: "Texte", block: "Bloc", shape: "Forme", connector: "Fil", state: "État", table: "Tableau", image: "Image", code: "Code", math: "Formule",
  plot: "Graphique", timing: "Chronogramme", bitfield: "Champs de bits", asmpipe: "Pipeline", filetree: "Arborescence", caption: "Légende", toc: "Sommaire", instance: "Composant"
};
export const kindLabel = (o: SpecObject): string => KIND[o.type] ?? "Objet";

/** Ce qui distingue l'objet : son titre, son premier mot, son nom… ; vide s'il n'a rien d'écrit (une formule n'est pas montrée en TeX). */
export function objectText(o: SpecObject): string {
  const p = o.props as Record<string, unknown>;
  const rich = (v: unknown) => (v ? plainText(v as RtDoc) : "");
  const s = o.type === "text" ? rich(p.content) : o.type === "shape" ? rich(p.label)
    : o.type === "table" ? (p.cells as { text: RtDoc }[][]).flat().map(c => plainText(c.text)).find(t => t.trim()) ?? ""
    : o.type === "connector" ? p.label : o.type === "code" || o.type === "asmpipe" ? p.source
    : o.type === "caption" ? p.text : o.type === "bitfield" ? p.bus : o.type === "timing" ? (p.signals as { name: string }[])[0]?.name
    : o.type === "filetree" ? (p.nodes as { name: string }[])[0]?.name : p.title ?? p.name;
  return typeof s === "string" ? (s.split("\n").find(l => l.trim()) ?? "").trim().slice(0, 60) : "";
}

export const objectName = (o: SpecObject): string => { const t = objectText(o); return kindLabel(o) + (t ? ` « ${t.slice(0, 30)} »` : ""); };

/** Objets de la page du même genre : même type, et même forme, catégorie de bloc ou tracé selon le type. */
export function similarTo(doc: SpecDocument, id: Id): Id[] {
  const o = doc.objects[id];
  if (!o) return [];
  const genre = (x: SpecObject) => [x.type, x.type === "shape" ? x.props.shape : x.type === "block" ? x.props.category : x.type === "connector" ? x.props.route === "arc" : ""].join("|");
  return (doc.pages.find(p => p.id === o.page)?.order ?? []).filter(k => { const x = doc.objects[k]; return !!x && !x.hidden && genre(x) === genre(o); });
}

/** Place un objet juste devant (`above`) ou juste derrière un autre dans l'empilement de sa page. */
export function moveNextTo(doc: SpecDocument, id: Id, ref: Id, above: boolean): void {
  const p = doc.pages.find(x => x.order.includes(id));
  if (!p || id === ref || !p.order.includes(ref)) return;
  const order = p.order.filter(x => x !== id);
  order.splice(order.indexOf(ref) + (above ? 1 : 0), 0, id);
  p.order = order;
}

/** « 1-3, 5, 8- » → numéros de pages dans l'ordre, sans doublon ; vide : toutes. Null : incompréhensible, ou aucune page. */
export function parsePages(text: string, count: number): number[] | null {
  const all = Array.from({ length: count }, (_, i) => i + 1), t = text.trim().replace(/\s*[-–]\s*/g, "-");
  if (!t) return all;
  const keep = new Set<number>();
  for (const part of t.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d*)(?:(-)(\d*))?$/.exec(part);
    if (!m || (!m[1] && !m[3])) return null;
    const a = m[1] ? Number(m[1]) : 1, b = m[2] ? (m[3] ? Number(m[3]) : count) : a;
    if (a > b) return null;
    for (const n of all) if (n >= a && n <= b) keep.add(n);
  }
  return keep.size ? all.filter(n => keep.has(n)) : null;
}
