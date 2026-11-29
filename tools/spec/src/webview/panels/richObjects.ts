import type { SpecObject } from "../../core/model/types.ts";
import { DEFAULT_CODE_SIZE, LANGUAGES, codeProps } from "../../core/code/code.ts";
import { DEFAULT_MATH_SIZE, mathProps } from "../../core/math/math.ts";
import { PT_MM } from "../../core/text/styles.ts";

/**
 * Blocs de code et formules dans l'interface : surcouche d'édition du code (zone de texte à la place exacte du
 * bloc, même police et même taille), sections « Code » et « Formule » du panneau Propriétés.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/* ---------- Édition du code ---------- */

export interface CodeEditor { close(commit: boolean): void; contains(t: EventTarget | null): boolean }

/**
 * Zone de saisie posée sur le bloc de code : police à chasse fixe, même corps (au zoom près), Tab = 2 espaces,
 * Ctrl+Entrée ou Échap valident. La coloration reprend à la validation.
 */
export function openCodeEditor(host: HTMLElement, o: SpecObject, scale: number, done: (source: string | null) => void): CodeEditor {
  const p = codeProps(o), size = (p.size ?? DEFAULT_CODE_SIZE) * PT_MM * scale;
  const ta = document.createElement("textarea");
  ta.className = "code-edit";
  ta.spellcheck = false;
  ta.value = p.source;
  ta.style.cssText = `left:${o.x * scale}px;top:${o.y * scale}px;width:${o.w * scale}px;min-height:${o.h * scale}px;font-size:${size}px;line-height:${size * 1.45}px;padding:${2 * scale}px`;
  host.append(ta);
  const fit = () => { ta.style.height = "auto"; ta.style.height = `${Math.max(o.h * scale, ta.scrollHeight)}px`; };
  fit();
  let closed = false;
  const close = (commit: boolean) => {
    if (closed) return;
    closed = true;
    ta.remove();
    done(commit && ta.value !== p.source ? ta.value : null);
  };
  ta.addEventListener("input", fit);
  ta.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Tab") {
      e.preventDefault();
      const s = ta.selectionStart, end = ta.selectionEnd;
      ta.setRangeText("  ", s, end, "end");
      fit();
    } else if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); close(true); }
  });
  ta.addEventListener("blur", () => close(true));
  ta.focus();
  return { close, contains: t => t === ta };
}

/* ---------- Panneau ---------- */

export function codeSection(o: SpecObject | null, dis: string): string {
  if (!o || o.type !== "code") return "";
  const p = codeProps(o);
  return `<section><h5>Code</h5>
    <div class="pp-grid2">
      <label><span>Langage</span><select data-ck="language"${dis}>${LANGUAGES.map(([v, l]) => `<option value="${v}"${v === p.language ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="pp-line"><span>Corps</span><input data-ck="size" type="number" min="5" max="20" step="0.5" value="${p.size ?? DEFAULT_CODE_SIZE}"${dis}><i>pt</i></label>
    </div>
    <label class="pp-chk2"><input type="checkbox" data-ck="lineNumbers"${p.lineNumbers ? " checked" : ""}${dis}> Numéros de ligne</label>
    <button data-p="edit" class="pp-add" style="margin-top:8px"${dis}>Modifier le code <kbd>Entrée</kbd></button>
  </section>`;
}

export function mathSection(o: SpecObject | null, dis: string): string {
  if (!o || o.type !== "math") return "";
  const p = mathProps(o);
  return `<section><h5>Formule <span>TeX</span></h5>
    <label class="pp-text"><span>Source</span><textarea data-mk="tex" rows="3" spellcheck="false"${dis}>${esc(p.tex)}</textarea></label>
    ${p.error ? `<div class="pp-warn">⚠ ${esc(p.error)} — la formule précédente reste affichée.</div>` : ""}
    <div class="pp-grid2">
      <label class="pp-chk2"><input type="checkbox" data-mk="display"${p.display ? " checked" : ""}${dis}> Formule centrée</label>
      <label class="pp-line"><span>Corps</span><input data-mk="size" type="number" min="4" max="72" step="0.5" value="${p.size ?? DEFAULT_MATH_SIZE}"${dis}><i>pt</i></label>
    </div>
    <p class="pp-desc">Ex. <code>f = \\frac{1}{2\\pi\\sqrt{LC}}</code>, <code>\\sum_{i=0}^{N-1} x_i</code>. Ctrl+Entrée pour appliquer.</p>
  </section>`;
}

/** Saisie dans la section Code ou Formule : correctif des propriétés, ou null. */
export function richChange(t: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): { kind: "code" | "math"; patch: Record<string, unknown> } | null {
  if (t.dataset.ck) {
    const k = t.dataset.ck;
    const v = k === "lineNumbers" ? (t as HTMLInputElement).checked : k === "size" ? Math.max(5, Math.min(20, Number(t.value) || DEFAULT_CODE_SIZE)) : t.value;
    return { kind: "code", patch: { [k]: v } };
  }
  if (t.dataset.mk) {
    const k = t.dataset.mk;
    const v = k === "display" ? (t as HTMLInputElement).checked : k === "size" ? Math.max(4, Math.min(72, Number(t.value) || DEFAULT_MATH_SIZE)) : t.value;
    return { kind: "math", patch: { [k]: v } };
  }
  return null;
}
