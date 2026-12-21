import { flipAnalog, setSymbol, symbolVariants, type AnalogKind } from "../../core/blocks/analog.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { CATEGORIES, CATEGORY_KEYS, GATES, blockProps, hasVariant, type Port, type Side } from "../../core/blocks/blocks.ts";
import { joinFormula, splitFormula } from "../../core/blocks/formula.ts";
import { newPort } from "../../core/blocks/catalog.ts";
import { isSlice } from "../../core/blocks/slice.ts";
import { portSection } from "./portList.ts";
import { sliceAction, sliceChange, sliceSection } from "./slicePanel.ts";

/**
 * Sections « Bloc » et « Ports » du panneau Propriétés. Le HTML est produit ici, les saisies sont traduites en un
 * correctif des propriétés du bloc (`setBlock`) : une étape d'annulation par saisie validée.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Plein / Document ; aucun des deux n'est enfoncé si les blocs diffèrent. */
function variantButtons(blocks: SpecObject[], dis: string): string {
  const docs = blocks.filter(o => blockProps(o).variant === "document").length;
  return `<div class="pp-seg" role="group" aria-label="Variante">
      <button data-bv="solid" class="${docs === 0 ? "on" : ""}"${dis} title="Aplat de la couleur (identité Venturi)">Plein</button>
      <button data-bv="document" class="${docs === blocks.length ? "on" : ""}"${dis} title="Noir et blanc, coins vifs : économie d'encre">Document</button>
    </div>`;
}

/** Sélection multiple, même mêlée de fils ou de textes : la variante de tous ses blocs, en tête du panneau. */
export function variantSection(objs: SpecObject[], dis: string): string {
  const blocks = objs.length > 1 ? objs.filter(hasVariant) : [];
  return blocks.length ? `<section><h5>Aspect des blocs <span>${blocks.length}</span></h5>${variantButtons(blocks, dis)}</section>` : "";
}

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
    ${single ? `<div class="pp-row"><button data-pa="flip"${dis}>${isAmp ? "Inverser − et +" : "Inverser les bornes"}</button></div>` : ""}
    <p class="pp-desc"><kbd>R</kbd> : tourner · <kbd>X</kbd> : inverser.</p>
    <div class="pp-field"><span>Couleur <button class="pp-auto${color ? "" : " on"}" data-s="color" data-v=""${dis}>Noir</button></span>
      ${swatches("color", CATEGORY_KEYS.map(k => CATEGORIES[k].color), color ?? null, false, dis)}</div>
  </section>`;
  const s = `<section><h5>Bloc</h5>
    ${single && p.preset === "tf" ? transferFields(p.title, dis) : single ? `<label class="pp-text"><span>${p.form === "const" ? "Valeur" : "Nom"}</span><textarea data-b="title" rows="${Math.max(1, p.title.split("\n").length)}" title="Entrée : nouvelle ligne"${dis}>${esc(p.title)}</textarea></label>` : ""}
    ${blocks.every(o => blockProps(o).variant === "document") ? "" : `<div class="pp-field"><span>Couleur <button class="pp-auto${color ? "" : " on"}" data-s="color" data-v=""${dis}>Catégorie</button></span>
      ${swatches("color", CATEGORY_KEYS.map(k => CATEGORIES[k].color), color ?? null, false, dis)}</div>`}
  </section>`;
  // Réglages d'une fois : après les ports, qu'on retouche bien plus souvent.
  const look = `<section><h5>Forme</h5>
    <div class="pp-grid2">
      <label><span>Catégorie</span>${sel("category", CATEGORY_KEYS.map(k => [k, CATEGORIES[k].label]), p.category)}</label>
      <label><span>Forme</span>${sel("form", [["rect", "Rectangle"], ["reg", "Registre"], ["mux", "Multiplexeur"], ["input", "Entrée"], ["output", "Sortie"], ["const", "Constante"], ["sum", "Additionneur (rond)"], ["mixer", "Mélangeur (croix)"]], p.form)}</label>
    </div>
    ${["input", "output", "const"].includes(p.form) ? "" : `<div class="pp-grid2">
      ${!p.gate ? `<label><span>Symbole</span><input data-b="glyph" value="${esc(p.glyph ?? "")}" placeholder="+ × & …"${dis}></label>` : ""}
      <label class="pp-chk2"><input type="checkbox" data-b="portNames"${p.hidePortNames ? "" : " checked"}${dis}> Noms des ports</label>
    </div>
    <label class="pp-text" title="Option : dessine le bloc avec le symbole normalisé de la porte (bulle d'inversion pour NON-ET, NON-OU…)"><span>Porte logique</span>${sel("gate", [["", "(aucune : bloc)"], ...GATES], p.gate ?? "")}</label>`}
    ${single ? variantButtons(blocks, dis) : ""}
  </section>`;
  if (!single) return s + look;
  // Extraction de bits : ses sorties se règlent par plages (la liste générique des ports reste repliée).
  if (isSlice(p)) return s + sliceSection(blocks[0]!, dis) + look;
  return s + portSection(p.ports, dis) + look;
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

/** Boutons de la section Ports. */
export function blockAction(b: HTMLButtonElement, o: SpecObject): Record<string, unknown> | null {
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
  return { ports };
}
