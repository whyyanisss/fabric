/**
 * Moteur d'export de l'extension (paquet séparé `dist/exporter.cjs`, ~1,4 Mo : pdf-lib, fontkit, resvg) : chargé
 * au premier export ou au premier document créé depuis un modèle, jamais au démarrage de VS Code.
 */
export { exportPdf } from "../../../tools/spec/src/export/pdf.ts";
export { pageSvg, selectionSvg } from "../../../tools/spec/src/export/svg.ts";
export { initPng, rasterizeSvgImage, svgToPng } from "../../../tools/spec/src/export/png.ts";
export { metricsFromBytes, outlinesFromBytes } from "../../../tools/spec/src/export/fontsNode.ts";
