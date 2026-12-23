import type { HostMessage } from "../../shared/protocol.ts";
import { fullBox, imageProps } from "../../core/images/image.ts";
import { blockAt, type Erased, type PdfBlock } from "../../core/images/pdfPage.ts";
import { footMargin, inkColors } from "../../core/images/pdfSplit.ts";
import { PAGE_SIZES, deleteObjects, insertPage, newId, type SpecDocument, type SpecObject } from "../../core/model/index.ts";
import { TEXT_SIZE, layoutTextObject, textContent } from "../../core/scene/scene.ts";
import { PT_MM } from "../../core/text/styles.ts";
import { plainDoc, plainText, type RtDoc } from "../../core/text/index.ts";
import { currentPage, edit, flash, fonts, sel, sync, vscode, workspace } from "../app/context.ts";
import { fontSlot, loadFonts, releaseFonts } from "./docFonts.ts";
import { assetUrls } from "./images.ts";
import { openEditor } from "./text.ts";

/**
 * Reprendre un PDF (un sujet de TD…) : chaque paragraphe devient une zone de texte, chaque figure une image, à leur place.
 * Sur une page reprise d'un bloc (documents d'avant) ou un fond verrouillé, double-clic : modifier le texte dessous, ou écrire là.
 */

/** Fabric lit les PDF (posé par desktop/boot.ts) ; l'extension VS Code, non. */
export const hasPdf = () => document.body.dataset.pdf !== undefined;
export const isPdfFile = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

export function requestPdf(): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/pdf,.pdf";
  input.hidden = true;
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.remove();
    if (file) void sendPdf(file);
  });
  input.addEventListener("cancel", () => input.remove());
  document.body.append(input);
  input.click();
}

export async function sendPdf(file: File): Promise<void> {
  if (!isPdfFile(file)) { flash("Ce fichier n'est pas un PDF."); return; }
  vscode.postMessage({ type: "importPdf", name: file.name.replace(/\.pdf$/i, ""), data: new Uint8Array(await file.arrayBuffer()) });
}

type PdfPage = Extract<HostMessage, { type: "pdfPages" }>["pages"][number];

const isBlank = (d: SpecDocument): boolean => d.pages.length === 1 && !d.pages[0]!.order.length && d.pages[0]!.kind === "page";

/**
 * Polices d'un PDF : la principale suit celle du document (qui la prend s'il est vide), comme les listings celle du code ;
 * les autres ont leur emplacement, les plus employées d'abord (3 au plus par document).
 */
function fontsOf(pages: PdfPage[]): { slots: Map<string, string>; fonts: NonNullable<SpecDocument["meta"]["fonts"]> } {
  const count = (of: (b: PdfBlock) => string | undefined) => {
    const use = new Map<string, number>();
    for (const b of pages.flatMap(p => p.texts)) { const f = of(b); if (f) use.set(f, (use.get(f) ?? 0) + b.lines.join("").length); }
    return [...use].sort((a, b) => b[1] - a[1]).map(([f]) => f);
  };
  const [main, ...others] = count(b => b.family), [mono] = count(b => b.mono), slots = new Map<string, string>();
  let d = sync.doc!;
  if (isBlank(d)) d = { ...d, meta: { ...d.meta, fonts: { ...d.meta.fonts, ...(main ? { sans: main } : {}), ...(mono ? { mono } : {}) } } };
  for (const family of others) {
    const s = fontSlot(d, family);
    if (!s) continue;
    slots.set(family, s.slot);
    // L'emplacement est pris : la police suivante ne le réemploie pas.
    d = { ...d, meta: { ...d.meta, fonts: { ...d.meta.fonts, extra: s.extra } }, objects: { ...d.objects, [family]: { type: "text", style: { font: s.slot } } as unknown as SpecObject } };
  }
  return { slots, fonts: d.meta.fonts ?? {} };
}

