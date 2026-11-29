import { LAYERS, type Layer, type Layout } from "./types.ts";

/** Couleurs des couches (convention proche de Magic / Electric), partagées par l'éditeur et l'export SVG. */
export const LAYER_STYLE: Record<Layer, { label: string; fill: string; stroke: string; opacity: number }> = {
  nwell:   { label: "N-Well",       fill: "#C9E7C2", stroke: "#4E9A43", opacity: 0.55 },
  pdiff:   { label: "Diffusion P+", fill: "#E7B04D", stroke: "#A66F0B", opacity: 0.75 },
  ndiff:   { label: "Diffusion N+", fill: "#58B86B", stroke: "#2B7A3B", opacity: 0.75 },
  poly:    { label: "Polysilicium", fill: "#D9433B", stroke: "#9B1C15", opacity: 0.7 },
  contact: { label: "Contact",      fill: "#1F2937", stroke: "#000000", opacity: 0.95 },
  metal1:  { label: "Métal 1",      fill: "#4F7FE0", stroke: "#1E40AF", opacity: 0.45 }
};

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Export SVG du layout (F6). `scale` : pixels par λ. Calques dans l'ordre de fabrication, étiquettes au-dessus. */
export function layoutSvg(l: Layout, scale = 8): string {
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${l.width * scale}" height="${l.height * scale}" viewBox="0 0 ${l.width} ${l.height}">`,
    `<title>${esc(l.cell)} — layout (λ)</title>`,
    `<rect width="${l.width}" height="${l.height}" fill="#ffffff"/>`
  ];
  for (const layer of LAYERS) {
    const st = LAYER_STYLE[layer];
    const rects = l.shapes.filter(s => s.layer === layer);
    if (!rects.length) continue;
    out.push(`<g id="${layer}" fill="${st.fill}" fill-opacity="${st.opacity}" stroke="${st.stroke}" stroke-width="0.15">`);
    for (const s of rects) out.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"/>`);
    out.push("</g>");
  }
  out.push(`<g font-family="Consolas,monospace" font-size="2" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#111827">`);
  for (const lb of l.labels) out.push(`<text x="${lb.x}" y="${lb.y}" stroke="#fff" stroke-width="0.5" paint-order="stroke">${esc(lb.text)}</text>`);
  out.push("</g>", `<rect width="${l.width}" height="${l.height}" fill="none" stroke="#6B7280" stroke-width="0.2" stroke-dasharray="1 1"/>`, "</svg>", "");
  return out.join("\n");
}
