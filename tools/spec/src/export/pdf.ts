import { textScale } from "../core/text/styles.ts";
import {
  PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, rgb, type PDFRef, LineCapStyle, pushGraphicsState, popGraphicsState, concatTransformationMatrix, rectangle, clip, endPath,
  type PDFFont, type PDFPage, type PDFImage, type PDFEmbeddedPage
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { PDF_MIME, type PdfRef } from "../core/images/pdfPage.ts";
import { missingImagePaths, wholeImage } from "../core/images/image.ts";
import type { Page, SpecDocument } from "../core/model/types.ts";
import { pageScene, toPage, type SceneItem } from "../core/scene/scene.ts";
import { TOC_LINE, contentPages, fieldValues, tocTargets } from "../core/docs/docfields.ts";
import { FONT_FEATURES, FONT_KEYS, fontkitMetrics, type FontKey, type FontSet } from "../core/text/fonts.ts";

/**
 * Export PDF : un véritable moteur de rendu, pas une capture. Il consomme la même scène que l'écran.
 * - pages aux dimensions exactes (mm → pt) ;
 * - texte réel, polices embarquées en sous-ensemble → sélectionnable et cherchable (table ToUnicode) ;
 * - mêmes avances de glyphes que le moteur de mise en page (crénage et ligatures désactivés) ;
 * - formes vectorielles : exactement les chemins de la scène (M/L/C/Z), mêmes épaisseurs et motifs de trait ;
 * - chaque élément est dessiné dans son repère, sous une matrice qui reproduit la translation et la rotation de
 *   l'écran (`toPage`).
 * Sans dépendance à VS Code : utilisable dans l'hôte, les tests et des scripts.
 */

export const MM_PT = 72 / 25.4;

export interface PdfOptions {
  /** Pages à garder (1 = première) ; absent : toutes. La numérotation reste celle du document entier. */
  pages?: number[];
  /** Date fixe pour un fichier reproductible (tests). */
  date?: Date;
  /** Octets d'une ressource image (null : introuvable, cadre barré). */
  asset?: (id: string) => { bytes: Uint8Array; mime: string } | null;
  /** Image SVG → PNG (pdf-lib n'incorpore que PNG et JPEG). Sans elle, une image SVG est un cadre barré. */
  rasterizeSvg?: (svg: string, wMm: number, hMm: number) => Promise<Uint8Array>;
}

/** Met bout à bout des PDF (le cahier d'un dossier) : pages dans l'ordre, un signet par document si `titles` est donné. */
export async function mergePdfs(parts: Uint8Array[], titles: string[] = []): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const marks: { title: string; page: PDFRef }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const src = await PDFDocument.load(parts[i]!);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach(p => out.addPage(p));
    if (titles[i] && pages[0]) marks.push({ title: titles[i]!, page: out.getPages().find(p => p === pages[0])!.ref });
  }
  if (marks.length) {
    const ctx = out.context, root = ctx.nextRef(), refs = marks.map(() => ctx.nextRef());
    marks.forEach((m, i) => ctx.assign(refs[i]!, ctx.obj({
      Title: PDFHexString.fromText(m.title), Parent: root,
      Dest: [m.page, PDFName.of("Fit")],
      ...(i > 0 ? { Prev: refs[i - 1]! } : {}), ...(i < marks.length - 1 ? { Next: refs[i + 1]! } : {})
    })));
    ctx.assign(root, ctx.obj({ Type: "Outlines", First: refs[0]!, Last: refs[refs.length - 1]!, Count: marks.length }));
    out.catalog.set(PDFName.of("Outlines"), root);
  }
  out.setProducer("SPEC (pdf-lib)");
  return out.save();
}

