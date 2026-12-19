/**
 * Petit champ de saisie posé sur le dessin (renommer un port, un titre…). Entrée : valider ; Échap : annuler ;
 * Tab / Maj+Tab : valider puis passer au suivant / précédent (si `onTab`) ; perte du focus : valider.
 */

export interface InlineOptions {
  /** Rectangle écran (px) à recouvrir ; le champ est centré dessus, avec une largeur minimale. */
  rect: { x: number; y: number; w: number; h: number };
  value: string;
  placeholder?: string;
  minWidth?: number;
  /** Plusieurs lignes : Maj+Entrée passe à la ligne, Entrée valide. */
  multiline?: boolean;
  onCommit(value: string): void;
  onTab?(back: boolean): void;
}

let current: { el: HTMLInputElement | HTMLTextAreaElement; commit: () => void } | null = null;

export function closeInline(commit = true): void {
  const c = current;
  if (!c) return;
  current = null;
  c.el.remove();
  if (commit) c.commit();
}

export function openInline(o: InlineOptions): void {
  closeInline(true);
  const el = document.createElement(o.multiline ? "textarea" : "input") as HTMLInputElement; // un textarea a la même interface de saisie
  el.className = o.multiline ? "bf-inline multi" : "bf-inline";
  el.spellcheck = false;
  const rows = o.multiline ? Math.max(2, o.value.split("\n").length) : 1;
  const w = Math.max(o.minWidth ?? 90, o.rect.w), h = o.multiline ? 8 + rows * 18 : Math.max(22, Math.min(36, o.rect.h));
  Object.assign(el.style, { left: `${o.rect.x + o.rect.w / 2 - w / 2}px`, top: `${o.rect.y + o.rect.h / 2 - h / 2}px`, width: `${w}px`, height: `${h}px`, fontSize: `${o.multiline ? 14 : Math.max(12, Math.min(18, h * 0.5))}px` });
  el.value = o.value;
  if (o.placeholder) el.placeholder = o.placeholder;
  const entry = { el, commit: () => { const v = el.value.trim(); if (v && v !== o.value) o.onCommit(v); } };
  el.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter" && o.multiline && e.shiftKey) {
      // Retour à la ligne : le champ grandit avec le texte.
      e.preventDefault();
      const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
      el.value = `${el.value.slice(0, a)}\n${el.value.slice(b)}`;
      el.setSelectionRange(a + 1, a + 1);
      el.style.height = `${8 + el.value.split("\n").length * 18}px`;
    } else if (e.key === "Enter") { e.preventDefault(); closeInline(true); }
    else if (e.key === "Escape") { e.preventDefault(); closeInline(false); }
    else if (e.key === "Tab" && o.onTab) { e.preventDefault(); closeInline(true); o.onTab(e.shiftKey); }
  });
  el.addEventListener("blur", () => { if (current?.el === el) closeInline(true); });
  document.body.appendChild(el);
  current = entry;
  setTimeout(() => { el.focus(); el.select(); }, 0);
}
