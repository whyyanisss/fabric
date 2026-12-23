/**
 * Texte riche : sous-ensemble du JSON de ProseMirror, stocké tel quel dans `props.content` des objets `text`.
 * Le cœur ne dépend pas de ProseMirror : il lit et valide ce JSON lui-même.
 *
 * Blocs : paragraph, heading (1–3), bullet_list, ordered_list, list_item, code_block.
 * En ligne : text, hard_break, math (formule TeX en ligne, composée et enregistrée). Marques : strong, em, code, color, underline, strike, highlight, sup, sub, link, title, size.
 */

export type Align = "left" | "center" | "right" | "justify";
export type MarkType = "strong" | "em" | "code" | "color" | "underline" | "strike" | "highlight" | "sup" | "sub" | "link" | "title" | "size";

export interface RtMark {
  type: MarkType;
  /**
   * `level` : marque `title`, aspect d'un titre (1 à 4) ou du texte courant (0, dans un titre) donné à quelques mots, sans
   * changer le plan. `size` : marque `size`, corps en points. `color` : couleur du texte, ou du surlignage (jaune sans elle).
   */
  attrs?: { color?: string; href?: string; level?: 0 | 1 | 2 | 3 | 4; size?: number };
}

export interface RtText {
  type: "text";
  text: string;
  marks?: RtMark[];
}

export interface RtHardBreak {
  type: "hard_break";
}

/** Tracé d'une formule en ligne : mm, composé à `INLINE_MATH_PT` ; la mise en page l'agrandit au corps du bloc. */
export interface RtMathRender { w: number; h: number; baseline: number; d: string }
/** Corps (pt) auquel les formules en ligne sont composées. */
export const INLINE_MATH_PT = 10.5;

/** Formule TeX au fil du texte. Sans `render` (écrite à la main) : affichée comme son code `$tex$`. */
export interface RtMath {
  type: "math";
  attrs: { tex: string; render?: RtMathRender | null };
  marks?: RtMark[];
}

export type RtInline = RtText | RtHardBreak | RtMath;

export interface RtParagraph {
  type: "paragraph";
  attrs?: { align?: Align | null };
  content?: RtInline[];
}

export interface RtHeading {
  type: "heading";
  /** `folded` : la section (jusqu'au prochain titre de niveau égal ou supérieur) est repliée, donc absente de la page. */
  attrs: { level: 1 | 2 | 3 | 4; align?: Align | null; folded?: boolean | null };
  content?: RtInline[];
}

export interface RtCodeBlock {
  type: "code_block";
  /** Mêmes réglages que l'objet « code » (core/code/code.ts). */
  attrs?: { language?: string; lineNumbers?: boolean | null; autoFormat?: boolean | null; size?: number | null };
  content?: RtText[];
}

export interface RtListItem {
  type: "list_item";
  /** Présent (true / false) : case à cocher. */
  attrs?: { checked?: boolean | null };
  content: RtBlock[];
}

export interface RtBulletList {
  type: "bullet_list";
  content: RtListItem[];
}

export interface RtOrderedList {
  type: "ordered_list";
  attrs?: { order?: number };
  content: RtListItem[];
}

/**
 * Repère d'un objet de la page (tableau) ancré dans le texte : un bloc de premier niveau de hauteur `h` (mm, celle de
 * l'objet, tenue à jour au recalcul) qui réserve sa place dans le flux. L'objet reste un objet ordinaire (modifiable,
 * sélectionnable) ; le recalcul le pose à l'emplacement du repère, sur la bonne page.
 */
export interface RtEmbed {
  type: "embed";
  /** `dx` : décalage horizontal de l'objet par rapport au texte (mm) ; `kind` : nom de l'objet (étiquette de l'éditeur). */
  attrs: { ref: string; h: number; dx?: number; kind?: string };
}

/** Bloc de cours : définition, théorème, exemple… Un cadre à barre colorée, numéroté par genre, qui contient des blocs. */
export const CALLOUT_KINDS = ["definition", "theorem", "property", "example", "remark", "key", "exercise"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];
export interface RtCallout {
  type: "callout";
  attrs: { kind: CalloutKind; title?: string };
  content: RtInnerBlock[];
}

/** Filet horizontal. */
export interface RtRule { type: "rule" }

