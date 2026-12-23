import { FONT_KEYS, type FontKey, type FontSet } from "../core/text/fonts.ts";
import { parseDocument } from "../core/model/document.ts";
import type { SpecDocument } from "../core/model/types.ts";
import type { WebviewMessage } from "../shared/protocol.ts";
import type { SvgOptions } from "../export/svg.ts";
import { fs, path, saveDialog, saveSeries, shell, toBase64, ui } from "../../../../sdk/index.ts";
import { documentFonts } from "./fonts.ts";

/**
 * Exports PDF / SVG / PNG / JSON. Le moteur (pdf-lib, fontkit, resvg : ~1,5 Mo) est un morceau séparé du paquet,
 * chargé au premier export seulement — comme `dist/exporter.cjs` dans l'extension VS Code.
 */

type Engine = typeof import("./engine.ts");
let engine: Promise<Engine> | null = null;
let pngReady: Promise<void> | null = null;
const loadEngine = () => (engine ??= import("./engine.ts"));
async function withPng(x: Engine): Promise<void> {
  pngReady ??= fetch("resvg.wasm").then(r => r.arrayBuffer()).then(b => x.initPng(b));
  await pngReady;
}

export interface DocRef { path: string; dir: string; text: () => string }

const stem = (p: string) => path.basename(p).replace(/\.spec\.json$/i, "");
const mimeOf = (p: string) => { const e = path.extname(p); return e === ".svg" ? "image/svg+xml" : e === ".png" ? "image/png" : "image/jpeg"; };

/** URL data: d'une image du document (chemin relatif), ou null si le fichier est introuvable. */
export async function assetDataUrl(docDir: string, rel: string): Promise<string | null> {
  try { return `data:${mimeOf(rel)};base64,${toBase64(await fs.readBytes(path.resolve(docDir, rel)))}`; } catch { return null; }
}

/** Polices de mise en page (métriques + contours), par couple de familles. */
const layoutCache = new Map<string, { bytes: Record<FontKey, Uint8Array>; metrics: FontSet; outline: (k: FontKey, t: string, s: number) => string }>();
async function layout(x: Engine, doc: SpecDocument, docDir: string) {
  const r = await documentFonts(doc, docDir);
  let l = layoutCache.get(r.key);
  if (!l) {
    l = { bytes: r.bytes, metrics: x.metricsFromBytes(r.bytes), outline: x.outlinesFromBytes(r.bytes) };
    if (layoutCache.size > 4) layoutCache.clear();
    layoutCache.set(r.key, l);
  }
  return l;
}

/** Métriques des polices embarquées (création d'un document depuis un modèle). */
export async function plexMetrics(): Promise<FontSet> {
  const x = await loadEngine();
  const { plexBytes } = await import("./fonts.ts");
  return x.metricsFromBytes(await plexBytes());
}

function parsed(ref: DocRef): SpecDocument | null {
  const r = parseDocument(ref.text());
  if (r.status !== "ok") { ui.toast("Export impossible : le document n'est pas lisible.", { kind: "error" }); return null; }
  return r.doc;
}

function done(files: string[], what: string): void {
  ui.toast(`${files.length > 1 ? `${files.length} fichiers ${what} exportés` : `${path.basename(files[0]!)} exporté`}.`, {
    kind: "ok",
    actions: shell.actions(files[0]!)
  });
}

/** PDF d'un document (octets). */
async function renderPdf(x: Engine, doc: SpecDocument, dir: string): Promise<Uint8Array> {
  const { bytes: fontBytes } = await layout(x, doc, dir);
  // pdf-lib demande les images de façon synchrone : on les lit toutes avant.
  const assets = new Map<string, { bytes: Uint8Array; mime: string } | null>();
  await Promise.all(Object.entries(doc.assets).map(async ([id, a]) => {
    try { assets.set(id, { bytes: await fs.readBytes(path.resolve(dir, a.path)), mime: a.mime }); } catch { assets.set(id, null); }
  }));
  return x.exportPdf(doc, fontBytes, { asset: id => assets.get(id) ?? null, rasterizeSvg: (svg, w) => x.rasterizeSvgImage(svg, w) });
}

/**
 * Cahier : tous les documents SPEC du dossier du document ouvert, par ordre de nom (les dates en tête des noms de
 * séance les rangent dans l'ordre), en un seul PDF avec un signet par document. Le document ouvert est pris tel
 * qu'enregistré dans l'éditeur.
 */
