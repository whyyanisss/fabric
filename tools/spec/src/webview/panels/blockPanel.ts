import { flipAnalog, setSymbol, symbolVariants, type AnalogKind } from "../../core/blocks/analog.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { CATEGORIES, CATEGORY_KEYS, GATES, blockProps, type Port, type Side } from "../../core/blocks/blocks.ts";
import { joinFormula, splitFormula } from "../../core/blocks/formula.ts";
import { newPort } from "../../core/blocks/catalog.ts";
import { isSlice } from "../../core/blocks/slice.ts";
import { sliceAction, sliceChange, sliceSection } from "./slicePanel.ts";

/**
 * Sections « Bloc » et « Ports » du panneau Propriétés. Le HTML est produit ici, les saisies sont traduites en un
 * correctif des propriétés du bloc (`setBlock`) : une étape d'annulation par saisie validée.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const SIDE_LABEL: [Side, string, string][] = [["left", "G", "Gauche"], ["right", "D", "Droite"], ["top", "H", "Haut"], ["bottom", "B", "Bas"]];
const DIR_LABEL: [string, string][] = [["in", "in"], ["out", "out"], ["inout", "inout"]];

export function blockSections(objs: SpecObject[], dis: string, swatches: (key: string, colors: string[], cur: string | null, none: boolean, dis: string) => string): string {
  const blocks = objs.length && objs.every(o => o.type === "block") ? objs : [];
  if (!blocks.length) return "";
  const p = blockProps(blocks[0]!), single = blocks.length === 1;
  const sel = (key: string, opts: [string, string][], cur: string) =>
    `<select data-b="${key}"${dis}>${opts.map(([v, l]) => `<option value="${v}"${v === cur ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  const color = blocks[0]!.style.color as string | undefined;
  // Composant analogique : nom, valeur et couleur suffisent (le symbole fixe la forme et les bornes).
  const isAmp = p.symbol === "opamp" || p.symbol === "comparator";
  if (blocks.every(o => blockProps(o).symbol)) return `<section><h5>Composant</h5>
    ${single ? `<label class="pp-text"><span>Nom</span><input data-b="title" value="${esc(p.title)}"${dis}></label>
    <label class="pp-text"><span>Valeur</span><input data-b="subtitle" value="${esc(p.subtitle ?? "")}" placeholder="(aucune)"${dis}></label>` : ""}
    ${single && symbolVariants(p.symbol) ? `<label><span>Symbole</span>${sel("symbol", symbolVariants(p.symbol)!.map(v => [v.id, v.label] as [string, string]), p.symbol!)}</label>` : ""}
    ${single && isAmp ? `<label class="pp-chk2"><input type="checkbox" data-b="supply"${p.hideSupply ? "" : " checked"}${dis}> Alimentations VCC / VSS</label>` : ""}
    ${single ? `<label class="pp-chk2"><input type="checkbox" data-b="auto"${p.pinned ? "" : " checked"}${dis}> Redressement automatique</label>` : ""}
    ${single ? `<div class="pp-row"><button data-pa="flip"${dis}>${isAmp ? "Inverser − et +" : "Inverser les bornes"}</button></div>` : ""}
    <p class="pp-desc"><kbd>R</kbd> : tourner · <kbd>X</kbd> : inverser.</p>
    <div class="pp-field"><span>Couleur <button class="pp-auto${color ? "" : " on"}" data-s="color" data-v=""${dis}>Noir</button></span>
      ${swatches("color", CATEGORY_KEYS.map(k => CATEGORIES[k].color), color ?? null, false, dis)}</div>
  </section>`;
  let s = `<section><h5>Bloc</h5>
    ${single && p.preset === "tf" ? transferFields(p.title, dis) : single ? `<label class="pp-text"><span>${p.form === "const" ? "Valeur" : "Nom"}</span><textarea data-b="title" rows="${Math.max(1, p.title.split("\n").length)}" title="Entrée : nouvelle ligne"${dis}>${esc(p.title)}</textarea></label>` : ""}
    <div class="pp-grid2">
      <label><span>Catégorie</span>${sel("category", CATEGORY_KEYS.map(k => [k, CATEGORIES[k].label]), p.category)}</label>
      <label><span>Forme</span>${sel("form", [["rect", "Rectangle"], ["reg", "Registre"], ["mux", "Multiplexeur"], ["input", "Entrée"], ["output", "Sortie"], ["const", "Constante"], ["sum", "Additionneur (rond)"], ["mixer", "Mélangeur (croix)"]], p.form)}</label>
    </div>
    ${["input", "output", "const"].includes(p.form) ? "" : `<div class="pp-grid2">
      ${!p.gate ? `<label class="pp-line"><span>Symbole</span><input data-b="glyph" value="${esc(p.glyph ?? "")}" placeholder="+ × & …"${dis}></label>` : ""}
      <label class="pp-chk2"><input type="checkbox" data-b="portNames"${p.hidePortNames ? "" : " checked"}${dis}> Noms des ports</label>
    </div>
    <label class="pp-text" title="Option : dessine le bloc avec le symbole normalisé de la porte (bulle d'inversion pour NON-ET, NON-OU…)"><span>Porte logique</span>${sel("gate", [["", "(aucune : bloc)"], ...GATES], p.gate ?? "")}</label>`}
    <div class="pp-seg" role="group" aria-label="Variante">
      <button data-bv="solid" class="${p.variant !== "document" ? "on" : ""}"${dis} title="Aplat de la couleur (identité Venturi)">Plein</button>
      <button data-bv="document" class="${p.variant === "document" ? "on" : ""}"${dis} title="Bandeau plein, corps teinté : économie d'encre">Document</button>
    </div>
    <div class="pp-field"><span>Couleur <button class="pp-auto${color ? "" : " on"}" data-s="color" data-v=""${dis}>Catégorie</button></span>
      ${swatches("color", CATEGORY_KEYS.map(k => CATEGORIES[k].color), color ?? null, false, dis)}</div>
  </section>`;
  if (!single) return s;
  // Extraction de bits : ses sorties se règlent par plages (la liste générique des ports reste repliée).
  if (isSlice(p)) return s + sliceSection(blocks[0]!, dis);
  s += `<section><h5>Ports <span>${p.ports.length}</span></h5><div class="pp-ports">
    <div class="pp-port head"><span>Nom</span><span title="Côté">Côté</span><span>Sens</span><span title="Largeur du bus (bits)">Bits</span><span></span></div>`;
  p.ports.forEach((pt, i) => {
    s += `<div class="pp-port" data-i="${i}">
      <input data-pf="name" value="${esc(pt.name)}" aria-label="Nom du port"${dis}>
      <select data-pf="side" aria-label="Côté"${dis}>${SIDE_LABEL.map(([v, l, t]) => `<option value="${v}" title="${t}"${v === pt.side ? " selected" : ""}>${l}</option>`).join("")}</select>
      <select data-pf="dir" aria-label="Sens"${dis}>${DIR_LABEL.map(([v, l]) => `<option value="${v}"${v === pt.dir ? " selected" : ""}>${l}</option>`).join("")}</select>
      <input data-pf="width" type="number" min="1" max="4096" step="1" value="${pt.width}" aria-label="Largeur en bits"${dis}>
      <span class="pp-pa">
        <button data-pa="clock" class="tg${pt.clock ? " on" : ""}" title="Entrée d'horloge (triangle)"${dis}>▷</button>
        <button data-pa="up" title="Monter sur son côté"${dis}>↑</button>
        <button data-pa="down" title="Descendre sur son côté"${dis}>↓</button>
        <button data-pa="del" class="danger" title="Supprimer le port"${dis}>✕</button>
      </span>
    </div>`;
  });
  return s + `</div><div class="pp-row"><button data-pa="add"${dis}>+ Ajouter un port</button>`
    + `<button data-p="fitblock"${dis} title="Taille confortable : place des ports, de leurs noms et du titre. À la souris, le bloc peut être réduit jusqu'à la place de ses seuls ports.">Ajuster au contenu</button></div></section>`;
}

/** Fonction de transfert : numérateur et dénominateur dans deux cases. */
function transferFields(title: string, dis: string): string {
  const f = splitFormula(title);
  const field = (k: string, label: string, value: string, hint: string) =>
    `<label class="pp-text"><span>${label}</span><input data-b="${k}" value="${esc(value)}" placeholder="${hint}" spellcheck="false"${dis}></label>`;
  return field("num", "Numérateur", f.num, "K (1 + tau_1 p)") + field("den", "Dénominateur", f.den ?? "", "1 + 2 zeta p/omega_0 + p^2/omega_0^2")
    + field("lhs", "Devant la fraction", f.lhs, "H(p)  (facultatif)");
}

