import { Schema, type DOMOutputSpec } from "prosemirror-model";
import { BLOCK_STYLES, INLINE_CODE_COLOR, PT_MM, lineHeightMm, sizedStyle } from "../../core/text/styles.ts";
import { codeLanguage } from "../../core/code/code.ts";
import { tabWidth } from "../../core/code/indent.ts";
import { INLINE_MATH_PT, type RtMathRender } from "../../core/text/richtext.ts";

/**
 * Schéma ProseMirror du texte riche SPEC. Ses noms et attributs produisent EXACTEMENT le JSON décrit dans
 * `core/text/richtext.ts` : le contenu de l'éditeur est enregistré tel quel, sans conversion.
 */
/** Alignement explicite, ou null = alignement par défaut du contexte (texte : gauche ; étiquette : centré). */
const alignAttr = { align: { default: null as string | null } };
const alignStyle = (a: string | null) => (a ? { style: `text-align:${a}` } : {});
const alignFrom = (el: HTMLElement) => ({ align: ["left", "center", "right", "justify"].includes(el.style.textAlign) ? el.style.textAlign : null });

/**
 * Formule en ligne : une boîte de largeur la formule mais de hauteur NULLE, ligne de base sur celle du texte, qui porte
 * le tracé en position absolue. Elle n'agrandit donc jamais sa ligne (comme le moteur, dont les lignes ont une hauteur
 * fixe). Dimensions en em : elles suivent le corps du bloc (titre, paragraphe), comme l'échelle du moteur.
 */
