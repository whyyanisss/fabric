import { formatter } from "../../core/code/format.ts";
import { newlineEdit, tabEdit, tabWidth, type TextEdit } from "../../core/code/indent.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { DEFAULT_CODE_SIZE, LANGUAGES, codeProps, type CodeProps } from "../../core/code/code.ts";
import { PT_MM } from "../../core/text/styles.ts";

/**
 * Blocs de code et formules dans l'interface : surcouche d'édition du code (zone de texte à la place exacte du
 * bloc, même police et même taille), sections « Code » et « Formule » du panneau Propriétés.
 */


/* ---------- Édition du code ---------- */

/** `save` : écrit la saisie en cours sans fermer. */
export interface CodeEditor { close(commit: boolean): void; save(): void; contains(t: EventTarget | null): boolean }

/**
 * Zone de saisie posée sur le bloc de code : police à chasse fixe, même corps (au zoom près), Tab = 2 espaces,
 * Ctrl+Entrée ou Échap valident. La coloration reprend à la validation.
 */
export function openCodeEditor(host: HTMLElement, o: SpecObject, scale: number, write: (source: string) => void, done: () => void): CodeEditor {
  const p = codeProps(o), size = (p.size ?? DEFAULT_CODE_SIZE) * PT_MM * scale;
  const ta = document.createElement("textarea");
  ta.className = "code-edit";
  ta.spellcheck = false;
  ta.value = p.source;
  ta.style.cssText = `left:${o.x * scale}px;top:${o.y * scale}px;width:${o.w * scale}px;min-height:${o.h * scale}px;font-size:${size}px;line-height:${size * 1.45}px;padding:${2 * scale}px`;
  ta.style.tabSize = String(tabWidth(p.language));
  host.append(ta);
  const fit = () => { ta.style.height = "auto"; ta.style.height = `${Math.max(o.h * scale, ta.scrollHeight)}px`; };
  fit();
  let closed = false, last = p.source;
  const save = () => {
    const format = p.autoFormat === false ? undefined : formatter(p.language);
    const source = format ? format(ta.value) : ta.value;
    if (source !== last) write(last = source);
  };
  const close = (commit: boolean) => {
    if (closed) return;
    closed = true;
    ta.remove();
    if (commit) save();
    done();
  };
  ta.addEventListener("input", fit);
  ta.addEventListener("keydown", e => {
    e.stopPropagation();
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && (e.key === "Tab" || e.key === "Enter")) {
      e.preventDefault();
      const { selectionStart: from, selectionEnd: to, value } = ta;
      apply(ta, e.key === "Tab" ? tabEdit(value, from, to, tabWidth(p.language), e.shiftKey) : newlineEdit(value, from, to));
      fit();
    } else if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); close(true); }
  });
  ta.addEventListener("blur", () => close(true));
  ta.focus();
  return { close, save, contains: t => t === ta };
}

/** Passe par la commande d'insertion du navigateur pour que Ctrl+Z annule aussi l'indentation. */
function apply(ta: HTMLTextAreaElement, edit: TextEdit): void {
  ta.setSelectionRange(edit.from, edit.to);
  if (edit.from !== edit.to || edit.text) {
    if (!document.execCommand(edit.text ? "insertText" : "delete", false, edit.text)) ta.setRangeText(edit.text, edit.from, edit.to);
  }
  ta.setSelectionRange(edit.start, edit.end);
}

/* ---------- Panneau ---------- */

/** `blocks` : l'objet « code », ou les blocs de code d'un texte (celui du curseur pendant la saisie). */
export function codeSection(blocks: CodeProps[], dis: string): string {
  if (!blocks.length) return "";
  const one = <T,>(of: (p: CodeProps) => T): T | undefined => (new Set(blocks.map(of)).size === 1 ? of(blocks[0]!) : undefined);
  const language = one(p => p.language), size = one(p => p.size ?? DEFAULT_CODE_SIZE), numbers = one(p => !!p.lineNumbers), format = one(p => p.autoFormat !== false);
  return `<section><h5>Code${blocks.length > 1 ? ` <span>${blocks.length} blocs</span>` : ""}</h5>
    <label class="pp-text"><span>Langage</span><select data-ck="language"${dis}>${language ? "" : "<option selected disabled>—</option>"}${LANGUAGES.map(([v, l]) => `<option value="${v}"${v === language ? " selected" : ""}>${l}</option>`).join("")}</select></label>
    <label class="pp-line"><span>Corps</span><input data-ck="size" type="number" min="5" max="20" step="0.5" value="${size ?? ""}"${dis}><i>pt</i></label>
    <label class="pp-chk2"><input type="checkbox" data-ck="lineNumbers"${numbers ? " checked" : ""}${dis}> Numéros de ligne</label>
    ${language && formatter(language) ? `<label class="pp-chk2" title="${language === "nasm" ? "À la validation : étiquettes, instructions, opérandes et commentaires alignés en colonnes" : "À la validation : retraits refaits et déclarations alignées en colonnes"}"><input type="checkbox" data-ck="autoFormat"${format ? " checked" : ""}${dis}> Formatage automatique</label>` : ""}
  </section>`;
}

/** Saisie dans la section Code : correctif des propriétés, ou null. */
export function richChange(t: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): { kind: "code"; patch: Record<string, unknown> } | null {
  if (t.dataset.ck) {
    const k = t.dataset.ck;
    const v = k === "lineNumbers" || k === "autoFormat" ? (t as HTMLInputElement).checked : k === "size" ? Math.max(5, Math.min(20, Number(t.value) || DEFAULT_CODE_SIZE)) : t.value;
    return { kind: "code", patch: { [k]: v } };
  }
  return null;
}