export async function exportPdf(doc: SpecDocument, fontBytes: Record<FontKey, Uint8Array>, opts: PdfOptions = {}): Promise<Uint8Array> {
  const metrics = {} as FontSet;
  for (const k of FONT_KEYS) metrics[k] = fontkitMetrics(fontkit.create(fontBytes[k]) as never);

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const date = opts.date ?? new Date();
  pdf.setTitle(doc.meta.title || "Document SPEC", { showInWindowTitleBar: true });
  if (doc.meta.author) pdf.setAuthor(doc.meta.author);
  pdf.setCreator("SPEC — Technical Visual Documentation Editor");
  pdf.setProducer("SPEC (pdf-lib)");
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  pdf.setLanguage("fr-FR");

  // Polices embarquées à la demande : seules celles réellement utilisées entrent dans le fichier.
  // Un même fichier peut servir plusieurs clés (police choisie sans demi-gras : 600 → 700) : incorporé une fois.
  const embedded = new Map<Uint8Array, Promise<PDFFont>>();
  const font = (k: FontKey): Promise<PDFFont> => {
    const b = fontBytes[k];
    let f = embedded.get(b);
    if (!f) {
      // OpenType CFF (« OTTO ») : sous-ensemble non fiable dans pdf-lib, police incorporée entière.
      const cff = b[0] === 0x4f && b[1] === 0x54 && b[2] === 0x54 && b[3] === 0x4f;
      f = pdf.embedFont(b, { subset: !cff, features: { ...FONT_FEATURES } });
      embedded.set(b, f);
    }
    return f;
  };

  // Images incorporées une fois par ressource (une même image peut servir sur plusieurs pages).
  const images = new Map<string, Promise<PDFImage | null>>();
  const image = (id: string, wMm: number, hMm: number): Promise<PDFImage | null> => {
    let im = images.get(id);
    if (!im) {
      im = (async () => {
        const a = opts.asset?.(id);
        if (!a) return null;
        if (a.mime === "image/png") return pdf.embedPng(a.bytes);
        if (a.mime === "image/jpeg") return pdf.embedJpg(a.bytes);
        if (a.mime === "image/svg+xml" && opts.rasterizeSvg) return pdf.embedPng(await opts.rasterizeSvg(new TextDecoder().decode(a.bytes), wMm, hMm));
        return null;
      })().catch(() => null);
      images.set(id, im);
    }
    return im;
  };

  // Pages de PDF reprises : les originales, en vectoriel ; à défaut (PDF chiffré, page annotée), leur image.
  const originals = new Map<string, Promise<Map<number, Original>>>();
  const original = async (ref: PdfRef): Promise<Original | null> => {
    let o = originals.get(ref.asset);
    if (!o) {
      const wanted = new Set(Object.values(doc.objects).map(x => x.props.pdf as PdfRef | undefined).filter(r => r?.asset === ref.asset).map(r => r!.page));
      const a = opts.asset?.(ref.asset);
      o = a?.mime === PDF_MIME ? embedOriginals(pdf, a.bytes, [...wanted]).catch(() => new Map()) : Promise.resolve(new Map());
      originals.set(ref.asset, o);
    }
    return (await o).get(ref.page) ?? null;
  };

  // Pages du document seulement : les pages modèles sont dessinées sous chaque page qui les utilise.
  const values = fieldValues(doc), kept = new Map<string, PDFPage>();
  for (const [i, page] of contentPages(doc).entries()) {
    if (opts.pages && !opts.pages.includes(i + 1)) continue;
    const p: PDFPage = pdf.addPage([page.size.w * MM_PT, page.size.h * MM_PT]);
    kept.set(page.id, p);
    for (const item of pageScene(doc, page, metrics, values)) await drawItem(p, page.size.h, item, font, image, original);
  }
  addOutline(pdf, doc, kept);
  addTocLinks(pdf, doc, kept);
  return pdf.save();
}

/**
 * Liens du sommaire (J12) : chaque ligne d'un sommaire ou d'une liste des figures / tableaux mène, au clic, à la page
 * et à la hauteur de son titre ou de sa légende. Zones de lien invisibles (sans bordure), posées sur les lignes.
 */
function addTocLinks(pdf: PDFDocument, doc: SpecDocument, kept: Map<string, PDFPage>): void {
  const ctx = pdf.context, content = contentPages(doc);
  for (const pg of content) {
    const from = kept.get(pg.id);
    if (!from) continue;
    for (const id of pg.order) {
      const o = doc.objects[id];
      if (!o || o.type !== "toc" || o.hidden || o.rot !== 0) continue;
      const targets = tocTargets(doc, o), H = pg.size.h;
      targets.forEach((t, k) => {
        const dest = content[t.page - 1], target = dest && kept.get(dest.id);
        if (!dest || !target) return;
        const line = TOC_LINE * textScale(o), top = o.y + k * line;
        const annot = ctx.obj({
          Type: "Annot", Subtype: "Link", Border: [0, 0, 0],
          Rect: [o.x * MM_PT, (H - top - line) * MM_PT, (o.x + o.w) * MM_PT, (H - top) * MM_PT].map(v => Math.round(v * 100) / 100),
          Dest: [target.ref, PDFName.of("XYZ"), PDFNull, PDFNumber.of(Math.round((dest.size.h - Math.max(0, t.y - 4)) * MM_PT)), PDFNull]
        });
        from.node.addAnnot(ctx.register(annot));
      });
    }
  }
}

