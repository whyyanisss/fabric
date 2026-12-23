import { scaleScene } from "./scaleScene.ts";
import { scaleLayout } from "../text/layout.ts";
import { textScale } from "../text/styles.ts";
import { timingScene } from "../timing/timing.ts";
import { asmPipeScene } from "../asmpipe/asmpipe.ts";
import { fileTreeScene } from "../filetree/filetree.ts";
import { bitfieldScene } from "../bitfield/bitfield.ts";
import { plotScene } from "../plot/plot.ts";
import type { Page, SpecDocument, SpecObject } from "../model/types.ts";
import { layoutRichText, mathPaths, type FontSet, type TextFragment } from "../text/index.ts";
import { labelFrame, shapePaths, shapeProps, shapeStyle, type ScenePath } from "../shapes/shapes.ts";
import { aabb, type Box } from "../geometry/geometry.ts";
import { blockScene } from "../blocks/blocks.ts";
import { connectorScene } from "../connectors/connectors.ts";
import { stateScene } from "../fsm/fsm.ts";
import { tableScene } from "../tables/tables.ts";
import { codeScene } from "../code/code.ts";
import { mathScene } from "../math/math.ts";
import { imageProps, wholeImage, type SceneImage } from "../images/image.ts";
import { erasedPaths } from "../images/pdfPage.ts";
import { bindFields, captionScene, fieldValues, flowObjects, hasFields, masterOf, tocScene, type Values } from "../docs/docfields.ts";

/**
 * Modèle → liste d'affichage (« scène »).
 *
 * C'est le point de passage UNIQUE de tous les rendus : l'écran (SVG) et le PDF — plus tard le SVG et le PNG
 * exportés — consomment cette liste. Aucun rendu ne relit le modèle : un export ne peut pas diverger de l'écran.
 * Les éléments d'interface (sélection, poignées, grille) n'en font jamais partie.
 *
 * Chaque élément est décrit dans SON repère (mm, origine = coin haut-gauche de l'objet) et porte sa position et sa
 * rotation (degrés, sens horaire, autour du centre de la boîte) : chaque rendu applique la même transformation.
 */

export interface SceneItem {
  kind: "text" | "shape" | "block" | "connector" | "state" | "table" | "instance" | "code" | "math" | "caption" | "toc" | "image" | "timing" | "bitfield" | "asmpipe" | "filetree" | "plot";
  id: string;
  x: number;
  y: number;
  w: number;
  /** Hauteur réelle (texte mis en page) ou hauteur de la forme. */
  h: number;
  rot: number;
  /** Tracés, dessinés avant le texte. */
  paths: ScenePath[];
  fragments: TextFragment[];
  /** Les traits fins se sélectionnent le long de leur tracé, pas dans leur boîte. */
  linear: boolean;
  /** Images (J15), dessinées avant les tracés : chaque sortie lit elle-même les octets de la ressource. */
  images?: SceneImage[];
}

export { TEXT_SIZE, layoutTextObject, textBoxStyle, textContent, type TextBoxStyle } from "../text/textobject.ts";
import { TEXT_SIZE, layoutTextObject } from "../text/textobject.ts";

