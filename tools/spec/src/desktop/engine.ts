/**
 * Moteur d'export (pdf-lib, fontkit, resvg) : importé dynamiquement par exports.ts, donc placé dans un morceau à
 * part du paquet et chargé au premier export seulement. Équivalent de `host/exporter.ts` de l'extension VS Code.
 */
export { exportPdf, mergePdfs } from "../export/pdf.ts";
export { pageSvg, selectionSvg } from "../export/svg.ts";
export { initPng, rasterizeSvgImage, svgToPng } from "../export/png.ts";
export { metricsFromBytes, outlinesFromBytes } from "../export/glyphs.ts";