/** Titres de niveau 1 et 2 des zones de texte d'une page, de haut en bas : signets du PDF. */
export function pageHeadings(doc: SpecDocument, page: Page): { title: string; y: number }[] {
  const out: { title: string; y: number }[] = [];
  for (const id of page.order) {
    const o = doc.objects[id];
    if (!o || o.hidden || o.type !== "text") continue;
    const content = (o.props.content as { content?: { type: string; attrs?: { level?: number }; content?: { text?: string }[] }[] } | undefined)?.content ?? [];
    let dy = 0;
    for (const b of content) {
      if (b.type === "heading" && (b.attrs?.level ?? 1) <= 2) {
        const title = (b.content ?? []).map(t => t.text ?? "").join("").trim();
        if (title) out.push({ title, y: o.y + dy });
      }
      dy += 6; // position approchée dans la zone (le signet amène au voisinage du titre)
    }
  }
  return out.sort((a, b) => a.y - b.y);
}

/**
 * Signets (conception §2.9) : un par page (son nom), et dessous les titres de niveau 1 et 2 de la page.
 * Le lecteur PDF ouvre le panneau des signets.
 */
function addOutline(pdf: PDFDocument, doc: SpecDocument, kept: Map<string, PDFPage>): void {
  const ctx = pdf.context;
  const root = ctx.nextRef();
  type Node = { ref: PDFRef; title: string; page: PDFPage; top: number; kids: Node[] };
  const nodes: Node[] = contentPages(doc).map((pg, i) => ({ pg, i, p: kept.get(pg.id) })).flatMap(({ pg, i, p }) => (!p ? [] : [{
    ref: ctx.nextRef(), title: pg.name || `Page ${i + 1}`, page: p, top: pg.size.h * MM_PT,
    kids: pageHeadings(doc, pg).map(h => ({ ref: ctx.nextRef(), title: h.title, page: p, top: (pg.size.h - h.y) * MM_PT, kids: [] }))
  }]));
  const write = (list: Node[], parent: PDFRef) => {
    list.forEach((n, i) => {
      const dest = ctx.obj([n.page.ref, PDFName.of("XYZ"), PDFNull, PDFNumber.of(Math.round(n.top)), PDFNull]);
      const d = ctx.obj({ Title: PDFHexString.fromText(n.title), Parent: parent, Dest: dest });
      if (i > 0) d.set(PDFName.of("Prev"), list[i - 1]!.ref);
      if (i < list.length - 1) d.set(PDFName.of("Next"), list[i + 1]!.ref);
      if (n.kids.length) {
        d.set(PDFName.of("First"), n.kids[0]!.ref);
        d.set(PDFName.of("Last"), n.kids[n.kids.length - 1]!.ref);
        d.set(PDFName.of("Count"), PDFNumber.of(n.kids.length));
        write(n.kids, n.ref);
      }
      ctx.assign(n.ref, d);
    });
  };
  write(nodes, root);
  ctx.assign(root, ctx.obj({ Type: "Outlines", First: nodes[0]!.ref, Last: nodes[nodes.length - 1]!.ref, Count: nodes.length }));
  pdf.catalog.set(PDFName.of("Outlines"), root);
  pdf.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}

/**
 * Matrice (a b c d e f) qui envoie l'espace de dessin de l'élément — origine en son coin haut-gauche, axe y vers
 * le HAUT, unités pt — sur la page PDF. Calculée à partir de `toPage` en trois points : aucune erreur de signe
 * possible entre les conventions SVG (y vers le bas) et PDF (y vers le haut).
 */
export function itemMatrix(it: SceneItem, pageH: number): [number, number, number, number, number, number] {
  const F = (s: number, t: number) => {
    const q = toPage(it, s / MM_PT, -t / MM_PT);
    return [q.x * MM_PT, (pageH - q.y) * MM_PT] as const;
  };
  const [ox, oy] = F(0, 0), [ax, ay] = F(1, 0), [bx, by] = F(0, 1);
  return [ax - ox, ay - oy, bx - ox, by - oy, ox, oy];
}

interface Original { page: PDFEmbeddedPage; w: number; h: number; rot: number }

/** Pages d'un PDF incorporées telles quelles, ensemble (polices partagées). Absentes : celles que cela changerait. */
async function embedOriginals(pdf: PDFDocument, bytes: Uint8Array, pages: number[]): Promise<Map<number, Original>> {
  const src = await PDFDocument.load(bytes), out = new Map<number, Original>();
  // Calques masqués : ils réapparaîtraient.
  const layers = src.catalog.lookupMaybe(PDFName.of("OCProperties"), PDFDict)?.lookupMaybe(PDFName.of("D"), PDFDict);
  if ((layers?.lookupMaybe(PDFName.of("OFF"), PDFArray)?.size() ?? 0) > 0 || layers?.has(PDFName.of("BaseState"))) return out;
  const kept = pages.filter(n => {
    const p = src.getPages()[n - 1];
    if (!p?.node.Contents()) return false;
    // Une page incorporée perd ses annotations (surlignages, champs) ; les liens, eux, ne se voient pas.
    const notes = p.node.Annots();
    for (let i = 0; i < (notes?.size() ?? 0); i++) if (notes!.lookupMaybe(i, PDFDict)?.lookupMaybe(PDFName.of("Subtype"), PDFName) !== PDFName.of("Link")) return false;
    return true;
  });
  const boxes = kept.map(n => {
    const p = src.getPages()[n - 1]!, c = p.getCropBox(), m = p.getMediaBox();
    return { left: Math.max(c.x, m.x), bottom: Math.max(c.y, m.y), right: Math.min(c.x + c.width, m.x + m.width), top: Math.min(c.y + c.height, m.y + m.height) };
  });
  const done = kept.length ? await pdf.embedPages(kept.map(n => src.getPages()[n - 1]!), boxes) : [];
  kept.forEach((n, i) => out.set(n, { page: done[i]!, w: boxes[i]!.right - boxes[i]!.left, h: boxes[i]!.top - boxes[i]!.bottom, rot: ((src.getPages()[n - 1]!.getRotation().angle % 360) + 360) % 360 }));
  return out;
}