const rectD = (x: number, y: number, w: number, h: number) => `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;

/** Mise en page de l'étiquette d'une forme, dans le repère de la forme (null : pas d'étiquette). */
export function layoutLabel(o: SpecObject, fonts: FontSet): { fragments: TextFragment[]; paths: ScenePath[]; height: number; frame: NonNullable<ReturnType<typeof labelFrame>> } | null {
  const label = shapeProps(o).label, frame = labelFrame(o);
  if (!label || !frame) return null;
  // Taille du texte (`style.textScale`) : mis en page sur une largeur réduite d'autant, puis agrandi.
  const k = textScale(o);
  const l = scaleLayout(layoutRichText(label, frame.w / k, fonts, { color: shapeStyle(o).textColor ?? undefined, align: frame.align, embedK: k }), k);
  const dy = frame.valign === "middle" ? frame.y + (frame.h - l.height) / 2 : frame.y;
  return {
    fragments: l.fragments.map(f => ({ ...f, x: f.x + frame.x, y: f.y + dy })),
    paths: [...l.rects.map(r => ({ d: rectD(r.x + frame.x, r.y + dy, r.w, r.h), fill: r.fill, fillOpacity: 1, stroke: r.stroke ?? null, width: r.strokeWidth ?? 0.2, dash: null, cap: "butt" as const, opacity: 1 })), ...mathPaths(l, frame.x, dy)],
    height: l.height,
    frame
  };
}

/** Élément de scène d'un objet (null : masqué ou type non encore pris en charge). */
export function objectItem(o: SpecObject, fonts: FontSet): SceneItem | null {
  if (o.hidden) return null;
  if (o.type === "text") {
    const l = layoutTextObject(o, fonts);
    return {
      kind: "text", id: o.id, x: o.x, y: o.y, w: o.w, h: l.height, rot: o.rot, linear: false,
      fragments: l.fragments,
      paths: [...l.rects.map(r => ({ d: rectD(r.x, r.y, r.w, r.h), fill: r.fill, fillOpacity: 1, stroke: r.stroke ?? null, width: r.strokeWidth ?? 0.2, dash: null, cap: "butt" as const, opacity: 1 })), ...mathPaths(l)]
    };
  }
  if (o.type === "shape") {
    const label = layoutLabel(o, fonts);
    const k = shapeProps(o).shape;
    return {
      kind: "shape", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot,
      linear: k === "line" || k === "separator",
      paths: [...shapePaths(o), ...(label?.paths ?? [])],
      fragments: label?.fragments ?? []
    };
  }
  if (o.type === "block") {
    const b = blockScene(o, fonts);
    return { kind: "block", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, linear: false, paths: b.paths, fragments: b.fragments };
  }
  if (o.type === "caption" || o.type === "toc") {
    const c = o.type === "caption" ? captionScene(o, fonts) : tocScene(o, fonts);
    return { kind: o.type, id: o.id, x: o.x, y: o.y, w: o.w, h: c.height, rot: o.rot, linear: false, paths: c.paths, fragments: c.fragments };
  }
  if (o.type === "timing") {
    const t = scaleScene(timingScene(o, fonts), textScale(o));
    return { kind: "timing", id: o.id, x: o.x, y: o.y, w: o.w, h: t.height, rot: o.rot, linear: false, paths: t.paths, fragments: t.fragments };
  }
  if (o.type === "asmpipe") {
    const t = scaleScene(asmPipeScene(o, fonts), textScale(o));
    return { kind: "asmpipe", id: o.id, x: o.x, y: o.y, w: o.w, h: t.height, rot: o.rot, linear: false, paths: t.paths, fragments: t.fragments };
  }
  if (o.type === "plot") {
    const t = plotScene(o, fonts);
    return { kind: "plot", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, linear: false, paths: t.paths, fragments: t.fragments };
  }
  if (o.type === "filetree") {
    const t = scaleScene(fileTreeScene(o, fonts), textScale(o));
    return { kind: "filetree", id: o.id, x: o.x, y: o.y, w: o.w, h: t.height, rot: o.rot, linear: false, paths: t.paths, fragments: t.fragments };
  }
  if (o.type === "bitfield") {
    const t = bitfieldScene(o, fonts);
    return { kind: "bitfield", id: o.id, x: o.x, y: o.y, w: o.w, h: t.height, rot: o.rot, linear: false, paths: t.paths, fragments: t.fragments };
  }
  if (o.type === "image") {
    const p = imageProps(o);
    return { kind: "image", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, linear: false, paths: erasedPaths(p.erased, o.w, o.h, wholeImage({ asset: p.asset, x: 0, y: 0, w: o.w, h: o.h, opacity: 1, ...(p.crop ? { crop: p.crop } : {}) })), fragments: [], images: [{ asset: p.asset, x: 0, y: 0, w: o.w, h: o.h, opacity: p.opacity ?? 1, ...(p.crop ? { crop: p.crop } : {}), ...(p.pdf ? { pdf: p.pdf } : {}) }] };
  }
  if (o.type === "code") {
    const c = codeScene(o, fonts);
    return { kind: "code", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, linear: false, paths: c.paths, fragments: c.fragments };
  }
  if (o.type === "math") {
    // Formule : tracés enregistrés à la saisie (MathJax n'est pas nécessaire pour dessiner).
    return { kind: "math", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, linear: false, paths: mathScene(o), fragments: [] };
  }
  if (o.type === "instance") {
    // Composant composite : chaque objet est dessiné par son propre moteur, puis placé dans le repère de l'instance.
    const paths: ScenePath[] = [], fragments: TextFragment[] = [];
    for (const child of (o.props.objects as SpecObject[] | undefined) ?? []) {
      // Taille du texte du composant : elle s'ajoute à celle de chacun de ses objets.
      const k = textScale(o);
      const it = objectItem(k === 1 ? child : { ...child, style: { ...child.style, textScale: textScale(child) * k, ...(child.type === "text" ? { textSize: ((child.style.textSize as number | null) ?? TEXT_SIZE) * k } : {}) } }, fonts);
      if (!it) continue;
      const m = (u: number, v: number) => toPage(it, u, v);
      for (const p of it.paths) paths.push({ ...p, d: mapPath(p.d, m) });
      // Texte : position transformée (un texte tourné à l'intérieur d'un composant garde une ligne de base horizontale).
      for (const f of it.fragments) { const q = m(f.x, f.y); fragments.push({ ...f, x: q.x, y: q.y }); }
    }
    return { kind: "instance", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, linear: false, paths, fragments };
  }
  if (o.type === "table") {
    const t = tableScene(o, fonts);
    return { kind: "table", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, linear: false, paths: t.paths, fragments: t.fragments };
  }
  if (o.type === "state") {
    const s = stateScene(o, fonts);
    return { kind: "state", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: 0, linear: false, paths: s.paths, fragments: s.fragments };
  }
  if (o.type === "connector") {
    // Tracé enregistré dans l'objet (recalculé à chaque modification) : la scène ne dépend que de lui.
    const c = connectorScene(o, fonts);
    return { kind: "connector", id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, rot: 0, linear: true, paths: c.paths, fragments: c.fragments };
  }
  return null;
}

/**
 * Transforme chaque point d'un chemin M/L/C/Z (coordonnées absolues, seules produites par SPEC). Une transformation
 * affine (translation, rotation) est exacte, y compris pour les arcs approchés par des courbes de Bézier.
 */
export function mapPath(d: string, m: (x: number, y: number) => { x: number; y: number }): string {
  const nums = (s: string) => (s.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
  return d.replace(/([MLC])([^MLCZ]*)/g, (_, cmd: string, args: string) => {
    const v = nums(args), out: string[] = [];
    for (let i = 0; i + 1 < v.length; i += 2) { const q = m(v[i]!, v[i + 1]!); out.push(`${+q.x.toFixed(3)} ${+q.y.toFixed(3)}`); }
    return cmd + out.join(" ");
  });
}

/** Scène d'une page, dans l'ordre d'empilement. Les objets masqués et les types non pris en charge sont ignorés. */
export function pageScene(doc: SpecDocument, page: Page, fonts: FontSet, values?: Map<string, Values>): SceneItem[] {
  const items: SceneItem[] = [];
  // Champs ({{page}}, {{section}}…) remplacés pour CETTE page ; la page modèle est dessinée dessous.
  const vals = values ?? fieldValues(doc), v = vals.get(page.id) ?? {};
  const master = masterOf(doc, page);
  for (const id of master?.order ?? []) {
    const o = doc.objects[id];
    const it = o ? objectItem(hasFields(o) ? bindFields(o, v) : o, fonts) : null;
    if (it) items.push(it);
  }
  // Suites des tableaux des pages précédentes (J12), sous les objets de la page.
  for (const o of flowObjects(doc, page)) { const it = objectItem(hasFields(o) ? bindFields(o, v) : o, fonts); if (it) items.push(it); }
  for (const id of page.order) {
    const o = doc.objects[id];
    const it = o ? objectItem(hasFields(o) ? bindFields(o, v) : o, fonts) : null;
    if (it) items.push(it);
  }
  return items;
}

/** Boîte englobante d'un objet dans la page (rotation comprise) : sélection au lasso, guides, débordement. */
export const objectBounds = (o: SpecObject): Box => aabb({ x: o.x, y: o.y, w: o.w, h: o.h }, o.rot);

/**
 * Transformation d'un point local (mm) vers la page (mm) : rotation autour du centre de la boîte, puis translation.
 * Utilisée par l'export PDF et les tests ; l'écran applique l'équivalent SVG `translate(x y) rotate(rot cx cy)`.
 */
export function toPage(it: { x: number; y: number; w: number; h: number; rot: number }, u: number, v: number): { x: number; y: number } {
  const a = (it.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const du = u - it.w / 2, dv = v - it.h / 2;
  return { x: it.x + it.w / 2 + du * c - dv * s, y: it.y + it.h / 2 + du * s + dv * c };
}