/** Saisie dans un champ du bloc : correctif à appliquer, ou null si le champ n'est pas du bloc. */
export function blockChange(t: HTMLInputElement | HTMLSelectElement, o: SpecObject): Record<string, unknown> | null {
  if (t.dataset.sl || t.dataset.so) return sliceChange(t as HTMLInputElement, o);
  const p = blockProps(o);
  if (t.dataset.b) {
    const k = t.dataset.b, v = t.value;
    // Sous-titre vidé : clé supprimée (undefined), pas de chaîne vide dans le fichier.
    if (k === "subtitle") return { subtitle: v.trim() ? v : undefined };
    if (k === "title") return { title: v };
    if (k === "lhs" || k === "num" || k === "den") {
      const f = splitFormula(p.title), next = { lhs: f.lhs, num: f.num, den: f.den ?? "", [k]: v };
      return { title: joinFormula(next.lhs, next.num, next.den) };
    }
    if (k === "symbol") { const next = { ...o, props: { ...o.props } }; setSymbol(next, v as AnalogKind); return { ...next.props }; }
    if (k === "auto") return { pinned: (t as HTMLInputElement).checked ? undefined : true };
    if (k === "supply") return { hideSupply: (t as HTMLInputElement).checked ? undefined : true };
    if (k === "portNames") return { hidePortNames: (t as HTMLInputElement).checked ? undefined : true };
    if (k === "glyph") return { glyph: v.trim() ? v.trim() : undefined };
    // Porte : forme rectangle (la porte remplace le corps) ; sans porte, le bloc redevient tel qu'avant.
    if (k === "gate") return v ? { gate: v, form: "rect" } : { gate: undefined };
    // Additionneur ⇄ mélangeur : les noms de ports par défaut suivent (+ − y ⇄ RF LO IF) ; des noms retouchés restent.
    if (k === "form" && (v === "sum" || v === "mixer")) {
      const from = v === "mixer" ? ["+", "−", "y"] : ["RF", "LO", "IF"], to = v === "mixer" ? ["RF", "LO", "IF"] : ["+", "−", "y"];
      return { form: v, ports: p.ports.map(pt => ({ ...pt, name: from.includes(pt.name) ? to[from.indexOf(pt.name)]! : pt.name })) };
    }
    return { [k]: v };
  }
  const row = t.closest<HTMLElement>("[data-i]");
  if (!t.dataset.pf || !row) return null;
  const i = Number(row.dataset.i), ports = p.ports.map(x => ({ ...x }));
  const pt = ports[i];
  if (!pt) return null;
  const f = t.dataset.pf;
  if (f === "name") pt.name = t.value.trim() || pt.name;
  else if (f === "width") pt.width = Math.max(1, Math.min(4096, Math.round(Number(t.value)) || 1));
  else if (f === "side") pt.side = t.value as Side;
  else if (f === "dir") pt.dir = t.value as Port["dir"];
  return { ports };
}

