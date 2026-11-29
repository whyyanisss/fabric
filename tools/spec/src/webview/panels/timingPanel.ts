import type { SpecObject } from "../../core/model/types.ts";
import { signalsToText, timingProps } from "../../core/timing/timing.ts";

/**
 * Section « Chronogramme » du panneau (J16). Des cycles choisis (clic ou glisser dans les formes d'onde) : palette
 * des valeurs, valeur de bus, nom du signal, signaux et cycles. Toujours : le texte des signaux (ou un JSON WaveDrom).
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const BUS_COLORS: [string, string, string][] = [["=", "#FFFFFF", "Blanc"], ["3", "#FEF9C3", "Jaune"], ["4", "#FFEDD5", "Orange"], ["5", "#DBEAFE", "Bleu"], ["6", "#DCFCE7", "Vert"], ["7", "#F3E8FF", "Violet"]];

export function timingSection(o: SpecObject, tc: { r1: number; c1: number; r2: number; c2: number } | null, bus: { label: string; color: string }, dis: string): string {
  const p = timingProps(o);
  let edit = "";
  if (tc) {
    const r1 = Math.min(tc.r1, tc.r2), r2 = Math.max(tc.r1, tc.r2), c1 = Math.min(tc.c1, tc.c2), c2 = Math.max(tc.c1, tc.c2);
    const btn = (v: string, label: string, title: string) => `<button data-tp="${v}" title="${title}"${dis}>${label}</button>`;
    edit = `<div class="tm-edit">
      <p class="pp-desc">${r1 === r2 ? `<b>${esc(p.signals[r1]?.name || "—")}</b>` : `${r2 - r1 + 1} signaux`}, cycle${c1 === c2 ? ` ${c1}` : `s ${c1}–${c2}`}</p>
      <div class="pp-seg tm-pal">
        ${btn("0", "0", "Niveau bas (0)")}${btn("1", "1", "Niveau haut (1)")}${btn("x", "X", "Inconnu (X)")}${btn("z", "Z", "Haute impédance (Z)")}
        ${btn("p", "⎍", "Horloge, front montant (P)")}${btn("n", "⎎", "Horloge, front descendant (N)")}${btn("continue", "→", "Prolonger (. ou Suppr)")}
      </div>
      <div class="tm-bus">
        <button data-tp="bus" class="pp-add" title="Valeur de bus (=)"${dis}>Bus</button>
        <input data-tv="label" value="${esc(bus.label)}" placeholder="valeur" spellcheck="false"${dis}>
        <select data-tv="color" title="Couleur"${dis}>${BUS_COLORS.map(([v, , l]) => `<option value="${v}"${v === bus.color ? " selected" : ""}>${l}</option>`).join("")}</select>
      </div>
      ${r1 === r2 ? `<label class="pp-text"><span>Nom</span><input data-tn value="${esc(p.signals[r1]?.name ?? "")}" spellcheck="false"${dis}></label>` : ""}
      <div class="pp-row">${btn("+sig", "+ Signal", "Ajouter un signal en dessous")}${btn("-sig", "− Signal", "Supprimer")}${btn("+cyc", "+ Cycle", "")}${btn("-cyc", "− Cycle", "")}</div>
    </div>`;
  }
  return `<section><h5>Chronogramme <span>${p.signals.length} signaux</span></h5>
    ${edit || `<p class="pp-desc">Cliquer ou glisser sur les cycles pour les modifier.</p>`}
    <div class="pp-grid2">
      <label class="pp-line"><span>Cycle</span><input data-tm="cycleW" type="number" min="2" max="60" step="1" value="${p.cycleW ?? 8}"${dis}><i>mm</i></label>
      <label class="pp-chk2"><input type="checkbox" data-tm="grid"${p.grid ? " checked" : ""}${dis}> Grille</label>
    </div>
    <label class="pp-chk2"><input type="checkbox" data-tm="numbers"${p.numbers ? " checked" : ""}${dis}> Numéros des cycles</label>
    <details class="tm-text"><summary>Texte / WaveDrom</summary>
      <textarea data-tm="signals" rows="${Math.min(14, p.signals.length + 2)}" spellcheck="false" class="tm-src" title="nom | forme | valeurs. On peut coller un JSON WaveDrom."${dis}>${esc(signalsToText(p.signals))}</textarea>
    </details>
  </section>`;
}
