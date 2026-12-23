import type { SpecDocument, SpecObject } from "./types.ts";
import { EXTRA_FAMILIES, type ExtraFamily } from "../text/fonts.ts";

/** Zones de texte qui ont leur propre police (J15), et retour à celles du document. */

const fontOf = (o: SpecObject) => (o.style as { font?: ExtraFamily }).font;
export const ownFontTexts = (d: SpecDocument): SpecObject[] => Object.values(d.objects).filter(o => o.type === "text" && !!fontOf(o));

interface Node { type: string; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Node[] }

/** Texte mis en police de code ; il garde sa couleur au lieu de celle que SPEC donne au code. */
function asCode(n: Node, color: string | undefined): Node {
  if (n.type === "code_block") return n;
  if (n.type === "text" && !n.marks?.some(m => m.type === "code")) {
    const marks = n.marks ?? [];
    return { ...n, marks: [...marks, { type: "code" }, ...(color && !marks.some(m => m.type === "color") ? [{ type: "color", attrs: { color } }] : [])] };
  }
  return n.content ? { ...n, content: n.content.map(c => asCode(c, color)) } : n;
}

/** Toutes les zones de texte reprennent les polices du document : « Code » pour celles à chasse fixe, « Texte » pour les autres. */
export function followDocFonts(d: SpecDocument, isMono: (family: string) => boolean): void {
  const names = d.meta.fonts?.extra ?? [];
  for (const o of ownFontTexts(d)) {
    const { font, ...style } = o.style as { font: ExtraFamily; textColor?: string };
    if (isMono(names[EXTRA_FAMILIES.indexOf(font)] ?? "") && o.props.content) o.props = { ...o.props, content: asCode(o.props.content as Node, style.textColor ?? "#000000") };
    o.style = style;
  }
  if (d.meta.fonts) delete d.meta.fonts.extra;
}