export type RtInnerBlock = RtParagraph | RtHeading | RtCodeBlock | RtBulletList | RtOrderedList | RtRule;
export type RtBlock = RtInnerBlock | RtEmbed | RtCallout;

export interface RtDoc {
  type: "doc";
  content: RtBlock[];
}

export const ALIGNS: Align[] = ["left", "center", "right", "justify"];
export const MARKS: string[] = ["strong", "em", "code", "color", "underline", "strike", "highlight", "sup", "sub", "link", "title", "size"];

/** Document d'un paragraphe (vide si `text` est vide). */
export function plainDoc(text = ""): RtDoc {
  return { type: "doc", content: [{ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) }] };
}

/** Texte brut d'un document (un bloc par ligne) — recherche, accessibilité, tests. */
export function plainText(doc: RtDoc): string {
  const out: string[] = [];
  const inline = (c?: RtInline[]) => (c ?? []).map(n => (n.type === "text" ? n.text : n.type === "math" ? `$${n.attrs.tex}$` : "\n")).join("");
  const block = (b: RtBlock): void => {
    if (b.type === "bullet_list" || b.type === "ordered_list") b.content.forEach(li => li.content.forEach(block));
    else if (b.type === "callout") b.content.forEach(block);
    else if (b.type !== "embed" && b.type !== "rule") out.push(inline(b.content));
  };
  doc.content.forEach(block);
  return out.join("\n");
}

/* ---------- Validation ---------- */

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const COLOR = /^#[0-9a-fA-F]{6}$/;

