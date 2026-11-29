import { Schema, type DOMOutputSpec } from "prosemirror-model";
import { INLINE_CODE_COLOR } from "../../core/text/styles.ts";

/**
 * Schéma ProseMirror du texte riche SPEC. Ses noms et attributs produisent EXACTEMENT le JSON décrit dans
 * `core/text/richtext.ts` : le contenu de l'éditeur est enregistré tel quel, sans conversion.
 */
/** Alignement explicite, ou null = alignement par défaut du contexte (texte : gauche ; étiquette : centré). */
const alignAttr = { align: { default: null as string | null } };
const alignStyle = (a: string | null) => (a ? { style: `text-align:${a}` } : {});
const alignFrom = (el: HTMLElement) => ({ align: ["left", "center", "right", "justify"].includes(el.style.textAlign) ? el.style.textAlign : null });

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      group: "block",
      content: "inline*",
      attrs: alignAttr,
      parseDOM: [{ tag: "p", getAttrs: el => alignFrom(el as HTMLElement) }],
      toDOM: n => ["p", alignStyle(n.attrs.align as string | null), 0] as DOMOutputSpec
    },
    heading: {
      group: "block",
      content: "inline*",
      defining: true,
      attrs: { level: { default: 1 }, ...alignAttr },
      parseDOM: [1, 2, 3].map(level => ({ tag: `h${level}`, getAttrs: (el: HTMLElement) => ({ level, ...alignFrom(el) }) })),
      toDOM: n => [`h${n.attrs.level as number}`, alignStyle(n.attrs.align as string | null), 0] as DOMOutputSpec
    },
    code_block: {
      group: "block",
      content: "text*",
      marks: "",
      code: true,
      defining: true,
      attrs: { language: { default: "" } },
      parseDOM: [{ tag: "pre", preserveWhitespace: "full" }],
      toDOM: () => ["pre", ["code", 0]] as DOMOutputSpec
    },
    bullet_list: {
      group: "block",
      content: "list_item+",
      parseDOM: [{ tag: "ul" }],
      toDOM: () => ["ul", 0] as DOMOutputSpec
    },
    ordered_list: {
      group: "block",
      content: "list_item+",
      attrs: { order: { default: 1 } },
      parseDOM: [{ tag: "ol", getAttrs: el => ({ order: Number((el as HTMLElement).getAttribute("start") ?? 1) || 1 }) }],
      toDOM: n => ["ol", { start: String(n.attrs.order), style: `counter-reset:spec-li ${(n.attrs.order as number) - 1}` }, 0] as DOMOutputSpec
    },
    list_item: {
      // Même règle que le modèle (`validateRichText`) : un élément contient au moins un bloc, quel qu'il soit.
      content: "block+",
      defining: true,
      parseDOM: [{ tag: "li" }],
      toDOM: () => ["li", 0] as DOMOutputSpec
    },
    text: { group: "inline" },
    hard_break: {
      group: "inline",
      inline: true,
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"] as DOMOutputSpec
    }
  },
  marks: {
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b" }], toDOM: () => ["strong", 0] as DOMOutputSpec },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] as DOMOutputSpec },
    code: { parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] as DOMOutputSpec },
    color: {
      attrs: { color: { default: INLINE_CODE_COLOR } },
      parseDOM: [{ style: "color", getAttrs: v => (/^#[0-9a-f]{6}$/i.test(v as string) ? { color: v } : false) }],
      toDOM: m => ["span", { style: `color:${m.attrs.color as string}` }, 0] as DOMOutputSpec
    }
  }
});
