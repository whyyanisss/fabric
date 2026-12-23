import { DEFAULT_FAMILIES, type Family } from "../../core/text/fonts.ts";
import { closePopover, popover } from "./pageSetup.ts";

/**
 * Fenêtre « Polices du document » (J12) : famille du texte et famille du code, parmi Google Sans et IBM Plex Mono (embarquées) et les
 * polices de la machine ou du dossier `fonts/` du document. Le choix est enregistré dans le document (`meta.fonts`) :
 * il s'applique à l'écran, au PDF, au SVG et au PNG.
 */
export interface FontFamilyEntry { name: string; mono: boolean; faces: number }

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export function openFontDialog(anchor: HTMLElement, current: Record<Family, string>, list: FontFamilyEntry[] | null, own: { n: number; on: boolean }, submit: (f: { sans: string; mono: string; all: boolean }) => void): void {
  const el = popover(anchor, "fontdlg");
  const c = { ...current };
  let all = own.on; // textes qui ont leur propre police : la perdent-ils ?
  const opts = (k: Family) => {
    const all = list ?? [];
    // Code : polices à chasse fixe seulement, sans quoi les colonnes ne s'alignent plus.
    const usable = k === "mono" ? all.filter(f => f.mono) : all;
    return [DEFAULT_FAMILIES[k], ...usable.map(f => f.name).filter(n => n !== DEFAULT_FAMILIES[k])]
      .map(n => `<option value="${esc(n)}">${esc(n)}${n === DEFAULT_FAMILIES[k] ? " (embarquée)" : ""}</option>`).join("");
  };
  const row = (k: Family, label: string) => `<div class="cd-row fd-row"><span>${label}</span>
      <input data-f="${k}" list="fd-${k}" value="${esc(c[k])}" spellcheck="false" placeholder="${DEFAULT_FAMILIES[k]}">
      <datalist id="fd-${k}">${opts(k)}</datalist>
      <button data-reset="${k}" title="Revenir à ${DEFAULT_FAMILIES[k]}">↺</button></div>
      <div class="fd-prev fd-${k}" style="font-family:'${esc(c[k])}','SPEC ${k === "sans" ? "Sans" : "Mono"}'">${k === "sans" ? "Bascule D — horloge 50 MHz, état IDLE" : "always @(posedge clk) q <= d;"}</div>`;
  const draw = () => {
    el.innerHTML = `<h6>Polices du document</h6>
      <p class="cd-sub" title="Polices de la machine et du dossier fonts/ du document. Polices variables exclues. Absente ailleurs : la police embarquée la remplace.">${list ? `${list.length} familles disponibles` : "Recherche…"}</p>
      ${row("sans", "Texte")}${row("mono", "Code")}
      ${own.n ? `<label class="chk"><input type="checkbox" data-all${all ? " checked" : ""}> Aussi ${own.n > 1 ? `les ${own.n} textes qui ont leur propre police` : "le texte qui a sa propre police"}</label>` : ""}
      <div class="actions"><button data-go="cancel">Annuler</button><button class="p" data-go="ok">Appliquer</button></div>`;
  };
  draw();
  el.addEventListener("input", e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.all !== undefined) { all = t.checked; return; }
    if (!t.dataset.f) return;
    c[t.dataset.f as Family] = t.value;
    const prev = el.querySelector<HTMLElement>(`.fd-${t.dataset.f}`);
    if (prev) prev.style.fontFamily = `'${t.value.replace(/'/g, "")}','SPEC ${t.dataset.f === "sans" ? "Sans" : "Mono"}'`;
  });
  el.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.dataset.reset) { c[b.dataset.reset as Family] = DEFAULT_FAMILIES[b.dataset.reset as Family]; draw(); return; }
    if (b.dataset.go === "cancel") { closePopover(); return; }
    if (b.dataset.go === "ok") {
      // Nom saisi à la main : on reprend l'orthographe exacte de la liste si elle y est (casse comprise).
      const fix = (k: Family) => {
        const v = c[k].trim() || DEFAULT_FAMILIES[k];
        return (list ?? []).find(f => f.name.toLowerCase() === v.toLowerCase())?.name ?? (v.toLowerCase() === DEFAULT_FAMILIES[k].toLowerCase() ? DEFAULT_FAMILIES[k] : v);
      };
      closePopover();
      submit({ sans: fix("sans"), mono: fix("mono"), all });
    }
  });
}

