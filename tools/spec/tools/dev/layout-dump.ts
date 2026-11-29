// Affiche la mise en page du texte d'essai : `node tools/dev/layout-dump.ts [largeur_mm]`.
import { layoutRichText } from "../../src/core/text/layout.ts";
import { SAMPLE_TEXT } from "../../src/core/text/sample.ts";
import { metricsFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";

const width = Number(process.argv[2] ?? 120);
const l = layoutRichText(SAMPLE_TEXT, width, metricsFromBytes(readFontBytes("media/fonts")));
console.log(`largeur ${width} mm · hauteur ${l.height.toFixed(2)} mm · ${l.lines.length} lignes · ${l.fragments.length} fragments`);
for (const ln of l.lines) console.log(ln.top.toFixed(2).padStart(7), JSON.stringify(ln.text));
