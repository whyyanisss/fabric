import { initWasm, Resvg } from "@resvg/resvg-wasm";

/**
 * Export PNG (jalon J10) : rastérisation par resvg (WebAssembly, côté hôte) du SVG « tracés » — aucun accès aux
 * polices du système, donc un rendu DÉTERMINISTE, au pixel près, sur toutes les machines. Résolution au choix
 * (96 à 600 dpi), fond blanc ou transparent.
 */

let ready: Promise<void> | null = null;

/** Charge le moteur une seule fois (octets de `index_bg.wasm`, copié dans `dist/resvg.wasm` à la construction). */
export function initPng(wasm: Uint8Array | ArrayBuffer): Promise<void> {
  ready ??= initWasm(wasm);
  return ready;
}

export interface PngResult { png: Uint8Array; width: number; height: number; pixels: Uint8Array }

/** SVG (unités physiques en mm) → PNG à `dpi`. Le SVG doit être en mode « tracés » (pas de texte à résoudre). */
export async function svgToPng(svg: string, dpi: number, background: string | null = "#FFFFFF"): Promise<PngResult> {
  if (!ready) throw new Error("moteur PNG non initialisé (initPng)");
  await ready;
  const r = new Resvg(svg, {
    fitTo: { mode: "zoom", value: dpi / 96 }, // resvg lit les mm à 96 dpi
    ...(background ? { background } : {}),
    font: { loadSystemFonts: false },
    shapeRendering: 2, textRendering: 1, imageRendering: 0
  });
  const img = r.render();
  const out = { png: img.asPng(), width: img.width, height: img.height, pixels: new Uint8Array(img.pixels) };
  img.free();
  r.free();
  return out;
}

/** Image SVG quelconque → PNG de `wMm` mm de large à `dpi` (images SVG dans le PDF, J15). */
export async function rasterizeSvgImage(svg: string, wMm: number, dpi = 300): Promise<Uint8Array> {
  if (!ready) throw new Error("moteur PNG non initialisé (initPng)");
  await ready;
  const r = new Resvg(svg, { fitTo: { mode: "width", value: Math.max(16, Math.min(6000, Math.round((wMm / 25.4) * dpi))) }, font: { loadSystemFonts: false } });
  const img = r.render();
  const png = img.asPng();
  img.free();
  r.free();
  return png;
}
