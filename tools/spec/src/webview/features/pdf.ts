import type { HostMessage } from "../../shared/protocol.ts";
import { fullBox, imageProps } from "../../core/images/image.ts";
import { blockAt, type Erased, type PdfBlock } from "../../core/images/pdfPage.ts";
import { PAGE_SIZES, deleteObjects, insertPage, newId, type SpecObject } from "../../core/model/index.ts";
import { TEXT_SIZE, layoutTextObject, textContent } from "../../core/scene/scene.ts";
import { PT_MM } from "../../core/text/styles.ts";
import { plainDoc, plainText, type RtDoc } from "../../core/text/index.ts";
import { currentPage, edit, flash, fonts, sel, sync, vscode, workspace } from "../app/context.ts";
import { fontSlot, loadExtra, releaseExtra } from "./docFonts.ts";
import { assetUrls } from "./images.ts";
import { undo } from "./objects.ts";
import { openEditor } from "./text.ts";

/**
 * Reprendre un PDF (un sujet de TD…) : chaque page devient une page du document, fidèle à l'original. Double-clic sur
 * un paragraphe : il devient une zone de texte, à sa place ; ailleurs sur la page : écrire là.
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

/** Pages lues par l'hôte : après la page courante (et la suite de son PDF), ou à la place d'un document encore vide. */
export function onPdfPages(m: Extract<HostMessage, { type: "pdfPages" }>): void {
  if (!sync.doc || !sync.editable || !m.pages.length) return;
  for (const p of m.pages) assetUrls.set(p.asset.path, p.dataUrl);
  let first = "";
  edit(d => {
    const blank = d.pages.length === 1 && !d.pages[0]!.order.length && d.pages[0]!.kind === "page" ? d.pages[0]! : null;
    const pdfOf = (i: number) => d.pages[i]?.order.map(id => imageProps(d.objects[id]!).pdf?.asset).find(Boolean);
    let at = blank ? 1 : d.pages.findIndex(p => p.id === currentPage()?.id) + 1;
    if (!blank) while (at > 0 && pdfOf(at) && pdfOf(at) === pdfOf(at - 1)) at++;
    d.assets[m.source.id] = m.source;
    m.pages.forEach((p, i) => {
      const wide = p.w > p.h, near = (a: number, b: number) => Math.abs(a - b) < 1;
      const named = (["A4", "A3", "A5", "Letter"] as const).find(k => near(PAGE_SIZES[k].w, Math.min(p.w, p.h)) && near(PAGE_SIZES[k].h, Math.max(p.w, p.h)));
      const page = insertPage(d, at++, { format: named ?? "custom", orientation: wide ? "landscape" : "portrait", size: { w: p.w, h: p.h }, margins: [15, 15, 15, 15] }, m.pages.length > 1 ? `${m.name} – ${i + 1}` : m.name);
      const o: SpecObject = {
        id: newId("o"), page: page.id, type: "image", x: 0, y: 0, w: page.size.w, h: page.size.h, rot: 0, locked: true, hidden: false, group: null,
        props: { asset: p.asset.id, pdf: { asset: m.source.id, page: i + 1 } }, style: {}
      };
      d.assets[p.asset.id] = p.asset;
      d.objects[o.id] = o;
      page.order.push(o.id);
      first ||= page.id;
    });
    if (blank) d.pages.splice(d.pages.indexOf(blank), 1);
  }, true);
  requestAnimationFrame(() => workspace.scrollToPage(first));
  flash("Double-clic sur un texte pour le modifier, ailleurs pour écrire.");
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
  const px = g.getImageData(0, 0, c.width, c.height).data, count = new Map<number, number>();
  for (let i = 0; i < px.length; i += 4) { const v = (px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!; count.set(v, (count.get(v) ?? 0) + 1); }
  const paper = [...count].reduce((a, x) => (x[1] > a[1] ? x : a))[0];
  const far = (v: number) => Math.abs((v >> 16) - (paper >> 16)) + Math.abs(((v >> 8) & 255) - ((paper >> 8) & 255)) + Math.abs((v & 255) - (paper & 255));
  // L'encre : la couleur fréquente la plus éloignée du papier (les bords des lettres sont des mélanges).
  const max = Math.max(...[...count].map(([v]) => far(v))), ink = [...count].filter(([v]) => far(v) > 0.85 * max).reduce((a, x) => (x[1] > a[1] ? x : a), [0, 0])[0];
  const hex = (v: number) => `#${v.toString(16).padStart(6, "0").toUpperCase()}`;
  const black = ink >> 16 < 48 && ((ink >> 8) & 255) < 48 && (ink & 255) < 48; // petit texte noir : jamais tout à fait noir une fois lissé
  return { paper: hex(paper), ink: max < 40 || black ? plain.ink : hex(ink) };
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
    void editAt(o.id, at.x, at.y).catch(e => { console.error("[spec] pdf", e); flash("Texte du PDF illisible."); }).finally(() => { busy = false; releaseExtra(); });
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
  if (slot) await loadExtra(slot.extra);
  return slot;
}

/** Le code en ligne garde l'encre du PDF, pas la couleur que SPEC donne au code. */
const inked = (content: PdfBlock["content"], color: string): PdfBlock["content"] => content.map(n => (n.type === "text" && n.marks?.some(m => m.type === "code") ? { ...n, marks: [...n.marks, { type: "color", attrs: { color } }] } : { ...n }));

async function editBlock(id: string, b: PdfBlock, full: { x: number; y: number; w: number; h: number }, k: number): Promise<void> {
  const o = sync.doc!.objects[id]!, a = sync.doc!.assets[imageProps(o).asset];
  const [{ paper, ink }, slot] = await Promise.all([colorsAt(a && assetUrls.get(a.path), b, full.w / k, full.h / k), slotOf(b.family)]);
  if (!sync.doc?.objects[id] || !sync.editable) return;
  sync.flush();
  const depth = sync.historyDepth, content: RtDoc = { type: "doc", content: [{ type: "paragraph", ...(b.align !== "left" ? { attrs: { align: b.align } } : {}), content: inked(b.content, ink) }] };
  const t: SpecObject = {
    id: newId("o"), page: o.page, type: "text", x: full.x + b.left * k, y: 0, w: Math.min(b.width * k, full.x + full.w - (full.x + b.left * k)), h: 0, rot: 0, locked: false, hidden: false, group: null,
    props: { content }, style: { textSize: Math.round(b.size * k / PT_MM * 10) / 10, lineHeight: Math.round(b.lead * 1000) / 1000, textColor: ink, ...(slot ? { font: slot.slot } : {}) }
  };
  const l = layoutTextObject(t, fonts!);
  t.h = l.height;
  t.y = full.y + b.base * k - l.lines[0]!.baseline;
  const frac = (v: number) => Math.round(v * 1e6) / 1e6;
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
  const before = signature(content);
  openEditor(t.id, false, undefined, () => {
    const cur = sync.doc?.objects[t.id];
    if (!cur) return;
    sync.flush();
    // Rien changé : la page d'origine revient. Tout effacé : le paragraphe reste effacé, sans zone vide.
    if (signature(textContent(cur)) === before && sync.historyDepth <= depth + 2) { while (sync.historyDepth > depth) undo(); }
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