function mathDom(tex: string, r: RtMathRender | null): Node {
  const em = (mm: number) => `${+(mm / (INLINE_MATH_PT * PT_MM)).toFixed(4)}em`;
  if (!r) {
    const code = document.createElement("code");
    code.textContent = `$${tex}$`;
    code.dataset.tex = tex;
    return code;
  }
  const span = document.createElement("span");
  span.className = "math-in";
  span.contentEditable = "false";
  span.dataset.tex = tex;
  span.dataset.render = JSON.stringify(r);
  span.style.cssText = `display:inline-block;position:relative;width:${em(r.w)};height:0;vertical-align:baseline`;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${r.w} ${r.h}`);
  svg.style.cssText = `position:absolute;left:0;top:${em(-r.baseline)};width:${em(r.w)};height:${em(r.h)};overflow:visible;fill:currentColor`;
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", r.d);
  svg.append(path);
  span.append(svg);
  return span;
}

export const schema = new Schema({
  nodes: {
    doc: { content: "(block | embed | callout)+" },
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
      attrs: { level: { default: 1 }, folded: { default: null }, ...alignAttr },
      parseDOM: [1, 2, 3, 4].map(level => ({ tag: `h${level}`, getAttrs: (el: HTMLElement) => ({ level, ...alignFrom(el) }) })),
      toDOM: n => [`h${n.attrs.level as number}`, alignStyle(n.attrs.align as string | null), 0] as DOMOutputSpec
    },
    rule: { group: "block", parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] as DOMOutputSpec },
    code_block: {
      group: "block",
      content: "text*",
      marks: "",
      code: true,
      defining: true,
      attrs: { language: { default: "" }, lineNumbers: { default: null }, autoFormat: { default: null }, size: { default: null } },
      parseDOM: [{ tag: "pre", preserveWhitespace: "full", getAttrs: el => { try { return JSON.parse((el as HTMLElement).dataset.code ?? "{}"); } catch { return {}; } } }],
      toDOM: n => {
        const st = { ...BLOCK_STYLES.code, size: (n.attrs.size as number | null) ?? BLOCK_STYLES.code.size };
        return ["pre", { "data-code": JSON.stringify(n.attrs), style: `font-size:${st.size}pt;line-height:${lineHeightMm(st)}mm;tab-size:${tabWidth(codeLanguage(n.attrs.language))}` }, ["code", 0]] as DOMOutputSpec;
      }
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
      // `checked` : null = puce ordinaire, false / true = case à cocher décochée / cochée.
      attrs: { checked: { default: null } },
      parseDOM: [{ tag: "li", getAttrs: el => { const t = (el as HTMLElement).dataset.task; return { checked: t === "x" ? true : t === "o" ? false : null }; } }],
      toDOM: n => (n.attrs.checked === null ? ["li", 0] : ["li", { "data-task": n.attrs.checked ? "x" : "o" }, 0]) as DOMOutputSpec
    },
    text: { group: "inline" },
    // Bloc de cours (définition, théorème, exemple…) : cadre à barre colorée, numéroté par genre (compteurs CSS).
    callout: {
      group: "callout",
      content: "block+",
      defining: true,
      attrs: { kind: { default: "definition" }, title: { default: "" } },
      parseDOM: [{ tag: "div.spec-callout", getAttrs: el => ({ kind: (el as HTMLElement).dataset.kind ?? "definition", title: (el as HTMLElement).dataset.title ?? "" }) }],
      toDOM: n => ["div", { class: `spec-callout k-${n.attrs.kind as string}`, "data-kind": n.attrs.kind as string, "data-title": n.attrs.title as string, "data-suffix": n.attrs.title ? ` — ${n.attrs.title as string}` : "" }, 0] as DOMOutputSpec
    },
    // Repère d'un objet de la page (tableau) ancré dans le texte : une boîte de la hauteur de l'objet, qui réserve sa place.
    embed: {
      group: "embed",
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { ref: { default: "" }, h: { default: 0 }, dx: { default: 0 }, kind: { default: "" } },
      parseDOM: [{ tag: "div.spec-embed[data-ref]", getAttrs: el => { const d = (el as HTMLElement).dataset; return { ref: d.ref ?? "", h: Number(d.h) || 0, dx: Number(d.dx) || 0, kind: d.kind ?? "" }; } }],
      toDOM: n => ["div", { class: "spec-embed", "data-ref": n.attrs.ref as string, "data-h": String(n.attrs.h), "data-dx": String(n.attrs.dx), "data-kind": n.attrs.kind as string, style: `--eh:${n.attrs.h as number}mm` }, ["span", `▦ ${(n.attrs.kind as string) || "Objet"} — visible en quittant l'édition (Échap)`]] as DOMOutputSpec
    },
    math: {
      group: "inline",
      inline: true,
      atom: true,
      attrs: { tex: { default: "" }, render: { default: null } },
      parseDOM: [{
        tag: "span.math-in[data-tex]",
        getAttrs: el => {
          const e = el as HTMLElement;
          let render: unknown = null;
          try { render = JSON.parse(e.dataset.render ?? "null"); } catch { /* sans tracé : affichée comme son code */ }
          return { tex: e.dataset.tex ?? "", render };
        }
      }],
      toDOM: n => mathDom(n.attrs.tex as string, n.attrs.render as RtMathRender | null) as unknown as DOMOutputSpec
    },
    hard_break: {
      group: "inline",
      inline: true,
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"] as DOMOutputSpec
    }
  },
  marks: {
    // En premier : la marque la plus extérieure, pour que surlignage, exposants… suivent sa taille.
    title: {
      excludes: "title size",
      attrs: { level: { default: 1 } },
      parseDOM: [{ tag: "span[data-title]", getAttrs: el => ({ level: Math.min(4, Math.max(0, Math.round(Number((el as HTMLElement).dataset.title)) || 0)) }) }],
      toDOM: m => ["span", { "data-title": String(m.attrs.level) }, 0] as DOMOutputSpec
    },
    size: {
      excludes: "title size",
      attrs: { size: { default: BLOCK_STYLES.paragraph.size } },
      parseDOM: [{ tag: "span[data-size]", getAttrs: el => { const v = Number((el as HTMLElement).dataset.size); return v >= 4 && v <= 96 ? { size: v } : false; } }],
      toDOM: m => { const s = m.attrs.size as number; return ["span", { "data-size": String(s), style: `font-size:${s}pt;line-height:${lineHeightMm(sizedStyle(BLOCK_STYLES.paragraph, s))}mm` }, 0] as DOMOutputSpec; }
    },
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b" }], toDOM: () => ["strong", 0] as DOMOutputSpec },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] as DOMOutputSpec },
    code: { parseDOM: [{ tag: "code" }], toDOM: () => ["code", { spellcheck: "false" }, 0] as DOMOutputSpec },
    underline: { parseDOM: [{ tag: "u" }, { style: "text-decoration=underline" }], toDOM: () => ["u", 0] as DOMOutputSpec },
    strike: { parseDOM: [{ tag: "s" }, { tag: "del" }, { style: "text-decoration=line-through" }], toDOM: () => ["s", 0] as DOMOutputSpec },
    highlight: {
      attrs: { color: { default: null } },
      parseDOM: [{ tag: "mark", getAttrs: el => ({ color: (el as HTMLElement).dataset.color ?? null }) }],
      toDOM: m => ["mark", m.attrs.color ? { "data-color": m.attrs.color as string, style: `background:${m.attrs.color as string}` } : {}, 0] as DOMOutputSpec
    },
    // Exposant et indice s'excluent : un texte ne peut pas être les deux.
    sup: { excludes: "sub sup", parseDOM: [{ tag: "sup" }], toDOM: () => ["sup", 0] as DOMOutputSpec },
    sub: { excludes: "sub sup", parseDOM: [{ tag: "sub" }], toDOM: () => ["sub", 0] as DOMOutputSpec },
    link: {
      attrs: { href: { default: "" } },
      inclusive: false,
      parseDOM: [{ tag: "a[href]", getAttrs: el => ({ href: (el as HTMLElement).getAttribute("href") ?? "" }) }],
      toDOM: m => ["a", { href: m.attrs.href as string }, 0] as DOMOutputSpec
    },
    color: {
      attrs: { color: { default: INLINE_CODE_COLOR } },
      parseDOM: [{ style: "color", getAttrs: v => (/^#[0-9a-f]{6}$/i.test(v as string) ? { color: v } : false) }],
      toDOM: m => ["span", { style: `color:${m.attrs.color as string}` }, 0] as DOMOutputSpec
    }
  }
});
