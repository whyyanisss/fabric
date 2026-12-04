import type { SpecObject } from "../../core/model/types.ts";
import { BITFIELD_PRESETS, FIELD_FILL, bitWidth, bitfieldIssues, bitfieldProps, busRange, fieldsToText, textToFields } from "../../core/bitfield/bitfield.ts";

/**
 * Section « Champs de bits » du panneau. Bits choisis à la souris : nom, valeur, couleur, réserver. Toujours : nom et
 * largeur du bus, mise en page, modèles ; le texte des champs reste disponible, replié.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const COLORS: [string, string][] = [["", "Blanc"], ["3", "Jaune"], ["4", "Orange"], ["5", "Bleu"], ["6", "Vert"], ["7", "Violet"], ["8", "Rose"], ["9", "Ciel"]];

export function bitfieldSection(o: SpecObject, bsel: { a: number; b: number } | null, dis: string): string {
  const p = bitfieldProps(o), { hi, lo } = busRange(p), issues = bitfieldIssues(p);
  const opt = (v: string, l: string, cur: string) => `<option value="${v}"${v === cur ? " selected" : ""}>${l}</option>`;
  let pick = "";
  if (bsel) {
    const a = Math.max(bsel.a, bsel.b), b = Math.min(bsel.a, bsel.b);
    const exact = p.fields.find(x => x.msb === a && x.lsb === b);
    pick = `<div class="tm-edit">
      <p class="pp-desc"><b>Bits [${a === b ? a : `${a}:${b}`}]</b>, ${a - b + 1} bit${a > b ? "s" : ""}${exact ? "" : exact === undefined && p.fields.some(x => x.lsb <= a && x.msb >= b) ? " (dans un champ : le nommer le découpe)" : ""}</p>
      <label class="pp-text"><span>Nom</span><input data-bfr="name" value="${esc(exact?.name ?? "")}" placeholder="nom du champ, puis Entrée" spellcheck="false"${dis}></label>
      <label class="pp-text"><span>Valeur</span><input data-bfr="value" value="${esc(exact?.value ?? "")}" placeholder="facultative (0x1F, 01…)" spellcheck="false"${dis}></label>
      <div class="pp-row bf-colors">${COLORS.map(([v, l]) => `<button data-p="bf:c${v}" title="${l}" class="bf-sw${(exact?.color ?? "") === v ? " on" : ""}" style="background:${FIELD_FILL[v] ?? "#FFFFFF"}"${dis}></button>`).join("")}</div>
      <p class="pp-desc">Couper : Alt+clic ou ✂ dans la barre au-dessus · fusionner : double-clic sur une frontière · réserver : Suppr.</p>
    </div>`;
  }
  return `<section><h5>Champs de bits <span>[${hi}:${lo}]</span></h5>
    ${pick || `<p class="pp-desc">Clic : choisir une case (glisser : déplacer). Double-clic : renommer, Tab : case suivante. Alt+clic : couper. Double-clic sur une frontière : fusionner ; la glisser : la déplacer.</p>`}
    ${issues.length ? `<ul class="pp-issues">${issues.map(i => `<li class="error">${esc(i)}</li>`).join("")}</ul>` : ""}
    <label class="pp-line"><span>Style</span><select data-bf="look"${dis}>${opt("bar", "Barre (cases pleines)", p.look ?? "")}${opt("", "Registre (indices au-dessus)", p.look ?? "")}</select></label>
    <div class="pp-grid2">
      <label class="pp-line"><span>Bus</span><input data-bf="bus" value="${esc(p.bus ?? "")}" placeholder="nom" spellcheck="false"${dis}></label>
      <label class="pp-line"><span>Bits</span><input data-bf="size" type="number" min="1" max="1024" step="1" value="${hi - lo + 1}"${dis}></label>
    </div>
    <div class="pp-grid2">
      <label class="pp-line"><span>Bit</span><input data-bf="bitW" type="number" min="0.3" max="20" step="0.1" value="${bitWidth(p)}"${dis}><i>mm</i></label>
      <label class="pp-line"><span>Rangée</span><select data-bf="lane"${dis}>${opt("", "tout", String(p.lane ?? ""))}${[8, 16, 32, 64].map(n => opt(String(n), `${n}`, String(p.lane ?? ""))).join("")}</select></label>
    </div>
    <div class="pp-grid2">
      <label class="pp-line"><span>Indices</span><select data-bf="indices"${dis}>${opt("edges", "bords", p.indices ?? "edges")}${opt("all", "tous", p.indices ?? "edges")}</select></label>
      <label class="pp-chk2"><input type="checkbox" data-bf="widths"${p.widths ? " checked" : ""}${dis}> Largeurs</label>
    </div>
    <label class="pp-line" title="Hauteur et textes ; les poignées de l'objet la règlent aussi"><span>Échelle</span><input data-bf="zoom" type="number" min="20" max="500" step="10" value="${Math.round((p.zoom ?? 1) * 100)}"${dis}><i>%</i></label>
    <label class="pp-line"><span>Modèle</span><select data-bf="preset"${dis}><option value="">Remplacer par…</option>${BITFIELD_PRESETS.map(x => `<option value="${x.id}">${esc(x.label)}</option>`).join("")}</select></label>
    <details class="tm-text"><summary>Texte des champs</summary>
      <textarea data-bf="fields" rows="${Math.min(14, p.fields.length + 2)}" spellcheck="false" class="tm-src" title="Un champ par ligne : nom [msb:lsb], nom [b] ou nom largeur ; puis = valeur et #3…#9 (couleur). Nom « - » : réservé."${dis}>${esc(fieldsToText(p.fields))}</textarea>
    </details>
  </section>`;
}

/** Changement d'un champ de la section → patch des propriétés (ou message d'erreur). */
export function bitfieldChange(t: HTMLInputElement): { patch?: Record<string, unknown>; error?: string } {
  const k = t.dataset.bf!;
  if (k === "fields") {
    const r = textToFields(t.value);
    if (!r.fields.length) return { error: r.errors[0] ?? "Au moins un champ attendu" };
    return { patch: { fields: r.fields, size: undefined, base: undefined }, ...(r.errors.length ? { error: r.errors.join(" ; ") } : {}) };
  }
  if (k === "preset") {
    const x = BITFIELD_PRESETS.find(y => y.id === t.value);
    return x ? { patch: { fields: textToFields(x.text).fields, bus: x.bus, size: undefined, base: undefined } } : {};
  }
  if (k === "bus") return { patch: { bus: t.value.trim() || undefined } };
  if (k === "bitW") return { patch: { bitW: Number.isFinite(t.valueAsNumber) ? Math.max(0.3, Math.min(20, Math.round(t.valueAsNumber * 10) / 10)) : undefined } };
  if (k === "lane") return { patch: { lane: t.value ? Number(t.value) : undefined } };
  if (k === "indices") return { patch: { indices: t.value === "all" ? "all" : undefined } };
  if (k === "look") return { patch: { look: t.value === "bar" ? "bar" : undefined } };
  if (k === "zoom") { const z = Math.max(0.2, Math.min(5, (t.valueAsNumber || 100) / 100)); return { patch: { zoom: z === 1 ? undefined : z } }; }
  if (k === "widths") return { patch: { widths: t.checked || undefined } };
  return {};
}
