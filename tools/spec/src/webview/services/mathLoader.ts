import type { typesetMarked } from "../../core/math/typeset.ts";
import type { SpecObject } from "../../core/model/types.ts";

/**
 * Chargement à la demande de MathJax. L'hôte envoie le code de `dist/mathjax.js` (message « mathCode »), écrit
 * dans la page sous le nonce de la page (aucun fichier à charger : rien que le chargeur de VS Code puisse bloquer).
 * Tant qu'aucune formule n'est composée, MathJax n'occupe ni mémoire ni temps de démarrage.
 */
type Retypeset = (o: SpecObject) => void;
let pending: Promise<Retypeset> | null = null;
let resolveCode: ((code: string) => void) | null = null;

const loaded = () => (globalThis as unknown as { SPEC_MATH?: { retypeset: Retypeset } }).SPEC_MATH?.retypeset ?? null;

/** Composition d'une formule isolée (formules en ligne), une fois MathJax chargé. */
export type InlineTypeset = (tex: string, display: boolean, size?: number) => { w: number; h: number; baseline: number; d: string };
export const inlineTypeset = (): InlineTypeset | null => (globalThis as unknown as { SPEC_MATH?: { typeset?: InlineTypeset } }).SPEC_MATH?.typeset ?? null;

/** Composition avec la place de chaque élément (saisie sur la page), une fois MathJax chargé. */
export const markedTypeset = (): typeof typesetMarked | null => (globalThis as unknown as { SPEC_MATH?: { typesetMarked?: typeof typesetMarked } }).SPEC_MATH?.typesetMarked ?? null;

/** Composition prête ? (sans la charger) */
export const mathReady = (): Retypeset | null => loaded();

/** Charge MathJax si besoin ; `post` demande le code à l'hôte. */
export function loadMath(post: (msg: { type: "needMath" }) => void): Promise<Retypeset> {
  const ready = loaded();
  if (ready) return Promise.resolve(ready);
  pending ??= new Promise<string>(res => { resolveCode = res; post({ type: "needMath" }); }).then(code => {
    const s = document.createElement("script");
    s.nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ?? "";
    s.textContent = code;
    document.head.append(s);
    const r = loaded();
    if (!r) throw new Error("MathJax n'a pas pu être chargé");
    return r;
  });
  return pending;
}

/** Réponse de l'hôte : code du paquet MathJax. */
export function onMathCode(code: string): void {
  resolveCode?.(code);
  resolveCode = null;
}
