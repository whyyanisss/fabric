import type { SpecDocument, SpecObject } from "../model/types.ts";
import { fontEpoch, type ExtraFamily, type FontSet } from "./fonts.ts";
import { layoutRichText, scaleLayout, sliceLayout, type FlowBreak, type TextLayout } from "./layout.ts";
import { plainDoc, type RtDoc } from "./richtext.ts";

/**
 * Zone de texte (objet `text`) : contenu, style propre et mise en page. Un texte « de flux » (`props.flow`) continue
 * sur les pages suivantes : ses coupures (`props.breaks`) sont calculées au recalcul du document (`flowTables`), et
 * chaque page n'en dessine que sa partie (`props.part`, 0 pour la première, portée par l'objet lui-même).
 */

/** Contenu d'un objet texte ; un contenu absent donne un paragraphe vide. */
export const textContent = (o: SpecObject): RtDoc => (o.props.content as RtDoc | undefined) ?? plainDoc();

/** Style propre à une zone de texte (J15) : police supplémentaire, corps (pt), couleur et interligne (multiple du corps) du texte courant. */
export interface TextBoxStyle { font?: ExtraFamily; textSize?: number; textColor?: string; lineHeight?: number }
export const TEXT_SIZE = 10.5;
export const textBoxStyle = (o: { style: Record<string, unknown> }) => o.style as TextBoxStyle;

/** Interligne propre à la zone, s'il est utilisable. */
export const textLead = (o: { style: Record<string, unknown> }): number | undefined => {
  const v = o.style.lineHeight;
  return typeof v === "number" && v >= 0.8 && v <= 4 ? v : undefined;
};

export const isFlow = (o: { type: string; props: Record<string, unknown> }): boolean => o.type === "text" && o.props.flow === true;
export const flowBreakList = (o: { props: Record<string, unknown> }): FlowBreak[] => (o.props.breaks as FlowBreak[] | undefined) ?? [];

/** Repère d'un schéma entier : le groupe de l'objet cité suit le texte d'un bloc. */
export const SCHEMA = "Schéma";

/** Objet ancré dans le texte `id` sous un point de la page : posé avant lui, il est recouvert par sa zone de clic. */
export function embedAt(doc: SpecDocument, id: string | null, x: number, y: number): string | null {
  const t = id ? doc.objects[id] : undefined;
  return t?.type !== "text" ? null : embedsOf(t).map(e => doc.objects[e.ref]).find(o => !!o && !o.hidden && o.page === t.page && x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h)?.id ?? null;
}

/** Objets ancrés dans le texte (repères `embed` de premier niveau), dans l'ordre : identifiant et hauteur réservée. */
export const embedsOf = (o: { props: Record<string, unknown> }): { ref: string; h: number; dx?: number; kind?: string }[] =>
  ((o.props.content as RtDoc | undefined)?.content ?? []).flatMap(b => (b.type === "embed" ? [b.attrs] : []));

/**
 * Contenu dont les repères suivent leurs objets : hauteur remise à celle de l'objet, repère retiré si l'objet a disparu.
 * `heightOf` : hauteur de l'objet, ou undefined s'il n'existe plus. Renvoie le même contenu s'il n'y a rien à changer.
 */
export function syncEmbeds(content: RtDoc, heightOf: (ref: string, kind?: string) => number | undefined): RtDoc {
  let changed = false;
  const blocks = content.content.flatMap((b): RtDoc["content"] => {
    if (b.type !== "embed") return [b];
    const h = heightOf(b.attrs.ref, b.attrs.kind);
    if (h === undefined) { changed = true; return []; }
    if (Math.abs(h - b.attrs.h) < 1e-4) return [b];
    changed = true;
    return [{ ...b, attrs: { ...b.attrs, h: Math.round(h * 1e4) / 1e4 } }];
  });
  if (!changed) return content;
  return { ...content, content: blocks.length ? blocks : plainDoc().content };
}

/** Mise en page complète (toutes les parties), mémorisée par contenu : les parties d'un même texte la partagent. */
const cache = new WeakMap<object, { fonts: FontSet; key: string; layout: TextLayout }>();

export function layoutTextFull(o: SpecObject, fonts: FontSet): TextLayout {
  const st = textBoxStyle(o), k = (st.textSize ?? TEXT_SIZE) / TEXT_SIZE, content = o.props.content as object | undefined;
  const key = `${o.w}|${k}|${st.font ?? ""}|${st.textColor ?? ""}|${textLead(o) ?? ""}|${fontEpoch.n}`;
  const hit = content ? cache.get(content) : undefined;
  if (hit && hit.fonts === fonts && hit.key === key) return hit.layout;
  const l = scaleLayout(layoutRichText(textContent(o), o.w / k, fonts, { embedK: k, ...(st.font ? { family: st.font } : {}), ...(st.textColor ? { color: st.textColor } : {}), ...(textLead(o) ? { lead: textLead(o)! } : {}) }), k);
  if (content) cache.set(content, { fonts, key, layout: l });
  return l;
}

/** Mise en page de la partie de l'objet qui se dessine sur sa page (tout le texte s'il ne continue pas). */
export function layoutTextObject(o: SpecObject, fonts: FontSet): TextLayout {
  const full = layoutTextFull(o, fonts);
  if (!isFlow(o)) return full;
  const br = flowBreakList(o), part = typeof o.props.part === "number" ? o.props.part : 0;
  if (!br.length && !part) return full;
  return sliceLayout(full, part > 0 ? br[part - 1]?.[0] ?? Infinity : 0, br[part]?.[0] ?? Infinity);
}