/** Boutons de la section Ports et de la variante. */
export function blockAction(b: HTMLButtonElement, o: SpecObject): Record<string, unknown> | null {
  if (b.dataset.bv) return { variant: b.dataset.bv };
  if (b.dataset.sla) return sliceAction(b, o);
  const a = b.dataset.pa;
  if (!a) return null;
  if (a === "flip") {
    const next = { ...o };
    flipAnalog(next);
    return { flip: undefined, ...next.props };
  }
  const ports = blockProps(o).ports.map(x => ({ ...x }));
  if (a === "add") {
    const names = new Set(ports.map(x => x.name));
    let n = ports.length + 1;
    while (names.has(`p${n}`)) n++;
    return { ports: [...ports, newPort({ name: `p${n}`, dir: "in", width: 1, side: "left" })] };
  }
  const i = Number(b.closest<HTMLElement>("[data-i]")?.dataset.i);
  const pt = ports[i];
  if (!pt) return null;
  if (a === "del") ports.splice(i, 1);
  else if (a === "clock") { if (pt.clock) delete pt.clock; else pt.clock = true; }
  else {
    // Monter / descendre parmi les ports du MÊME côté : c'est leur rang qui fixe leur place.
    const same = ports.map((x, j) => (x.side === pt.side ? j : -1)).filter(j => j >= 0);
    const k = same.indexOf(i), j = same[a === "up" ? k - 1 : k + 1];
    if (j === undefined) return null;
    [ports[i], ports[j]] = [ports[j]!, ports[i]!];
  }
  return { ports };
}