/** Page d'origine dans le rectangle `f` (mm), tournée comme elle s'affiche (/Rotate, sens horaire). */
function drawOriginal(p: PDFPage, o: Original, f: { x: number; y: number; w: number; h: number }, opacity: number): void {
  const X = f.x * MM_PT, Y = -(f.y + f.h) * MM_PT, W = f.w * MM_PT, H = f.h * MM_PT, { w, h } = o;
  const m: [number, number, number, number, number, number] = o.rot === 90 ? [0, -H / w, W / h, 0, X, Y + H] : o.rot === 180 ? [-W / w, 0, 0, -H / h, X + W, Y + H]
    : o.rot === 270 ? [0, H / w, -W / h, 0, X + W, Y] : [W / w, 0, 0, H / h, X, Y];
  p.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m));
  p.drawPage(o.page, { x: 0, y: 0, opacity });
  p.pushOperators(popGraphicsState());
}

async function drawItem(p: PDFPage, pageH: number, it: SceneItem, font: (k: FontKey) => Promise<PDFFont>,
  image: (id: string, w: number, h: number) => Promise<PDFImage | null> = async () => null,
  original: (ref: PdfRef) => Promise<Original | null> = async () => null): Promise<void> {
  p.pushOperators(pushGraphicsState(), concatTransformationMatrix(...itemMatrix(it, pageH)));
  // Repère de l'objet : x vers la droite, y vers le HAUT (en points) ; une image occupe [y, y+h] mm vers le bas.
  for (const im of it.images ?? []) {
    const f = wholeImage(im), page = im.pdf ? await original(im.pdf) : null, img = page ? null : await image(im.asset, f.w, f.h);
    if (page || img) {
      if (im.crop) p.pushOperators(pushGraphicsState(), rectangle(im.x * MM_PT, -(im.y + im.h) * MM_PT, im.w * MM_PT, im.h * MM_PT), clip(), endPath());
      if (page) drawOriginal(p, page, f, im.opacity);
      else if (img) p.drawImage(img, { x: f.x * MM_PT, y: -(f.y + f.h) * MM_PT, width: f.w * MM_PT, height: f.h * MM_PT, opacity: im.opacity });
      if (im.crop) p.pushOperators(popGraphicsState());
    }
    else for (const path of missingImagePaths(im.w, im.h)) p.drawSvgPath(path.d, { x: im.x * MM_PT, y: -im.y * MM_PT, scale: MM_PT, ...(path.fill ? { color: color(path.fill) } : {}), borderColor: color(path.stroke!), borderWidth: path.width });
  }
  for (const path of it.paths) {
    if (path.role === "port") continue; // marqueurs de port : aide à l'écran, pas dans les exports
    const fill = path.fill ? color(path.fill) : undefined;
    const stroke = path.stroke && path.width > 0 ? color(path.stroke) : undefined;
    if (!fill && !stroke) continue;
    // drawSvgPath : (x, y) = origine du chemin, `scale` appliqué par la matrice → épaisseur et tirets en mm.
    p.drawSvgPath(path.d, {
      x: 0, y: 0, scale: MM_PT,
      ...(fill ? { color: fill, opacity: path.fillOpacity * path.opacity } : {}),
      ...(stroke ? {
        borderColor: stroke, borderWidth: path.width, borderOpacity: path.opacity,
        ...(path.dash ? { borderDashArray: path.dash } : {}),
        ...(path.cap === "round" ? { borderLineCap: LineCapStyle.Round } : {})
      } : {})
    });
  }
  for (const f of it.fragments) {
    if (!f.text.trim()) continue;
    p.drawText(f.text, { x: f.x * MM_PT, y: -f.y * MM_PT, size: f.size * MM_PT, font: await font(f.font), color: color(f.color) });
  }
  p.pushOperators(popGraphicsState());
}

function color(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
