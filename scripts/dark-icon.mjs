// Icône pour le thème sombre, tirée de l'icône claire : le papier blanc devient sombre, le quadrillage s'éclaire à peine
// et les carreaux rouges gardent leur teinte. Calculée à la construction : une seule image à entretenir.
import UPNG from "@pdf-lib/upng";

const { decode, encode, toRGBA8 } = UPNG.default ?? UPNG;
const PAPER = 244, NIGHT = [34, 34, 38];
const unit = v => Math.min(1, Math.max(0, v));

/** Un pixel [r, g, b] : plus il est coloré, plus il garde sa teinte ; le reste devient papier sombre. */
export function darken(c) {
  const grey = unit(1 - Math.max(...c) / PAPER);
  const ink = unit(1 - Math.min(...c) / PAPER - grey);
  const kept = unit(ink * 1.7);
  return c.map((v, i) => Math.round(unit((NIGHT[i] + 150 * grey) / 255 * (1 - kept) + v / 255 * kept) * 255));
}

/** PNG clair → PNG sombre ; la transparence ne change pas. */
export function darkIcon(png) {
  const img = decode(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength)), px = new Uint8Array(toRGBA8(img)[0]);
  for (let i = 0; i < px.length; i += 4) px.set(darken([px[i], px[i + 1], px[i + 2]]), i);
  return Buffer.from(encode([px.buffer], img.width, img.height, 0));
}
