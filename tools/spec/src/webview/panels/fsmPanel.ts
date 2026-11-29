import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import { DEFAULT_STATE_STYLE, stateProps, stateStyle } from "../../core/fsm/fsm.ts";
import { OUTPUT_CHOICES } from "../../core/fsm/outputs.ts";
import { checkMachine, machineOf, type Machine } from "../../core/fsm/machine.ts";

/**
 * Sections « État » et « Machine » du panneau Propriétés. État : nom, initial, final, sorties de Moore (une par
 * ligne, écrites hors de la bulle, côté automatique ou choisi), couleurs. Machine (celle des états sélectionnés) :
 * vérification en direct, sélection, ajustement des bulles, tableaux et squelette Verilog générés.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const FILLS = ["#FFFFFF", "#F3F4F6", "#FEF3C7", "#FFEDD5", "#FEE2E2", "#DCFCE7", "#DBEAFE", "#EDE9FE", "#CFFAFE", "#FCE7F3"];
const STROKES = ["#1F2937", "#64748B", "#B91C1C", "#E8590C", "#D97706", "#15803D", "#0891B2", "#1D4ED8", "#7C3AED", "#DB2777"];

/** Machine des états sélectionnés (vide si la sélection n'est pas faite d'états). */
export function selectedMachine(doc: SpecDocument | null, objs: SpecObject[]): Machine | null {
  return doc && objs.length && objs.every(o => o.type === "state") ? machineOf(doc, objs.map(o => o.id)) : null;
}

function machineSection(m: Machine, dis: string): string {
  const issues = checkMachine(m), nT = m.transitions.length, nS = m.states.length;
  const list = issues.length
    ? `<ul class="pp-issues">${issues.map(i => `<li class="${i.level}"${i.ids.length ? ` data-fsmsel="${i.ids.join(",")}" title="Sélectionner"` : ""}>${esc(i.msg)}</li>`).join("")}</ul>`
    : `<div class="pp-ok">Aucun défaut détecté.</div>`;
  return `<section><h5>Machine <span>${nS} état${nS > 1 ? "s" : ""}, ${nT} transition${nT > 1 ? "s" : ""}</span></h5>
    ${list}
    <div class="pp-row"><button data-p="fsm:select" title="Sélectionner tous les états et transitions">Tout sélectionner</button><button data-p="fsm:fit"${dis} title="Plus petite bulle pour chaque état de la machine">Ajuster les bulles</button></div>
    <div class="pp-row"><button data-p="fsm:table"${dis} title="Tableau état / condition / état suivant / action, sous le diagramme">Tableau des transitions</button><button data-p="fsm:outputs"${dis} title="Un état par ligne, un signal par colonne">Tableau des sorties</button></div>
    <div class="pp-row"><button data-p="fsm:verilog"${dis} title="Squelette Verilog (deux processus), à relire">Code Verilog</button></div>
  </section>`;
}

export function stateSections(doc: SpecDocument | null, objs: SpecObject[], dis: string, swatches: (key: string, colors: string[], cur: string | null, none: boolean, dis: string) => string): string {
  const states = objs.length && objs.every(o => o.type === "state") ? objs : [];
  if (!states.length) return "";
  const p = stateProps(states[0]!), st = stateStyle(states[0]!), single = states.length === 1;
  const m = selectedMachine(doc, states);
  return `<section><h5>État</h5>
    ${single ? `<label class="pp-text"><span>Nom</span><input data-st="name" value="${esc(p.name)}"${dis}></label>
    <label class="pp-text"><span>Sorties actives (une par ligne)</span><textarea data-st="outputs" rows="${Math.max(2, (p.outputs ?? "").split("\n").length)}" placeholder="busy&#10;sel = 2" spellcheck="false"${dis}>${esc(p.outputs ?? "")}</textarea></label>` : ""}
    <label class="pp-text"><span>Côté des sorties</span><select data-st="outAt"${dis}>${OUTPUT_CHOICES.map(o => `<option value="${o.deg ?? ""}"${(o.deg ?? undefined) === p.outAt ? " selected" : ""}>${o.label}</option>`).join("")}</select></label>
    <div class="pp-grid2">
      <label class="pp-chk2"><input type="checkbox" data-st="initial"${p.initial ? " checked" : ""}${dis}> Initial</label>
      <label class="pp-chk2"><input type="checkbox" data-st="final"${p.final ? " checked" : ""}${dis}> Final</label>
    </div>
    <div class="pp-field"><span>Fond</span>${swatches("fill", FILLS, st.fill ?? DEFAULT_STATE_STYLE.fill, false, dis)}</div>
    <div class="pp-field"><span>Contour et texte</span>${swatches("stroke", STROKES, st.stroke ?? DEFAULT_STATE_STYLE.stroke, false, dis)}</div>
    <div class="pp-row"><button data-p="fitblock"${dis} title="Plus petite bulle où le nom tient">Ajuster au contenu</button></div>
  </section>
  ${m?.states.length ? machineSection(m, dis) : ""}`;
}

/** Saisie dans un champ de l'état : correctif des propriétés (clé à undefined = retirée). */
export function stateChange(t: HTMLInputElement): Record<string, unknown> | null {
  const k = t.dataset.st;
  if (!k) return null;
  if (k === "initial" || k === "final") return { [k]: t.checked ? true : undefined };
  if (k === "outputs") {
    const v = t.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).join("\n");
    return { outputs: v || undefined };
  }
  if (k === "outAt") return t.value === "" ? { outAt: undefined } : { outAt: Number(t.value), outAuto: undefined };
  return t.value.trim() ? { name: t.value.trim() } : null;
}