/** Pages lues par l'hôte : après la page courante, ou à la place d'un document encore vide. */
export async function onPdfPages(m: Extract<HostMessage, { type: "pdfPages" }>): Promise<void> {
  if (!sync.doc || !sync.editable || !m.pages.length || !fonts) return;
  for (const p of m.pages) if (p.asset) assetUrls.set(p.asset.path, p.dataUrl);
  const { slots, fonts: own } = fontsOf(m.pages), here = currentPage()?.id;
  let first = "";
  try {
    await loadFonts(own);
    if (!sync.doc || !sync.editable) return;
    edit(d => {
      const blank = isBlank(d) ? d.pages[0]! : null;
      let at = blank ? 1 : d.pages.findIndex(p => p.id === here) + 1 || d.pages.length;
      if (m.source) d.assets[m.source.id] = m.source;
      if (Object.keys(own).length) d.meta.fonts = own;
      m.pages.forEach((p, i) => {
        const wide = p.w > p.h, near = (a: number, b: number) => Math.abs(a - b) < 1;
        const named = (["A4", "A3", "A5", "Letter"] as const).find(k => near(PAGE_SIZES[k].w, Math.min(p.w, p.h)) && near(PAGE_SIZES[k].h, Math.max(p.w, p.h)));
        const page = insertPage(d, at++, { format: named ?? "custom", orientation: wide ? "landscape" : "portrait", size: { w: p.w, h: p.h }, margins: [15, 15, footMargin([...p.texts.map(b => ({ ...b, line: b.lines.length === 1 })), ...p.figures.filter(f => !f.frame).map(f => ({ ...f, line: f.h < 1.5 }))], p.h), 15] }, m.pages.length > 1 ? `${m.name} – ${i + 1}` : m.name);
        if (p.asset) d.assets[p.asset.id] = p.asset;
        for (const o of [...figuresOf(p, page.id, m.source?.id, i + 1, page.size), ...p.texts.map(b => textOf(b, page.id, b.ink, slots.get(b.family), { x: 0, y: 0, w: page.size.w }, page.size.w / p.w))]) {
          d.objects[o.id] = o;
          page.order.push(o.id);
        }
        first ||= page.id;
      });
      if (blank) d.pages.splice(d.pages.indexOf(blank), 1);
    }, true);
  } finally { releaseFonts(); }
  requestAnimationFrame(() => workspace.scrollToPage(first));
}

const frac = (v: number) => Math.round(v * 1e6) / 1e6;

/** Figures d'une page : des images recadrées, sans les textes qui sont devenus des objets. */
function figuresOf(p: PdfPage, page: string, source: string | undefined, n: number, size: { w: number; h: number }): SpecObject[] {
  if (!p.asset || !source) return [];
  const part = (b: { x: number; y: number; w: number; h: number }) => ({ x: frac(b.x / p.w), y: frac(b.y / p.h), w: frac(b.w / p.w), h: frac(b.h / p.h) });
  return p.figures.map(f => {
    const crop = part(f);
    crop.w = Math.min(crop.w, frac(1 - crop.x));
    crop.h = Math.min(crop.h, frac(1 - crop.y));
    const erased: Erased[] = [...f.texts.flatMap(i => p.texts[i]!.erase.map(e => ({ ...part(e), fill: p.texts[i]!.paper }))), ...f.over.map(i => ({ ...part(p.figures[i]!), fill: p.paper }))];
    return {
      id: newId("o"), page, type: "image", x: crop.x * size.w, y: crop.y * size.h, w: crop.w * size.w, h: crop.h * size.h, rot: 0, locked: f.frame, hidden: false, group: null,
      props: { asset: p.asset!.id, crop, pdf: { asset: source, page: n }, ...(erased.length ? { erased } : {}) }, style: {}
    };
  });
}

/* ---------- Modifier le texte ---------- */

/** Paragraphes d'une page de PDF, en mm du PDF, et largeur de celle-ci. */
interface PageText { blocks: PdfBlock[]; w: number }
const texts = new Map<string, PageText>(), waiting = new Map<string, ((t: PageText | null) => void)[]>();
const keyOf = (path: string, page: number) => `${path}#${page}`;

export function onPdfText(m: Extract<HostMessage, { type: "pdfText" }>): void {
  const k = keyOf(m.path, m.page);
  if (m.text) texts.set(k, m.text);
  for (const f of waiting.get(k) ?? []) f(m.text);
  waiting.delete(k);
}

function textOfPage(path: string, page: number): Promise<PageText | null> {
  const k = keyOf(path, page), known = texts.get(k);
  if (known) return Promise.resolve(known);
  return new Promise(res => {
    const list = waiting.get(k);
    if (list) { list.push(res); return; }
    waiting.set(k, [res]);
    vscode.postMessage({ type: "pdfText", path, page });
  });
}

