/**
 * Texte riche : sous-ensemble du JSON de ProseMirror, stocké tel quel dans `props.content` des objets `text`.
 * Le cœur ne dépend pas de ProseMirror : il lit et valide ce JSON lui-même.
 *
 * Blocs : paragraph, heading (1–3), bullet_list, ordered_list, list_item, code_block.
 * En ligne : text, hard_break. Marques : strong, em, code, color.
 */

export type Align = "left" | "center" | "right" | "justify";
export type MarkType = "strong" | "em" | "code" | "color";

export interface RtMark {
  type: MarkType;
  attrs?: { color?: string };
}

export interface RtText {
  type: "text";
  text: string;
  marks?: RtMark[];
}

export interface RtHardBreak {
  type: "hard_break";
}

export type RtInline = RtText | RtHardBreak;

export interface RtParagraph {
  type: "paragraph";
  attrs?: { align?: Align | null };
  content?: RtInline[];
}

export interface RtHeading {
  type: "heading";
  attrs: { level: 1 | 2 | 3; align?: Align | null };
  content?: RtInline[];
}

export interface RtCodeBlock {
  type: "code_block";
  attrs?: { language?: string };
  content?: RtText[];
}

export interface RtListItem {
  type: "list_item";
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

export type RtBlock = RtParagraph | RtHeading | RtCodeBlock | RtBulletList | RtOrderedList;

export interface RtDoc {
  type: "doc";
  content: RtBlock[];
}

export const ALIGNS: Align[] = ["left", "center", "right", "justify"];

/** Document d'un paragraphe (vide si `text` est vide). */
export function plainDoc(text = ""): RtDoc {
  return { type: "doc", content: [{ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) }] };
}

/** Texte brut d'un document (un bloc par ligne) — recherche, accessibilité, tests. */
export function plainText(doc: RtDoc): string {
  const out: string[] = [];
  const inline = (c?: RtInline[]) => (c ?? []).map(n => (n.type === "text" ? n.text : "\n")).join("");
  const block = (b: RtBlock): void => {
    if (b.type === "bullet_list" || b.type === "ordered_list") b.content.forEach(li => li.content.forEach(block));
    else out.push(inline(b.content));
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
      if (n.type !== "text") return err(q, `nœud en ligne inconnu "${String(n.type)}"`);
      if (typeof n.text !== "string" || !n.text) err(`${q}.text`, "texte non vide attendu");
      if (n.marks === undefined) return;
      if (!Array.isArray(n.marks)) return err(`${q}.marks`, "liste attendue");
      if (codeOnly && n.marks.length) err(`${q}.marks`, "pas de mise en forme dans un bloc de code");
      n.marks.forEach((m, j) => {
        const r = `${q}.marks[${j}]`;
        if (!isObj(m) || !["strong", "em", "code", "color"].includes(m.type as string)) return err(r, "marque inconnue");
        if (m.type === "color" && !(isObj(m.attrs) && COLOR.test(String(m.attrs.color)))) err(r, "couleur #rrggbb attendue");
      });
    });
  };

  const blocks = (c: unknown, p: string, min: number): void => {
    if (!Array.isArray(c) || c.length < min) return err(p, min ? "au moins un bloc attendu" : "liste attendue");
    c.forEach((b, i) => block(b, `${p}[${i}]`));
  };

  const block = (b: unknown, p: string): void => {
    if (!isObj(b)) return err(p, "bloc attendu");
    switch (b.type) {
      case "paragraph":
        align(b, p);
        return inlines(b.content, `${p}.content`);
      case "heading": {
        const lv = isObj(b.attrs) ? b.attrs.level : undefined;
        if (lv !== 1 && lv !== 2 && lv !== 3) err(`${p}.attrs.level`, "niveau 1, 2 ou 3 attendu");
        align(b, p);
        return inlines(b.content, `${p}.content`);
      }
      case "code_block":
        return inlines(b.content, `${p}.content`, true);
      case "bullet_list":
      case "ordered_list":
        if (!Array.isArray(b.content) || !b.content.length) return err(`${p}.content`, "au moins un élément attendu");
        b.content.forEach((li, i) => {
          const q = `${p}.content[${i}]`;
          if (!isObj(li) || li.type !== "list_item") return err(q, "list_item attendu");
          blocks(li.content, `${q}.content`, 1);
        });
        return;
      default:
        return err(p, `bloc inconnu "${String(b.type)}"`);
    }
  };

  if (!isObj(x) || x.type !== "doc") err(path, "document de texte riche attendu (type \"doc\")");
  else blocks(x.content, `${path}.content`, 1);
  return errors;
}
