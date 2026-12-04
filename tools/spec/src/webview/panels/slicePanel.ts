import type { SpecObject } from "../../core/model/types.ts";
import { blockProps } from "../../core/blocks/blocks.ts";
import { addOutput, bitByBit, bytes, equalParts, fillRest, overlaps, rangeOf, setInputWidth, setOutRange, sliceColor, sliceParts, unusedRuns } from "../../core/blocks/slice.ts";

/**
 * Section « Extraction de bits » du panneau (bloc [:], comme dans Venturi) : largeur de l'entrée, sorties (nom, haut,
 * bas), découpages tout faits, barre des bits colorée par sortie, bits inutilisés.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
/** Nombre de parts du bouton « Parts égales » (mémorisé le temps de la session). */
let parts = 4;

export function sliceSection(o: SpecObject, dis: string): string {
  const p = blockProps(o), { input, outs } = sliceParts(p), n = input?.width ?? 8;
  const owner = new Array<number>(n).fill(-1);
  outs.forEach((pt, i) => { const [h, l] = rangeOf(pt); for (let b = Math.max(0, l); b <= Math.min(n - 1, h); b++) if (owner[b] === -1) owner[b] = i; });
  // Barre des bits, poids fort à gauche : une case par bit, le nom de la sortie au milieu de sa plage.
  let bar = "";
  for (let b = n - 1; b >= 0;) {
    const i = owner[b]!;
    let lo = b;
    while (lo - 1 >= 0 && owner[lo - 1] === i) lo--;
    const name = i >= 0 ? outs[i]!.name : "";
    bar += `<span class="sl-run${i < 0 ? " free" : ""}" style="flex:${b - lo + 1};${i >= 0 ? `background:${sliceColor(i)}` : ""}" title="${i >= 0 ? `${esc(name)} [${b}:${lo}]` : `inutilisé [${b}:${lo}]`}">`
      + `${Array.from({ length: Math.min(b - lo, 63) }, () => "<i></i>").join("")}<b>${esc(name)}</b></span>`;
    b = lo - 1;
  }
  const free = unusedRuns(p).map(([h, l]) => (h === l ? `[${h}]` : `[${h}:${l}]`)).join(", ");
  const issues = overlaps(p);
  return `<section><h5>Extraction de bits <span>${outs.length} sortie${outs.length > 1 ? "s" : ""}</span></h5>
    <label class="pp-line"><span>Entrée ${esc(input?.name ?? "a")}</span><input data-sl="in" type="number" min="1" max="4096" step="1" value="${n}"${dis}><i>bits</i></label>
    <p class="pp-desc">Sorties : nom · haut : bas</p>
    <div class="sl-outs">${outs.map((pt, i) => {
      const [h, l] = rangeOf(pt);
      return `<div class="sl-out" data-sid="${pt.id}"><i style="background:${sliceColor(i)}"></i>
        <input data-so="name" value="${esc(pt.name)}" aria-label="Nom de la sortie" spellcheck="false"${dis}>
        <input data-so="hi" type="number" min="0" max="${n - 1}" value="${h}" aria-label="Bit haut"${dis}><span>:</span>
        <input data-so="lo" type="number" min="0" max="${n - 1}" value="${l}" aria-label="Bit bas"${dis}>
        <em>${h - l + 1}b</em><button data-sla="del" class="danger" title="Supprimer la sortie"${dis}>✕</button></div>`;
    }).join("")}</div>
    <div class="pp-row"><button data-sla="add"${dis}>+ sortie</button><button data-sla="eq"${dis}>Parts égales</button><input data-sl="k" type="number" min="1" max="64" value="${parts}" class="sl-k" aria-label="Nombre de parts"${dis}></div>
    <div class="pp-row"><button data-sla="bytes"${dis}>Octets</button><button data-sla="bits"${dis}>Bit par bit</button></div>
    <div class="pp-row"><button data-sla="fill"${dis}${free ? "" : " disabled"}>Compléter le reste</button></div>
    <div class="sl-bar">${bar}</div><div class="sl-ends"><span>${n - 1}</span><span>0</span></div>
    ${free ? `<p class="pp-desc">Bits inutilisés : ${free}</p>` : ""}
    ${issues.length ? `<ul class="pp-issues">${issues.map(m => `<li class="warn">${esc(m)}</li>`).join("")}</ul>` : ""}
  </section>`;
}

/** Saisie dans la section → correctif du bloc (ou null). */
export function sliceChange(t: HTMLInputElement, o: SpecObject): Record<string, unknown> | null {
  const p = blockProps(o);
  if (t.dataset.sl === "k") { parts = Math.max(1, Math.min(64, Math.round(t.valueAsNumber) || 4)); return null; }
  if (t.dataset.sl === "in") return Number.isFinite(t.valueAsNumber) ? { ports: setInputWidth(p, t.valueAsNumber).ports } : null;
  const id = t.closest<HTMLElement>("[data-sid]")?.dataset.sid, pt = p.ports.find(x => x.id === id);
  if (!t.dataset.so || !pt) return null;
  if (t.dataset.so === "name") return { ports: p.ports.map(x => (x.id === id ? { ...x, name: t.value.trim() || x.name } : x)) };
  if (!Number.isFinite(t.valueAsNumber)) return null;
  const [h, l] = rangeOf(pt);
  return { ports: (t.dataset.so === "hi" ? setOutRange(p, pt.id, t.valueAsNumber, l) : setOutRange(p, pt.id, h, t.valueAsNumber)).ports };
}

/** Boutons de la section → correctif du bloc (ou null). */
export function sliceAction(b: HTMLButtonElement, o: SpecObject): Record<string, unknown> | null {
  const p = blockProps(o), a = b.dataset.sla;
  if (a === "del") { const id = b.closest<HTMLElement>("[data-sid]")?.dataset.sid; return { ports: p.ports.filter(x => x.id !== id) }; }
  const q = a === "add" ? addOutput(p) : a === "eq" ? equalParts(p, parts) : a === "bytes" ? bytes(p) : a === "bits" ? bitByBit(p) : a === "fill" ? fillRest(p) : null;
  return q ? { ports: q.ports } : null;
}
