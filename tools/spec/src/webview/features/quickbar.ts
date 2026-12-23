import { boundsOf } from "../../core/model/objectOps.ts";
import { icon } from "../app/icons.ts";
import { union } from "../../core/geometry/geometry.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { edit, sel, sync, workspace } from "../app/context.ts";
import { reversedConnector } from "../panels/connPanel.ts";
import { deleteSelection, duplicateSelection, editSelection, groupSelection, linkSelection, toggleLock } from "./objects.ts";
import { arrangeDiagram, canArrange } from "./arrange.ts";
import { copyStyle, hasCopiedStyle, pasteStyleToSelection } from "./defaults.ts";
import { signalTable } from "./signals.ts";
import { straightenByPorts, straightenWires } from "./align.ts";
import { renameBlockInline } from "./blockInline.ts";
import { bitSel, bitfieldEdit, editBitfieldInline } from "./bitfield.ts";
import { cropImage } from "./crop.ts";
import { groupUnderTitle, runTableOp } from "./tables.ts";
import { alignObjects, distributeObjects } from "../../core/model/objectOps.ts";
import { gridSpan, tableProps } from "../../core/tables/tables.ts";

/**
 * Barre d'outils contextuelle : posée au-dessus de la sélection, elle offre les quelques actions utiles pour ce qui
 * est sélectionné (le panneau garde les réglages détaillés). Cachée pendant un geste ou une saisie.
 */

interface Btn { icon: string; title: string; run: () => void; danger?: boolean }

let bar: HTMLDivElement | null = null;
let key = "";

function buttons(objs: SpecObject[]): Btn[] {
  const one = objs.length === 1 ? objs[0]! : null, out: Btn[] = [];
  const ro = !sync.editable;
  if (ro) return out;
  // Tout verrouillé : une seule chose à offrir, le déverrouiller.
  if (objs.every(o => o.locked)) return [{ icon: "lock", title: "Déverrouiller (Ctrl+L)", run: toggleLock }];
  if (one?.type === "block") {
    out.push({ icon: "rename", title: "Renommer (double-clic sur le bloc)", run: () => renameBlockInline(one.id) });
    out.push({ icon: "table", title: "Créer le tableau des signaux", run: signalTable });
    out.push({ icon: "straighten", title: "Redresser les fils (aligner les ports)", run: straightenByPorts });
  } else if (one?.type === "bitfield") {
    const b = bitSel();
    if (b) {
      out.push({ icon: "rename", title: "Renommer la case (double-clic, Entrée)", run: () => editBitfieldInline(one.id, b.a, b.b) });
      out.push({ icon: "scissors", title: "Couper la case en deux (Alt+clic à l'endroit voulu)", run: () => bitfieldEdit({ op: "split" }) });
      out.push({ icon: "merge", title: "Fusionner avec la case de droite", run: () => bitfieldEdit({ op: "merge", dir: -1 }) });
      out.push({ icon: "reserve", title: "Réserver (Suppr)", run: () => bitfieldEdit({ op: "clear" }) });
    }
  } else if (one?.type === "image") {
    out.push({ icon: "crop", title: "Recadrer (double-clic, Entrée)", run: () => cropImage(one.id) });
  } else if (one?.type === "connector") {
    out.push({ icon: "rename", title: "Étiquette (double-clic)", run: editSelection });
    out.push({ icon: "straighten", title: "Redresser ce fil", run: straightenWires });
    out.push({ icon: "reverse", title: "Inverser le sens", run: () => edit(d => { const t = d.objects[one.id]!; t.props = { ...t.props, ...reversedConnector(t) }; }) });
  } else if (one?.type === "table") {
    out.push({ icon: "rename", title: "Modifier la cellule (double-clic)", run: editSelection });
    // Sans case choisie : la dernière (ligne ajoutée à la fin, colonne à droite).
    const op = (name: string) => () => {
      if (sel.cell?.id !== one.id) { const p = tableProps(one), r = gridSpan(p)[1] - 1, c = p.cols.length - 1; sel.cell = { id: one.id, r1: r, c1: c, r2: r, c2: c }; }
      runTableOp(name);
    };
    out.push({ icon: "rowPlus", title: "Ligne en dessous", run: op("rowBelow") });
    out.push({ icon: "colPlus", title: "Colonne à droite", run: op("colRight") });
    if (sel.cell?.id === one.id && sel.cell.c1 !== sel.cell.c2) out.push({ icon: "group", title: "Grouper ces colonnes sous un titre", run: groupUnderTitle });
    if (sel.cell?.id === one.id) out.push({ icon: "sortUp", title: "Trier par cette colonne", run: () => runTableOp("sortUp") });
    out.push({ icon: "plot", title: "Créer un graphique", run: () => runTableOp("plot") });
  } else if (one && ["text", "shape", "state", "code", "math", "timing", "asmpipe", "filetree", "caption"].includes(one.type)) {
    out.push({ icon: "rename", title: "Modifier (double-clic, Entrée)", run: editSelection });
  } else if (objs.length > 1) {
    const al = (icon: string, title: string, mode: Parameters<typeof alignObjects>[2]) => out.push({ icon, title, run: () => edit(d => alignObjects(d, sel.ids, mode)) });
    al("alignLeft", "Aligner à gauche", "left"); al("alignHCenter", "Centrer horizontalement", "hcenter"); al("alignRight", "Aligner à droite", "right");
    al("alignTop", "Aligner en haut", "top"); al("alignVCenter", "Centrer verticalement", "vcenter"); al("alignBottom", "Aligner en bas", "bottom");
    if (objs.length >= 3) {
      out.push({ icon: "distH", title: "Répartir horizontalement", run: () => edit(d => distributeObjects(d, sel.ids, "h")) });
      out.push({ icon: "distV", title: "Répartir verticalement", run: () => edit(d => distributeObjects(d, sel.ids, "v")) });
    }
    if (objs.length === 2 && objs.every(o => o.type !== "connector") && objs[0]!.page === objs[1]!.page) out.push({ icon: "link", title: "Relier par une flèche", run: linkSelection });
    if (canArrange()) out.push({ icon: "arrange", title: "Ranger de gauche à droite", run: arrangeDiagram });
    out.push({ icon: "group", title: "Grouper (Ctrl+G)", run: groupSelection });
  }
  if (one) out.push({ icon: "brush", title: "Copier le style (Ctrl+Alt+C)", run: copyStyle });
  if (hasCopiedStyle()) out.push({ icon: "paint", title: "Coller le style (Ctrl+Alt+V)", run: pasteStyleToSelection });
  out.push({ icon: "duplicate", title: "Dupliquer (Ctrl+D)", run: duplicateSelection });
  out.push({ icon: "trash", title: "Supprimer (Suppr)", run: deleteSelection, danger: true });
  return out;
}

