// Met à jour les sorties de référence (`npm run refs`) après une modification VOULUE du rendu.
// Le PNG écrit à côté permet de vérifier le résultat à l'œil avant de valider la mise à jour.
import { mkdirSync, writeFileSync } from "node:fs";
import { serializeDocument } from "../../src/core/model/document.ts";
import { referenceOutputs } from "../../test/reference.ts";

const dir = "test/references";
mkdirSync(dir, { recursive: true });
const { doc, out } = await referenceOutputs();
writeFileSync(`${dir}/reference.spec.json`, serializeDocument(doc));
writeFileSync(`${dir}/reference-text.svg`, out.svgText);
writeFileSync(`${dir}/reference-paths.svg`, out.svgPaths);
writeFileSync(`${dir}/reference.png`, out.png);
writeFileSync(`${dir}/reference.pdf`, out.pdf);
writeFileSync(`${dir}/references.json`, JSON.stringify({ pngSha256: out.pngSha, pngSize: out.pngSize, pdfSha256: out.pdfSha }, null, 2) + "\n");
console.log(`références écrites dans ${dir}/ (PNG ${out.pngSize.join(" × ")} px)`);