export async function exportNotebook(ref: DocRef): Promise<void> {
  const names = (await fs.listDir(ref.dir)).filter(e => !e.dir && /\.spec\.json$/i.test(e.name)).map(e => e.name)
    .sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
  if (names.length < 2) { ui.toast("Le cahier réunit les documents SPEC d'un même dossier : il n'y en a qu'un ici.", { kind: "warn" }); return; }
  const target = await saveDialog({ defaultPath: path.join(ref.dir, `Cahier ${path.basename(ref.dir)}.pdf`), filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (!target) return;
  const t = ui.toast(`Cahier : ${names.length} documents…`, { sticky: true });
  try {
    const x = await loadEngine();
    await withPng(x);
    const parts: Uint8Array[] = [], titles: string[] = [], skipped: string[] = [];
    for (const n of names) {
      const file = path.join(ref.dir, n);
      const r = parseDocument(file === ref.path ? ref.text() : await fs.readText(file));
      if (r.status !== "ok") { skipped.push(n); continue; }
      parts.push(await renderPdf(x, r.doc, ref.dir));
      titles.push(r.doc.meta.title || stem(n));
    }
    await fs.writeBytes(target, await x.mergePdfs(parts, titles));
    t.close();
    done([target], "PDF");
    if (skipped.length) ui.toast(`Ignoré (illisible) : ${skipped.join(", ")}.`, { kind: "warn" });
  } catch (e) {
    t.close();
    ui.toast(`Échec du cahier — ${(e as Error).message}`, { kind: "error" });
  }
}

export async function exportPdf(ref: DocRef): Promise<void> {
  const doc = parsed(ref);
  if (!doc) return;
  const target = await saveDialog({ defaultPath: path.join(ref.dir, `${stem(ref.path)}.pdf`), filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (!target) return;
  const t = ui.toast("Export PDF…", { sticky: true });
  try {
    const x = await loadEngine();
    await withPng(x);
    const { bytes: fontBytes } = await layout(x, doc, ref.dir);
    // pdf-lib demande les images de façon synchrone : on les lit toutes avant.
    const assets = new Map<string, { bytes: Uint8Array; mime: string } | null>();
    await Promise.all(Object.entries(doc.assets).map(async ([id, a]) => {
      try { assets.set(id, { bytes: await fs.readBytes(path.resolve(ref.dir, a.path)), mime: a.mime }); } catch { assets.set(id, null); }
    }));
    const pdf = await x.exportPdf(doc, fontBytes, {
      asset: id => assets.get(id) ?? null,
      rasterizeSvg: (svg, w) => x.rasterizeSvgImage(svg, w)
    });
    await fs.writeBytes(target, pdf);
    t.close();
    done([target], "PDF");
  } catch (e) {
    t.close();
    ui.toast(`Échec de l'export PDF — ${(e as Error).message}`, { kind: "error" });
  }
}

export async function exportImage(ref: DocRef, msg: Extract<WebviewMessage, { type: "exportImage" }>, copied: (data: string | null) => void): Promise<void> {
  const doc = parsed(ref);
  if (!doc) { if (msg.copy) copied(null); return; }
  const t = ui.toast(`Préparation de l'export ${msg.format.toUpperCase()}…`, { sticky: true });
  try {
    const x = await loadEngine();
    const { metrics, outline, bytes: fb } = await layout(x, doc, ref.dir);
    const png = msg.format === "png";
    const hrefs = new Map<string, string | null>();
    await Promise.all(Object.entries(doc.assets).map(async ([id, a]) => hrefs.set(id, await assetDataUrl(ref.dir, a.path))));
    const assetHref = (id: string) => hrefs.get(id) ?? null;
    const opts: SvgOptions = png || msg.textMode === "paths"
      ? { textMode: "paths", outline, background: png && msg.transparent ? null : "#FFFFFF", assetHref }
      : { textMode: "text", fontData: Object.fromEntries(FONT_KEYS.map(k => [k, toBase64(fb[k])])) as SvgOptions["fontData"], background: "#FFFFFF", assetHref };
    const jobs: { svg: string; suffix: string }[] = [];
    if (msg.scope === "selection" && msg.ids?.length) {
      const svg = x.selectionSvg(doc, msg.ids, metrics, opts);
      if (svg) jobs.push({ svg, suffix: "-selection" });
    } else {
      const pages = msg.scope === "page" ? doc.pages.filter(p => p.id === msg.pageId) : doc.pages.filter(p => p.kind !== "master");
      pages.forEach(p => jobs.push({ svg: x.pageSvg(doc, p, metrics, opts), suffix: doc.pages.length > 1 || msg.scope === "page" ? `-p${doc.pages.indexOf(p) + 1}` : "" }));
    }
    t.close();
    if (!jobs.length) { ui.toast("Rien à exporter.", { kind: "warn" }); if (msg.copy) copied(null); return; }
    if (msg.copy) {
      await withPng(x);
      copied(toBase64((await x.svgToPng(jobs[0]!.svg, msg.dpi ?? 200, "#FFFFFF")).png));
      return;
    }
    const ext = png ? "png" : "svg";
    // Plusieurs pages : un fichier par page, même base de nom, suffixe de page.
    const targets = await saveSeries({ dir: ref.dir, stem: stem(ref.path), suffixes: jobs.map(j => j.suffix), ext, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!targets) return;
    const progress = ui.toast(`Export ${ext.toUpperCase()}…`, { sticky: true });
    try {
      if (png) await withPng(x);
      const written: string[] = [];
      for (const [i, j] of jobs.entries()) {
        const target = targets[i]!;
        const bytes = png ? (await x.svgToPng(j.svg, msg.dpi ?? 150, msg.transparent ? null : "#FFFFFF")).png : new TextEncoder().encode(j.svg);
        await fs.writeBytes(target, bytes);
        written.push(target);
      }
      progress.close();
      done(written, ext.toUpperCase());
    } catch (e) {
      progress.close();
      throw e;
    }
  } catch (e) {
    t.close();
    if (msg.copy) copied(null);
    ui.toast(`Échec de l'export ${msg.format.toUpperCase()} — ${(e as Error).message}`, { kind: "error" });
  }
}

/** Copie du document source (définitions de composants déjà embarquées : le fichier est autonome). */
export async function exportJson(ref: DocRef): Promise<void> {
  const target = await saveDialog({ defaultPath: path.join(ref.dir, `${stem(ref.path)}-export.spec.json`), filters: [{ name: "Document SPEC", extensions: ["json"] }] });
  if (!target) return;
  await fs.writeText(target, ref.text());
  ui.toast(`${path.basename(target)} exporté.`, { kind: "ok" });
}
