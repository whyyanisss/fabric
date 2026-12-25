import type { Thumbnail } from "../../../sdk/thumbnail.ts";
import { draw, found, open } from "../../../sdk/pdf.ts";

/** La page visée, pour l'aperçu de Ctrl+K : les mots cherchés y sont surlignés. */
export async function thumbnail(file: string, _text: string, query: string, _mark: string, page = 1): Promise<Thumbnail | null> {
  const doc = await open(file), n = Math.min(Math.max(1, page), doc.numPages), p = await doc.getPage(n);
  const c = await draw(p, 1100), marks = await found(p, query), { width: w, height: h } = c;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" href="${c.toDataURL("image/jpeg", .9)}"/><g fill="#ffb400" fill-opacity=".42">${marks.map(b => `<rect x="${b.x * w}" y="${b.y * h}" width="${b.w * w}" height="${b.h * h}"/>`).join("")}</g></svg>`,
    note: `page ${n} / ${doc.numPages}`
  };
}
