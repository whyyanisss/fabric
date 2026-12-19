import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import { blockProps } from "../../core/blocks/blocks.ts";
import { DEFAULT_CONNECTOR_STYLE, connectorProps, connectorStyle, isFree, portWidths, type End } from "../../core/connectors/connectors.ts";
import { HEAD_LABELS, STROKE_WIDTHS } from "../../core/shapes/shapes.ts";
import { joinTransition, splitTransition } from "../../core/fsm/fsm.ts";

/**
 * Section « Connexion » du panneau Propriétés : tracé, pointes, étiquette, couleur, épaisseur, type de trait,
 * extrémités reliées et contrôle des largeurs de bus. Chaque saisie forme une étape d'annulation.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const HEADS: [string, string][] = HEAD_LABELS;
const HEAD_SIZES: [string, string][] = [["0.75", "Petites"], ["1", "Normales"], ["1.5", "Grandes"], ["2", "Très grandes"]];
const ROUTES: [string, string, string][] = [["orthogonal", "Orthogonal", "Segments horizontaux et verticaux (fils de schéma)"], ["straight", "Droit", "Ligne droite (ou brisée par des coudes)"], ["curved", "Courbe", "Courbe tangente aux bords"]];
const COLORS = ["#1F2937", "#64748B", "#B91C1C", "#E8590C", "#D97706", "#15803D", "#0891B2", "#1D4ED8", "#7C3AED", "#DB2777"];

/** Description d'une extrémité : « r1.q », « bord droit de Rectangle », « point libre ». */
function endText(doc: SpecDocument, e: End): string {
  if (isFree(e)) return "point libre";
  const o = doc.objects[e.obj];
  if (!o) return "objet absent";
  if ("port" in e) {
    const p = o.type === "block" ? blockProps(o) : null;
    return `${p?.title || "bloc"}.${p?.ports.find(x => x.id === e.port)?.name ?? "?"}`;
  }
  if ("angle" in e) return String(o.props.name ?? "état");
  const side = { left: "gauche", right: "droit", top: "haut", bottom: "bas" }[e.anchor.side];
  const name = o.type === "block" ? blockProps(o).title : o.type === "text" ? "texte" : String(o.props.shape ?? o.type);
  return `bord ${side} de ${name}`;
}