/** Couleurs du papier et de l'encre d'un paragraphe, lues dans l'image de la page. */
async function colorsAt(url: string | null | undefined, b: PdfBlock, W: number, H: number): Promise<{ paper: string; ink: string }> {
  const plain = { paper: "#FFFFFF", ink: "#000000" };
  if (!url) return plain;
  const im = new Image();
  im.src = url;
  try { await im.decode(); } catch { return plain; }
  const kx = im.naturalWidth / W, ky = im.naturalHeight / H, c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(b.w * kx));
  c.height = Math.max(1, Math.round(b.h * ky));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(im, -b.x * kx, -b.y * ky);
  return inkColors(g.getImageData(0, 0, c.width, c.height).data, c.width, 0, 0, c.width, c.height);
}

/** Contenu comparable (texte et marques), sans les attributs que l'éditeur ajoute. */
const signature = (d: RtDoc) => JSON.stringify(d.content.map(b => ((b as { content?: { type: string; text?: string; marks?: { type: string }[] }[] }).content ?? []).map(n => [n.text ?? n.type, (n.marks ?? []).map(k => k.type).sort()])));

let busy = false;

/** Double-clic : vrai s'il visait une page de PDF (et rien au-dessus). */
export function pdfDoubleClick(under: Element, clientX: number, clientY: number): boolean {
  const o = sync.doc?.objects[under.closest?.("svg.page g.obj.image")?.getAttribute("data-id") ?? ""];
  if (!o || !hasPdf() || !sync.editable || !o.locked || !imageProps(o).pdf) return false;
  const at = workspace.pageAt(clientX, clientY);
  if (at?.pageId === o.page && !busy) {
    busy = true;
    void editAt(o.id, at.x, at.y).catch(e => { console.error("[spec] pdf", e); flash("Texte du PDF illisible."); }).finally(() => { busy = false; releaseFonts(); });
  }
  return true;
}

async function editAt(id: string, x: number, y: number): Promise<void> {
  const doc = sync.doc!, o = doc.objects[id]!, p = imageProps(o), source = doc.assets[p.pdf!.asset];
  if (!source || !fonts) return;
  const text = await textOfPage(source.path, p.pdf!.page);
  if (!text) return; // l'hôte a dit pourquoi
  // Repère du PDF : la page entière, où qu'elle soit posée et à quelque taille que ce soit.
  const full = fullBox(o), k = full.w / text.w;
  const gone = (b: PdfBlock) => (p.erased ?? []).some(e => { const s = b.erase[0]!; return Math.abs(e.x * full.w / k - s.x) < 0.05 && Math.abs(e.y * full.h / k - s.y) < 0.05; });
  const found = blockAt(text.blocks, (x - full.x) / k, (y - full.y) / k);
  if (found && !gone(found)) await editBlock(id, found, full, k); else await writeAt(o, x, y, text.blocks, full.y, k);
}

async function slotOf(family: string): Promise<ReturnType<typeof fontSlot>> {
  const d = sync.doc!, slot = family ? fontSlot(d, family) : null;
  if (slot) await loadFonts({ extra: slot.extra });
  return slot;
}

/** Le code en ligne garde l'encre du PDF, pas la couleur que SPEC donne au code. */
const inked = (content: PdfBlock["content"], color: string): PdfBlock["content"] => content.map(n => (n.type === "text" && n.marks?.some(m => m.type === "code") ? { ...n, marks: [...n.marks, { type: "color", attrs: { color } }] } : { ...n }));