/** Erreurs de structure d'un texte riche (liste vide = valide). `path` préfixe les messages. */
export function validateRichText(x: unknown, path = "content"): string[] {
  const errors: string[] = [];
  const err = (p: string, m: string) => void errors.push(`${p} : ${m}`);

  const align = (n: Obj, p: string) => {
    const a = isObj(n.attrs) ? n.attrs.align : undefined;
    // null = alignement par défaut du conteneur (étiquettes de formes : centré).
    if (a !== undefined && a !== null && !ALIGNS.includes(a as Align)) err(`${p}.attrs.align`, "alignement inconnu");
  };

  const inlines = (c: unknown, p: string, codeOnly = false) => {
    if (c === undefined) return;
    if (!Array.isArray(c)) return err(p, "liste attendue");
    c.forEach((n, i) => {
      const q = `${p}[${i}]`;
      if (!isObj(n)) return err(q, "nœud attendu");
      if (n.type === "hard_break" && !codeOnly) return;
      if (n.type === "math" && !codeOnly) {
        const a = isObj(n.attrs) ? n.attrs : {};
        if (typeof a.tex !== "string" || !a.tex.trim()) err(`${q}.attrs.tex`, "code TeX attendu");
        const r = a.render;
        if (r !== undefined && r !== null && (!isObj(r) || typeof r.d !== "string" || !/^[MLCZ0-9 .\-e]*$/.test(r.d) || ![r.w, r.h, r.baseline].every(v => typeof v === "number" && Number.isFinite(v))))
          err(`${q}.attrs.render`, "tracé M/L/C/Z et dimensions attendus");
        return marksOf(n, q);
      }
      if (n.type !== "text") return err(q, `nœud en ligne inconnu "${String(n.type)}"`);
      if (typeof n.text !== "string" || !n.text) err(`${q}.text`, "texte non vide attendu");
      marksOf(n, q, codeOnly);
    });
  };

  const marksOf = (n: Obj, q: string, codeOnly = false): void => {
    if (n.marks === undefined) return;
    if (!Array.isArray(n.marks)) return err(`${q}.marks`, "liste attendue");
    if (codeOnly && n.marks.length) err(`${q}.marks`, "pas de mise en forme dans un bloc de code");
    n.marks.forEach((m, j) => {
      const r = `${q}.marks[${j}]`;
      if (!isObj(m) || !MARKS.includes(m.type as string)) return err(r, "marque inconnue");
      if (m.type === "color" && !(isObj(m.attrs) && COLOR.test(String(m.attrs.color)))) err(r, "couleur #rrggbb attendue");
      if (m.type === "title" && !(isObj(m.attrs) && [0, 1, 2, 3, 4].includes(m.attrs.level as number))) err(r, "niveau de 0 à 4 attendu");
      if (m.type === "size" && !(isObj(m.attrs) && typeof m.attrs.size === "number" && m.attrs.size >= 4 && m.attrs.size <= 96)) err(r, "corps de 4 à 96 pt attendu");
      if (m.type === "highlight" && isObj(m.attrs) && m.attrs.color !== undefined && m.attrs.color !== null && !COLOR.test(String(m.attrs.color))) err(r, "couleur #rrggbb attendue");
      if (m.type === "link" && !(isObj(m.attrs) && typeof m.attrs.href === "string" && m.attrs.href)) err(r, "adresse du lien attendue");
    });
  };

  const blocks = (c: unknown, p: string, min: number, top = false): void => {
    if (!Array.isArray(c) || c.length < min) return err(p, min ? "au moins un bloc attendu" : "liste attendue");
    c.forEach((b, i) => block(b, `${p}[${i}]`, top));
  };

  const block = (b: unknown, p: string, top = false): void => {
    if (!isObj(b)) return err(p, "bloc attendu");
    switch (b.type) {
      case "paragraph":
        align(b, p);
        return inlines(b.content, `${p}.content`);
      case "heading": {
        const lv = isObj(b.attrs) ? b.attrs.level : undefined;
        if (lv !== 1 && lv !== 2 && lv !== 3 && lv !== 4) err(`${p}.attrs.level`, "niveau 1 à 4 attendu");
        if (isObj(b.attrs) && b.attrs.folded != null && typeof b.attrs.folded !== "boolean") err(`${p}.attrs.folded`, "booléen attendu");
        align(b, p);
        return inlines(b.content, `${p}.content`);
      }
      case "rule":
        return;
      case "code_block": {
        const a = isObj(b.attrs) ? b.attrs : {};
        for (const k of ["lineNumbers", "autoFormat"]) if (a[k] != null && typeof a[k] !== "boolean") err(`${p}.attrs.${k}`, "booléen attendu");
        if (a.size != null && (typeof a.size !== "number" || !(a.size > 0 && a.size <= 200))) err(`${p}.attrs.size`, "corps en points attendu");
        return inlines(b.content, `${p}.content`, true);
      }
      case "callout": {
        const a = isObj(b.attrs) ? b.attrs : {};
        if (!top) err(p, "bloc de cours permis seulement au premier niveau");
        if (!(CALLOUT_KINDS as readonly string[]).includes(a.kind as string)) err(`${p}.attrs.kind`, "genre de bloc inconnu");
        if (a.title !== undefined && typeof a.title !== "string") err(`${p}.attrs.title`, "titre en texte attendu");
        if (Array.isArray(b.content) && b.content.some(x => isObj(x) && (x.type === "embed" || x.type === "callout"))) err(`${p}.content`, "ni repère ni bloc de cours dans un bloc de cours");
        return blocks(b.content, `${p}.content`, 1);
      }
      case "embed": {
        const a = isObj(b.attrs) ? b.attrs : {};
        if (!top) err(p, "repère d'objet permis seulement au premier niveau");
        if (typeof a.ref !== "string" || !a.ref) err(`${p}.attrs.ref`, "identifiant d'objet attendu");
        if (typeof a.h !== "number" || !Number.isFinite(a.h) || a.h < 0) err(`${p}.attrs.h`, "hauteur en mm attendue");
        if (a.dx !== undefined && (typeof a.dx !== "number" || !Number.isFinite(a.dx))) err(`${p}.attrs.dx`, "décalage en mm attendu");
        if (a.kind !== undefined && typeof a.kind !== "string") err(`${p}.attrs.kind`, "nom attendu");
        return;
      }
      case "bullet_list":
      case "ordered_list":
        if (!Array.isArray(b.content) || !b.content.length) return err(`${p}.content`, "au moins un élément attendu");
        b.content.forEach((li, i) => {
          const q = `${p}.content[${i}]`;
          if (!isObj(li) || li.type !== "list_item") return err(q, "list_item attendu");
          if (isObj(li.attrs) && li.attrs.checked != null && typeof li.attrs.checked !== "boolean") err(`${q}.attrs.checked`, "booléen attendu");
          blocks(li.content, `${q}.content`, 1);
        });
        return;
      default:
        return err(p, `bloc inconnu "${String(b.type)}"`);
    }
  };

  if (!isObj(x) || x.type !== "doc") err(path, "document de texte riche attendu (type \"doc\")");
  else blocks(x.content, `${path}.content`, 1, true);
  return errors;
}
