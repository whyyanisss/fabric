import type { SpecObject } from "../../core/model/types.ts";
import { columnAligns, gridSpan, isBooktabs, rulesOf, tableProps, tableStyle } from "../../core/tables/tables.ts";

/**
 * Sections « Tableau » et « Cellules » du panneau Propriétés.
 * Tableau : lignes d'en-tête, bordures, zébrage, couleur d'en-tête, largeur de chaque colonne (mm).
 * Cellules (plage sélectionnée d'un clic, Maj+clic ou Maj+flèches) : alignement, fond, lignes, colonnes, fusion.
 */

export type CellRange = { r1: number; c1: number; r2: number; c2: number };

const HEADER_COLORS = ["#FFFFFF", "#E5E7EB", "#CBD5E1", "#1E293B", "#334155", "#64748B", "#1D4ED8", "#0F766E", "#15803D", "#B45309", "#B91C1C", "#7C3AED", "#E8590C"];
const TEXT_COLORS = ["#111827", "#64748B", "#B91C1C", "#C2410C", "#B45309", "#15803D", "#0F766E", "#1D4ED8", "#7C3AED", "#FFFFFF"];
const CELL_FILLS = ["#FEF3C7", "#FFEDD5", "#FEE2E2", "#DCFCE7", "#DBEAFE", "#EDE9FE", "#F1F5F9", "#E2E8F0", "#CFFAFE", "#FCE7F3"];
const BORDER_COLORS = ["#94A3B8", "#CBD5E1", "#64748B", "#334155", "#111827", "#1D4ED8", "#0F766E", "#B91C1C", "#E8590C", "#7C3AED"];
const ZEBRA_FILLS = ["#F3F4F6", "#F8FAFC", "#EFF6FF", "#F0FDF4", "#FEFCE8", "#FFF7ED", "#FAF5FF", "#FDF2F8"];