/** Met à jour la barre (appelé après chaque dessin du calque de sélection). */
export function updateQuickbar(): void {
  if (!bar) return;
  const objs = sel.selectedObjects(), editing = !!document.querySelector(".bf-inline, .spec-fmt, .ProseMirror-focused, textarea.code-edit, textarea.math-keys, .tree-name, .spec-edit");
  if (!objs.length || sel.busy || editing || (objs.some(o => o.locked) && !objs.every(o => o.locked)) || !sync.editable) { bar.hidden = true; key = ""; return; }
  const page = objs[0]!.page, box = union(objs.filter(o => o.page === page).map(boundsOf));
  if (!box) { bar.hidden = true; return; }
  const list = buttons(objs);
  const k = objs.map(o => o.id).join() + "|" + list.map(b => b.icon).join();
  if (k !== key) {
    key = k;
    bar.replaceChildren(...list.map(b => {
      const el = document.createElement("button");
      el.innerHTML = icon(b.icon);
      el.title = b.title;
      el.setAttribute("aria-label", b.title.replace(/ \(.*\)$/, ""));
      if (b.danger) el.className = "danger";
      el.addEventListener("pointerdown", e => e.stopPropagation());
      el.addEventListener("click", e => { e.stopPropagation(); b.run(); });
      return el;
    }));
  }
  bar.hidden = list.length === 0;
  const a = workspace.toClient(page, box.x, box.y), b = workspace.toClient(page, box.x + box.w, box.y + box.h);
  const ws = document.getElementById("ws")!.getBoundingClientRect(), w = bar.offsetWidth || 200, h = bar.offsetHeight || 30;
  let top = a.y - h - 26; // au-dessus (place pour la poignée de rotation)
  if (top < ws.top + 4) top = b.y + 18; // sinon dessous
  const left = Math.max(ws.left + 4, Math.min(ws.right - w - 4, (a.x + b.x) / 2 - w / 2));
  bar.style.left = `${left}px`;
  bar.style.top = `${Math.max(ws.top + 4, Math.min(ws.bottom - h - 4, top))}px`;
}

/** Barre d'état : combien d'objets sont choisis, et leur encombrement. */
function selectionInfo(): void {
  const objs = sel.selectedObjects(), box = objs.length ? union(objs.map(boundsOf)) : null, mm = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
  document.getElementById("st-sel")!.textContent = box ? `${objs.length > 1 ? `${objs.length} objets · ` : ""}${mm(box.w)} × ${mm(box.h)} mm` : "";
}

export function install(): void {
  bar = document.createElement("div");
  bar.id = "quickbar";
  bar.hidden = true;
  document.body.appendChild(bar);
  const draw = sel.draw.bind(sel);
  sel.draw = () => { draw(); updateQuickbar(); selectionInfo(); };
  document.getElementById("ws")?.addEventListener("scroll", () => updateQuickbar(), { passive: true });
  addEventListener("resize", () => updateQuickbar());
  // Une saisie s'ouvre après le dessin de la sélection : la barre se cache dès que le curseur y entre.
  document.addEventListener("focusin", () => updateQuickbar());
}
