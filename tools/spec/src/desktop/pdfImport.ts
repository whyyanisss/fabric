import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { fontFromName, fromSymbol, installedFamily, pdfBlocks, type PdfBlock, type PdfFont, type PdfPiece } from "../core/images/pdfPage.ts";

/**
 * Lecture d'un PDF (pdf.js, chargé au premier PDF seulement) : ses pages en images pour l'écran, et le texte d'une page
 * quand on veut le modifier.
 */

const PT = 25.4 / 72;
/** Finesse des images de page. L'export PDF, lui, reprend les pages d'origine. */
const DPI = 200, MAX_PX = 5000;

const url = (f: string) => new URL(f, location.href).href;

async function open(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = url("pdf.worker.js");
  try {
    // Copie : pdf.js transfère les octets à son fil d'exécution. Les noms de polices ne sont donnés qu'à la demande.
    return await pdfjs.getDocument({ data: bytes.slice(), standardFontDataUrl: url("pdf/fonts/"), wasmUrl: url("pdf/wasm/"), fontExtraProperties: true, verbosity: 0 }).promise;
  } catch (e) {
    const name = (e as Error).name;
    throw new Error(name === "PasswordException" ? "PDF protégé par un mot de passe." : name === "InvalidPDFException" ? "ce fichier n'est pas un PDF lisible." : (e as Error).message);
  }
}

export interface PdfImage { dataUrl: string; w: number; h: number }

/** Chaque page, dans l'ordre : PNG (URL data:) et taille en mm. */
export async function* pdfImages(bytes: Uint8Array): AsyncGenerator<PdfImage & { page: number; pages: number }> {
  const doc = await open(bytes);
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), one = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(DPI / 72, MAX_PX / Math.max(one.width, one.height)) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      // « print » : dessin sans attendre l'affichage (la fenêtre peut être cachée). Contexte à nous, donc transparent :
      // sur le fond opaque de pdf.js, les lettres seraient lissées en couleur (franges rouges et bleues).
      await page.render({ canvas: null, canvasContext: canvas.getContext("2d")!, viewport, intent: "print" }).promise;
      // Pas `toBlob` : il attend que la fenêtre soit au repos, jusqu'à plusieurs secondes par page.
      const dataUrl = canvas.toDataURL("image/png");
      if (dataUrl.length < 100) throw new Error(`page ${n} trop grande.`);
      yield { page: n, pages: doc.numPages, dataUrl, w: one.width * PT, h: one.height * PT };
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  } finally { void doc.loadingTask.destroy(); }
}

/** Dernier PDF dont on a lu le texte : on en modifie plusieurs paragraphes de suite. */
let last: { key: string; doc: Promise<PDFDocumentProxy> } | null = null;

export async function pdfText(key: string, read: () => Promise<Uint8Array>, page: number, installed: () => Promise<Iterable<string>>): Promise<{ blocks: PdfBlock[]; w: number }> {
  if (last?.key !== key) {
    void last?.doc.then(d => d.loadingTask.destroy()).catch(() => {});
    last = { key, doc: read().then(open) };
    last.doc.catch(() => { last = null; });
  }
  const p = await (await last.doc).getPage(page);
  const w = p.getViewport({ scale: 1 }).width * PT;
  return { blocks: pdfBlocks(await piecesOf(p, [...await installed()]), w), w };
}

async function piecesOf(page: PDFPageProxy, installed: string[]): Promise<PdfPiece[]> {
  await page.getOperatorList({ intent: "print" }); // charge les polices, donc leurs noms
  const text = await page.getTextContent(), view = page.getViewport({ scale: PT }).transform as number[], fonts = new Map<string, { font: PdfFont; symbol: boolean }>();
  const fontOf = (id: string) => {
    let f = fonts.get(id);
    if (!f) {
      let o: { name?: string; isMonospace?: boolean; isSerifFont?: boolean } = {};
      try { o = page.commonObjs.get(id) as typeof o; } catch { /* police jamais dessinée */ }
      const style = text.styles[id], serif = style ? style.fontFamily === "serif" : !!o.isSerifFont, font = fontFromName(o.name ?? "", serif, !!o.isMonospace);
      f = { font: { ...font, family: installedFamily(font, serif, installed) ?? "" }, symbol: /symbol/i.test(o.name ?? "") };
      fonts.set(id, f);
    }
    return f;
  };
  return text.items.flatMap((it): PdfPiece[] => {
    if (!("str" in it) || !it.str.trim()) return [];
    const [a, b, c, d, e, f] = it.transform as [number, number, number, number, number, number], [A, B, C, D, E, F] = view as [number, number, number, number, number, number];
    // Direction du texte sur la page affichée (rotation de la page comprise) : seules les lignes horizontales sont reprises.
    const ux = A * a + C * b, uy = B * a + D * b, size = Math.hypot(A * c + C * d, B * c + D * d);
    if (ux <= 0 || Math.abs(uy) > 0.02 * ux || size < 0.5) return [];
    const { font, symbol } = fontOf(it.fontName);
    return [{ text: symbol ? fromSymbol(it.str) : it.str, x: A * e + C * f + E, base: B * e + D * f + F, w: it.width * PT, size, font }];
  });
}
