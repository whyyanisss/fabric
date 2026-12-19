import { blockColor } from "../../core/blocks/blocks.ts";
import { applyDefault, captureDefault as capture, defaultKey, defaultLabel, pasteStyle as applyStyle, type DefaultStyle, type Defaults } from "../../core/model/defaults.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { edit, flash, sel, sync, vscode } from "../app/context.ts";

/**
 * Styles par défaut, communs à tous les documents (gardés par l'extension, renvoyés à chaque ouverture). Hors de
 * VS Code (banc d'essai), ils vivent le temps de la session.
 */

let defaults: Defaults = {};

/**
 * Aspect d'un objet à retenir. Pour un bloc, la couleur affichée (même celle de sa catégorie) est retenue : sans cela,
 * un bloc resté à sa couleur de catégorie ne ferait rien reprendre aux suivants, qui gardent la leur.
 */
function captureDefault(o: SpecObject): DefaultStyle | null {
  const v = capture(o);
  if (v && o.type === "block" && defaultKey(o) === "block" && typeof v.style.color !== "string") v.style = { ...v.style, color: blockColor(o) };
  return v;
}

export const setDefaults = (d: Defaults | undefined) => { defaults = d ?? {}; };
export const withDefaults = (o: SpecObject): SpecObject => applyDefault(o, defaults);
export const hasDefault = (o: SpecObject) => { const k = defaultKey(o); return !!k && !!defaults[k]; };

/** « Définir comme style par défaut » / « Oublier » pour l'objet sélectionné. */
export function defaultAction(kind: "save" | "clear"): void {
  const o = sel.ids.length === 1 ? sync.doc?.objects[sel.ids[0]!] : undefined;
  const key = o ? defaultKey(o) : null;
  if (!o || !key) return;
  if (kind === "save") {
    const v = captureDefault(o)!;
    defaults = { ...defaults, [key]: v };
    vscode.postMessage({ type: "setDefault", key, value: v });
    flash(`Style enregistré : les nouveaux ${defaultLabel(key)} le prendront (dans tous les documents).`);
  } else {
    const { [key]: _gone, ...rest } = defaults;
    defaults = rest;
    vscode.postMessage({ type: "setDefault", key, value: null });
    flash(`Style par défaut des ${defaultLabel(key)} oublié.`);
  }
}

/* ---------- Pinceau de style ---------- */

let painted: { key: string; value: DefaultStyle } | null = null;
export const hasCopiedStyle = () => painted !== null;

/** Ctrl+Alt+C : retient l'aspect de l'objet sélectionné. */
export function copyStyle(): void {
  const o = sel.ids.length === 1 ? sync.doc?.objects[sel.ids[0]!] : undefined;
  const key = o ? defaultKey(o) : null, v = o ? captureDefault(o) : null;
  if (!o || !key || !v) { flash("Sélectionner un seul objet pour copier son style."); return; }
  painted = { key, value: v };
  flash("Style copié : sélectionner d'autres objets puis Ctrl+Alt+V (ou clic droit ▸ Coller le style).");
}

/** Ctrl+Alt+V : applique l'aspect retenu aux objets sélectionnés. */
export function pasteStyleToSelection(): void {
  const p = painted;
  if (!p) { flash("Aucun style copié (Ctrl+Alt+C sur un objet)."); return; }
  let n = 0;
  edit(d => { for (const id of sel.ids) { const o = d.objects[id]; if (o && !o.locked && applyStyle(o, p)) n++; } });
  flash(n ? `Style appliqué à ${n} objet${n > 1 ? "s" : ""}.` : "Rien à changer.");
}
