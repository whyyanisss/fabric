import { retypeset, typeset, typesetMarked } from "../../core/math/typeset.ts";

/**
 * Point d'entrée du paquet MathJax de la webview (`dist/mathjax.js`, 1,6 Mo) : il n'est chargé qu'à la première
 * formule composée, et expose la composition sur `globalThis`.
 */
(globalThis as unknown as { SPEC_MATH: { retypeset: typeof retypeset; typeset: typeof typeset; typesetMarked: typeof typesetMarked } }).SPEC_MATH = { retypeset, typeset, typesetMarked };