export function tableSections(o: SpecObject | null, cell: CellRange | null, dis: string, swatches: (key: string, colors: string[], cur: string | null, none: boolean, dis: string) => string): string {
  if (!o || o.type !== "table") return "";
  const p = tableProps(o), st = tableStyle(o), ru = rulesOf(p), book = isBooktabs(p), [top, end] = gridSpan(p);
  const s = `<section><h5>Tableau <span>${end - top} × ${p.cols.length}</span></h5>
    ${cell ? "" : `<p class="pp-desc">Cliquer dans une cellule pour régler son fond, son texte et son alignement.</p>`}
    <label class="pp-line"><span>Lignes d'en-tête</span><input data-tt="headerRows" type="number" min="0" max="${end - top}" step="1" value="${p.headerRows - top}"${dis}><i>l.</i></label>
    <div class="pp-field"><span>Présentation</span><div class="pp-seg" role="group" aria-label="Présentation"><button data-tlook="booktabs" class="${book ? "on" : ""}" aria-pressed="${book}" title="Filets en haut, en bas et sous l'en-tête, nombres à droite"${dis}>Filets</button><button data-tlook="grid" class="${book ? "" : "on"}" aria-pressed="${!book}" title="En-tête sur fond et bordures au choix"${dis}>Grille</button></div></div>
    <div class="pp-field"><span>Autour</span><div class="pp-seg" role="group" aria-label="Titre et note"><button data-to="title" class="${top ? "on" : ""}" aria-pressed="${!!top}" title="Titre centré au-dessus du tableau (Entrée : sous-titre)"${dis}>Titre</button><button data-to="note" class="${end < p.cells.length ? "on" : ""}" aria-pressed="${end < p.cells.length}" title="Note ou source sous le tableau"${dis}>Note</button></div></div>
    <button type="button" class="pp-add" data-to="plot" title="Une série par colonne de nombres ; plusieurs cases choisies : elles seules"${dis}>Créer un graphique</button>
    <label class="pp-line"><span>Épaisseur</span><input data-tbw type="number" min="0.05" max="2" step="0.05" value="${st.borderWidth ?? 0.2}"${dis}><i>mm</i></label>
    ${book ? "" : `<div class="pp-field"><span>Bordures</span><div class="pp-seg" role="group" aria-label="Bordures">${([["outer", "Contour", "Contour du tableau"], ["h", "Lignes", "Traits horizontaux entre les lignes"], ["v", "Colonnes", "Traits verticaux entre les colonnes"]] as const).map(([k, l, t]) => `<button data-trule="${k}" class="${ru[k] ? "on" : ""}" aria-pressed="${ru[k]}" title="${t}"${dis}>${l}</button>`).join("")}</div></div>`}
    <div class="pp-field"><span>${book ? "Couleur des filets" : "Couleur des bordures"}</span>${swatches("borderColor", BORDER_COLORS, st.borderColor, false, dis)}</div>
    <label class="pp-chk2"><input type="checkbox" data-tt="zebra"${p.zebra ? " checked" : ""}${dis}> Lignes zébrées</label>
    ${p.zebra ? `<div class="pp-field"><span>Couleur du zébrage</span>${swatches("zebraFill", ZEBRA_FILLS, st.zebraFill, false, dis)}</div>` : ""}
    <label class="pp-chk2" title="La partie qui dépasse la marge du bas continue en haut des pages suivantes, lignes d'en-tête répétées (pages ajoutées si besoin)"><input type="checkbox" data-tt="split"${p.split ? " checked" : ""}${dis}> Suite sur les pages suivantes${p.breaks?.length ? ` <i>(${p.breaks.length + 1} parties)</i>` : ""}</label>
    <div class="pp-field" style="margin-top:8px"><span>Couleur d'en-tête</span>${swatches("headerFill", HEADER_COLORS, st.headerFill, false, dis)}</div>
    <div class="pp-field"><span>Largeur des colonnes <i>mm</i></span><div class="pp-cols">${p.cols.map((w, i) => `<input data-tw="${i}" type="number" min="5" step="1" value="${Math.round(w * 10) / 10}" title="Colonne ${i + 1}"${dis}>`).join("")}</div></div>
  </section>`;
  if (!cell) return s;
  const r0 = Math.min(cell.r1, cell.r2), r1 = Math.max(cell.r1, cell.r2), c0 = Math.min(cell.c1, cell.c2), c1 = Math.max(cell.c1, cell.c2);
  const first = p.cells[r0]?.[c0];
  const range = r0 !== r1 || c0 !== c1;
  const al = first?.align ?? (r0 < top ? "center" : r0 >= end ? "left" : isBooktabs(p) ? columnAligns(p)[c0] : null) ?? "left";
  // Une cellule est choisie : c'est elle qu'on règle, le tableau vient après.
  return `<section><h5>Cellules <span>${range ? `L${r0 + 1}C${c0 + 1} → L${r1 + 1}C${c1 + 1}` : `ligne ${r0 + 1}, colonne ${c0 + 1}`}</span></h5>
    <div class="pp-seg" role="group" aria-label="Alignement">${[["left", "⯇ Gauche"], ["center", "Centre"], ["right", "Droite ⯈"]].map(([v, l]) => `<button data-tal="${v}" class="${al === v ? "on" : ""}"${dis}>${l}</button>`).join("")}</div>
    <div class="pp-field"><span>Fond</span>${swatches("cellFill", CELL_FILLS, first?.fill ?? null, true, dis)}</div>
    <div class="pp-field"><span>Texte</span><div class="pp-row tb-fmt"><button data-to="bold" title="Gras (Ctrl+B)"${dis}><b>G</b></button><button data-to="italic" title="Italique (Ctrl+I)"${dis}><i>I</i></button><button data-to="plain" title="Effacer la mise en forme"${dis}>Effacer</button></div></div>
    <div class="pp-field"><span>Couleur du texte <button class="pp-auto" data-s="cellText" data-v=""${dis}>Auto</button></span>${swatches("cellText", TEXT_COLORS, null, false, dis)}</div>
    <p class="pp-desc">Lignes, colonnes, fusion : clic droit ▸ Tableau, ou la barre au-dessus du tableau.</p>
  </section>` + s;
}