export function connectorSections(doc: SpecDocument | null, objs: SpecObject[], dis: string, swatches: (key: string, colors: string[], cur: string | null, none: boolean, dis: string) => string): string {
  const wires = objs.length && objs.every(o => o.type === "connector") ? objs : [];
  if (!wires.length || !doc) return "";
  const o = wires[0]!, c = connectorProps(o), st = connectorStyle(o), single = wires.length === 1;
  const sel = (attr: string, opts: [string, string][], cur: string) =>
    `<select ${attr}${dis}>${opts.map(([v, l]) => `<option value="${v}"${v === cur ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  const widths = single ? portWidths(doc, o) : null;
  let s = `<section><h5>Connexion</h5>`;
  if (single) {
    s += `<div class="pp-ends"><span>${esc(endText(doc, c.from))}</span><i>→</i><span>${esc(endText(doc, c.to))}</span></div>`;
    if (widths && widths[0] !== widths[1]) s += `<div class="pp-warn">⚠ Largeurs différentes : ${widths[0]} bits → ${widths[1]} bits</div>`
      + `<div class="pp-row"><button data-fixw="to"${dis}>Arrivée à ${widths[0]} bits</button><button data-fixw="from"${dis}>Départ à ${widths[1]} bits</button></div>`;
  }
  const arc = c.route === "arc";
  const loop = arc && "obj" in c.from && "obj" in c.to && c.from.obj === c.to.obj;
  if (arc && single) {
    // Transition de machine à états : condition / action (étiquette), courbure ou angle de la boucle.
    const t = splitTransition(c.label);
    s += `<label class="pp-text"><span>Condition</span><input data-tc value="${esc(t.cond)}" placeholder="ex. start &amp;&amp; ready"${dis}></label>
      <label class="pp-text"><span>Action</span><input data-ta value="${esc(t.action)}" placeholder="ex. busy <= 1"${dis}></label>
      <label class="pp-line"><span>${loop ? "Angle de la boucle" : "Courbure"}</span><input data-tb type="number" step="${loop ? 15 : 1}" value="${c.bend ?? (loop ? -90 : 0)}"${dis}><i>${loop ? "°" : "mm"}</i></label>
      ${c.label ? `<label class="pp-line"><span>Position de l'étiquette</span><input data-ct type="range" min="0" max="100" step="5" value="${Math.round((c.labelT ?? 0.5) * 100)}"${dis}></label>` : ""}`;
  }
  if (!arc) s += `<div class="pp-seg" role="group" aria-label="Tracé">${ROUTES.map(([v, l, t]) => `<button data-cr="${v}" class="${c.route === v ? "on" : ""}" title="${t}"${dis}>${l}</button>`).join("")}</div>`;
  s += `<div class="pp-grid2"><label><span>Début</span>${sel('data-ch="start"', HEADS, c.heads?.start ?? "none")}</label><label><span>Fin</span>${sel('data-ch="end"', HEADS, c.heads?.end ?? "none")}</label></div>
    <div class="pp-grid2"><label><span>Pointes</span>${sel('data-s="headScale"', HEAD_SIZES, String(st.headScale ?? 1))}</label>
    ${single ? `<button data-cx="reverse" class="pp-add" title="Échanger le départ et l'arrivée (pointes comprises)"${dis}>⇄ Inverser</button>` : ""}</div>`;
  if (single && !arc) {
    s += `<label class="pp-text"><span>Étiquette</span><input data-cl value="${esc(c.label ?? "")}" placeholder="ex. tx_data[7:0]"${dis}></label>
      ${c.label ? `<label class="pp-line"><span>Position</span><input data-ct type="range" min="0" max="100" step="5" value="${Math.round((c.labelT ?? 0.5) * 100)}"${dis}></label>` : ""}`;
  }
  s += `<div class="pp-field"><span>Couleur</span>${swatches("stroke", COLORS, st.stroke ?? DEFAULT_CONNECTOR_STYLE.stroke, false, dis)}</div>
    <div class="pp-grid2">
      <label><span>Épaisseur</span>${sel('data-s="strokeWidth"', STROKE_WIDTHS.map(w => [String(w), `${String(w).replace(".", ",")} mm`]), String(st.strokeWidth))}</label>
      <label><span>Trait</span>${sel('data-s="dash"', [["solid", "Continu"], ["dashed", "Tirets"], ["dotted", "Pointillés"]], st.dash)}</label>
    </div>`;
  if (c.route === "orthogonal" || c.route === "straight") s += `<div class="pp-field"><span>Angles</span><div class="pp-seg" role="group" aria-label="Angles">${([["", "Vifs"], ["round", "Arrondis"], ["smooth", "Lissés"]] as const).map(([v, l]) => `<button data-ccor="${v}" class="${(c.corners ?? "") === v ? "on" : ""}"${dis}>${l}</button>`).join("")}</div></div>`;
  if (c.route === "orthogonal" || c.route === "straight") s += `<label class="pp-chk2" title="Petit pont là où ce fil croise un fil placé dessous"><input type="checkbox" data-cj${c.noJumps ? "" : " checked"}${dis}> Sauts aux croisements</label>`;
  if (single && (c.waypoints?.length || c.ctrl || (c.route === "orthogonal" && c.points.length > 3))) s += `<button data-cx="straighten" class="pp-add"${dis} title="Oublier le tracé actuel et les coudes déplacés à la main : routage automatique">⇉ Redresser (tracé automatique)</button>`;
  return s + `</section>`;
}

/** Saisie dans un champ de la connexion. */
export function connectorChange(t: HTMLInputElement | HTMLSelectElement): Record<string, unknown> | null {
  if (t.dataset.ch) return { __heads: [t.dataset.ch, t.value] };
  if (t.hasAttribute("data-cl")) return { label: t.value.trim() ? t.value : undefined };
  if (t.hasAttribute("data-ct")) return { labelT: Number(t.value) / 100 };
  if (t.hasAttribute("data-cj")) return { noJumps: (t as HTMLInputElement).checked ? undefined : true };
  if (t.hasAttribute("data-tb")) return Number.isFinite(Number(t.value)) && t.value !== "" ? { bend: Number(t.value) } : null;
  if (t.hasAttribute("data-tc") || t.hasAttribute("data-ta")) {
    const sec = t.closest("section")!;
    const cond = sec.querySelector<HTMLInputElement>("[data-tc]")!.value, action = sec.querySelector<HTMLInputElement>("[data-ta]")!.value;
    const label = joinTransition(cond, action);
    return { label: label || undefined };
  }
  return null;
}

/** Boutons de la connexion. */
/** Connexion inversée : départ ↔ arrivée, pointes, coudes et position de l'étiquette. */
export function reversedConnector(o: SpecObject): Record<string, unknown> {
  const c = connectorProps(o);
  return {
    from: c.to, to: c.from, heads: { start: c.heads?.end ?? "none", end: c.heads?.start ?? "none" },
    waypoints: c.waypoints ? [...c.waypoints].reverse() : undefined,
    ...(c.labelT !== undefined ? { labelT: 1 - c.labelT } : {}),
    ...(c.bend !== undefined && c.route === "arc" ? { bend: -c.bend } : {})
  };
}

export function connectorAction(b: HTMLButtonElement): Record<string, unknown> | null {
  if (b.dataset.ccor !== undefined) return { corners: b.dataset.ccor || undefined };
  if (b.dataset.cr) return { route: b.dataset.cr, waypoints: undefined, ctrl: undefined, points: [] };
  if (b.dataset.cx === "straighten") return { waypoints: undefined, ctrl: undefined, points: [] };
  return null;
}
