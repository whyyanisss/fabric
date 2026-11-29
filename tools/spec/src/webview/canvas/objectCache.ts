import type { SpecDocument, SpecObject, Page } from "../../core/model/types.ts";
import { objectItem } from "../../core/scene/scene.ts";
import { bindFields, fieldValues, flowObjects, hasFields, masterOf } from "../../core/docs/docfields.ts";
import { fontEpoch, type FontSet } from "../../core/text/fonts.ts";
import { itemInner, itemTransform } from "./render.ts";

/**
 * Rendu mémorisé PAR OBJET, en coordonnées LOCALES (origine = coin haut-gauche de l'objet).
 *
 * La clé ne dépend que de ce qui change l'apparence (type, largeur, propriétés, style), jamais de la position :
 * déplacer un objet ne refait ni la mise en page de son texte ni son SVG — seule la translation de son groupe
 * change. Partagé par les pages et les vignettes.
 */
export interface Rendered {
  key: string;
  /** SVG du contenu, en coordonnées locales. */
  inner: string;
  /** Hauteur réelle (texte mis en page). */
  h: number;
  linear: boolean;
}

const MAX = 6000;

export class ObjectCache {
  private readonly memo = new Map<string, Rendered>();
  /**
   * Clé de rendu mémorisée par objet : recalculée seulement si l'objet de propriétés ou de style a été REMPLACÉ
   * (toutes les modifications de SPEC remplacent `props` / `style` au lieu de les muter) ou si la largeur change.
   */
  private readonly keys = new WeakMap<SpecObject, { props: unknown; style: unknown; w: number; h: number; type: string; epoch: number; key: string; hash: number }>();

  private entry(o: SpecObject) {
    let e = this.keys.get(o);
    if (!e || e.props !== o.props || e.style !== o.style || e.w !== o.w || e.h !== o.h || e.type !== o.type || e.epoch !== fontEpoch.n) {
      // La hauteur n'entre dans la clé que pour les formes (celle d'un texte découle de son contenu).
      // Génération des polices dans la clé : un changement de police du document redessine tout (vignettes comprises).
      const key = `${fontEpoch.n}|${o.type}|${o.w}|${o.type === "text" ? "" : o.h}|${JSON.stringify(o.props)}|${JSON.stringify(o.style)}`;
      e = { props: o.props, style: o.style, w: o.w, h: o.h, type: o.type, epoch: fontEpoch.n, key, hash: hash(key) };
      this.keys.set(o, e);
    }
    return e;
  }

  keyOf(o: SpecObject): string {
    return this.entry(o).key;
  }

  /** Rendu local de l'objet, ou null s'il n'est pas dessinable (masqué, type non pris en charge). */
  get(o: SpecObject, fonts: FontSet): Rendered | null {
    if (o.hidden) return null;
    const key = this.keyOf(o);
    let r = this.memo.get(key);
    if (!r) {
      const it = objectItem({ ...o, x: 0, y: 0 }, fonts);
      if (!it) return null;
      r = { key, inner: itemInner(it), h: it.h, linear: it.linear };
      if (this.memo.size >= MAX) this.memo.delete(this.memo.keys().next().value!);
      this.memo.set(key, r);
    }
    return r;
  }

  /** SVG complet d'une page (vignettes) : chaque objet translaté à sa position. */
  pageSvg(doc: SpecDocument, page: Page, fonts: FontSet): string {
    let s = "";
    const v = fieldValues(doc).get(page.id) ?? {};
    const draw = (o: SpecObject | undefined) => {
      const r = o ? this.get(o, fonts) : null;
      if (r) s += `<g transform="${itemTransform({ ...o!, h: r.h })}">${r.inner}</g>`;
    };
    const bound = (id: string) => { const o0 = doc.objects[id]; return o0 && hasFields(o0) ? bindFields(o0, v) : o0; };
    for (const id of masterOf(doc, page)?.order ?? []) draw(bound(id));
    for (const o of flowObjects(doc, page)) draw(o);
    for (const id of page.order) draw(bound(id));
    return s;
  }

  /** Signature d'une page pour les vignettes : ordre, positions et clés de rendu. */
  pageSignature(doc: SpecDocument, page: Page): string {
    let s = `${page.size.w}x${page.size.h}|${page.master ?? ""}`;
    const master = masterOf(doc, page);
    // Champs : la vignette change avec le numéro de page, le nombre de pages, la section…
    if (master || page.order.some(id => doc.objects[id] && hasFields(doc.objects[id]!))) s += JSON.stringify(fieldValues(doc).get(page.id));
    for (const id of [...(master?.order ?? []), ...page.order]) {
      const o = doc.objects[id];
      if (o) s += `|${id}@${o.x},${o.y},${o.rot},${o.hidden ? 1 : 0}:${this.entry(o).hash}`;
    }
    for (const o of flowObjects(doc, page)) s += `|${o.id}@${o.x},${o.y}:${hash(this.keyOf(o))}`;
    return s;
  }

  clear(): void {
    this.memo.clear();
  }
}

/** Empreinte rapide (FNV-1a 32 bits) : suffit à détecter un changement de rendu dans une signature. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
