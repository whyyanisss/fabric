import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { platform } from "../../../sdk/platform/index.ts";
import { appRoot } from "../../../sdk/root.ts";
import { marks, tidy } from "../../../sdk/pdf-index.ts";

/** Lecture des PDF (pdf.js, chargé au premier). Les derniers ouverts restent en mémoire. */

const spec = (f: string) => new URL(`tools/spec/${f}`, appRoot()).href;
const engine = () => import("pdfjs-dist/legacy/build/pdf.mjs");

async function read(file: string): Promise<PDFDocumentProxy> {
  const pdfjs = await engine();
  pdfjs.GlobalWorkerOptions.workerSrc = spec("pdf.worker.js");
  const data = (await platform.fs.readBytes(file)).slice();
  try { return await pdfjs.getDocument({ data, standardFontDataUrl: spec("pdf/fonts/"), wasmUrl: spec("pdf/wasm/"), verbosity: 0 }).promise; }
  catch (e) {
    const name = (e as Error).name;
    throw new Error(name === "PasswordException" ? "protégé par un mot de passe" : name === "InvalidPDFException" ? "PDF illisible" : (e as Error).message, { cause: e });
  }
}

const KEEP = 10;
const books = new Map<string, Promise<PDFDocumentProxy>>();
export function open(file: string): Promise<PDFDocumentProxy> {
  let b = books.get(file);
  if (b) books.delete(file); else { b = read(file); b.catch(() => books.delete(file)); }
  books.set(file, b);
  for (const [f, old] of books) { if (books.size <= KEEP) break; books.delete(f); void old.then(d => d.loadingTask.destroy()).catch(() => {}); }
  return b;
}

/** Dessine une page sur `w` pixels de large (réels) ; `stop` l'interrompt. */
export async function draw(page: PDFPageProxy, w: number, canvas = document.createElement("canvas"), stop?: AbortSignal): Promise<HTMLCanvasElement> {
  const one = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(w / one.width, 6000 / Math.max(one.width, one.height)) });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvas: null, canvasContext: g, viewport, intent: "print" }), cut = () => task.cancel();
  stop?.addEventListener("abort", cut, { once: true });
  try { await task.promise; } finally { stop?.removeEventListener("abort", cut); }
  return canvas;
}

export interface Box { x: number; y: number; w: number; h: number }
/** Où tombent les mots cherchés, en fractions de la page. */
export async function found(page: PDFPageProxy, query: string): Promise<Box[]> {
  if (!query.trim()) return [];
  const { items } = await page.getTextContent(), v = page.getViewport({ scale: 1 }), [A, B, C, D, E, F] = v.transform as [number, number, number, number, number, number];
  return items.flatMap(it => {
    if (!("str" in it) || !it.str.trim()) return [];
    const [a, b, c, d, e, f] = it.transform as [number, number, number, number, number, number];
    const x = A * e + C * f + E, y = B * e + D * f + F, size = Math.hypot(A * c + C * d, B * c + D * d);
    // Seulement le texte horizontal : le seul dont la place se déduise simplement.
    if (Math.abs(B * a + D * b) > .02 * Math.abs(A * a + C * b)) return [];
    return marks(it.str, query).map(([from, to]) => ({ x: (x + it.width * from / it.str.length) / v.width, y: (y - size * .82) / v.height, w: it.width * (to - from) / it.str.length / v.width, h: size * 1.05 / v.height }));
  });
}

/** Le texte de chaque page. */
export async function texts(file: string): Promise<string[]> {
  const doc = await read(file), out: string[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), { items } = await page.getTextContent();
      out.push(tidy(items.map(i => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("")));
      page.cleanup();
    }
    return out;
  } finally { void doc.loadingTask.destroy(); }
}

export const layer = async (page: PDFPageProxy, scale: number, into: HTMLElement): Promise<void> => {
  const { TextLayer } = await engine();
  await new TextLayer({ textContentSource: page.streamTextContent(), container: into, viewport: page.getViewport({ scale }) }).render();
};