/** Zone de texte d'un paragraphe, à sa place et coupée comme lui : la page entière occupe `full`, à l'échelle `k`. */
function textOf(b: PdfBlock, page: string, ink: string, font: string | undefined, full: { x: number; y: number; w: number }, k: number): SpecObject {
  const content: RtDoc = { type: "doc", content: [{ type: "paragraph", ...(b.align !== "left" ? { attrs: { align: b.align } } : {}), content: inked(b.content, ink) }] };
  const x = full.x + b.left * k, size = Math.round(b.size * k / PT_MM * 10) / 10, wide = b.width * k, room = full.x + full.w - x;
  const t: SpecObject = {
    id: newId("o"), page, type: "text", x, y: 0, w: Math.min(wide, room), h: 0, rot: 0, locked: false, hidden: false, group: null,
    props: { content }, style: { textSize: size, lineHeight: Math.round(b.lead * 1000) / 1000, textColor: ink, ...(font ? { font } : {}) }
  };
  let l = layoutTextObject(t, fonts!);
  // Une police plus large que l'originale ferait une ligne de plus : un peu de largeur, puis un corps un peu plus petit.
  for (const [w, s] of [[1.02, 1], [1.02, 0.97], [1.03, 0.94], [1.03, 0.9], [1.04, 0.86]] as const) {
    if (l.lines.length <= b.lines.length) break;
    t.w = Math.min(wide * w, room);
    t.style = { ...t.style, textSize: Math.round(size * s * 10) / 10, lineHeight: Math.round(b.lead / s * 1000) / 1000 };
    l = layoutTextObject(t, fonts!);
  }
  t.h = l.height;
  t.y = full.y + b.base * k - l.lines[0]!.baseline;
  return t;
}

async function editBlock(id: string, b: PdfBlock, full: { x: number; y: number; w: number; h: number }, k: number): Promise<void> {
  const o = sync.doc!.objects[id]!, a = sync.doc!.assets[imageProps(o).asset];
  const [{ paper, ink }, slot] = await Promise.all([colorsAt(a && assetUrls.get(a.path), b, full.w / k, full.h / k), slotOf(b.family)]);
  if (!sync.doc?.objects[id] || !sync.editable) return;
  sync.flush();
  const depth = sync.historyDepth, t = textOf(b, o.page, ink, slot?.slot, full, k);
  const zones: Erased[] = b.erase.map(e => ({ x: frac(e.x * k / full.w), y: frac(e.y * k / full.h), w: frac(e.w * k / full.w), h: frac(e.h * k / full.h), fill: paper }));
  edit(d => {
    const im = d.objects[id]!;
    im.props = { ...im.props, erased: [...(imageProps(im).erased ?? []), ...zones] };
    if (slot) d.meta.fonts = { ...d.meta.fonts, extra: slot.extra };
    d.objects[t.id] = t;
    const order = d.pages.find(p => p.id === t.page)!.order;
    order.splice(order.indexOf(id) + 1, 0, t.id);
  }, true);
  sel.select([t.id]);
  const before = signature(textContent(t));
  openEditor(t.id, false, undefined, () => {
    const cur = sync.doc?.objects[t.id];
    if (!cur) return;
    sync.flush();
    // Rien changé : la page d'origine revient. Tout effacé : le paragraphe reste effacé, sans zone vide.
    if (signature(textContent(cur)) === before && sync.historyDepth <= depth + 2) { while (sync.historyDepth > depth && sync.undo()); }
    else if (!plainText(textContent(cur)).trim()) sync.update(d => { deleteObjects(d, [t.id]); }, true);
  });
}

/** Écrire sur la page, là où il n'y a rien : même police et même corps que le texte voisin. */
async function writeAt(o: SpecObject, x: number, y: number, blocks: PdfBlock[], top: number, k: number): Promise<void> {
  const far = (b: PdfBlock) => Math.abs(top + b.base * k - y);
  const near = [...blocks].sort((a, b) => far(a) - far(b))[0], slot = near ? await slotOf(near.family) : null;
  const page = sync.doc?.pages.find(p => p.id === o.page);
  if (!page || !sync.editable) return;
  const size = near ? near.size * k / PT_MM : TEXT_SIZE;
  const t: SpecObject = {
    id: newId("o"), page: page.id, type: "text", x, y: y - size * PT_MM * 0.7, w: Math.max(30, page.size.w - page.margins[1] - x), h: 0, rot: 0, locked: false, hidden: false, group: null,
    props: { content: plainDoc() }, style: { textSize: Math.round(size * 10) / 10, lineHeight: 1.2, ...(slot ? { font: slot.slot } : {}) }
  };
  t.w = Math.min(t.w, page.size.w - x);
  t.h = layoutTextObject(t, fonts!).height;
  edit(d => {
    if (slot) d.meta.fonts = { ...d.meta.fonts, extra: slot.extra };
    d.objects[t.id] = t;
    d.pages.find(p => p.id === page.id)!.order.push(t.id);
  }, true);
  sel.select([t.id]);
  openEditor(t.id, true);
}
