// Construction de l'outil SPEC dans Fabric (appelée par scripts/build.mjs).
//   spec.js     hôte de bureau + interface d'édition (ESM, découpé : le moteur d'export est un morceau chargé au 1er export)
//   mathjax.js  MathJax (1,6 Mo), envoyé à la page à la première formule seulement
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Illustrations de l'utilisateur (hors dépôt) : chaque JPEG ou PNG devient un modèle de page de garde. */
function coverImages(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => /\.(jpe?g|png)$/i.test(f)).sort().map(f => ({
    name: f.replace(/\.\w+$/, "").replace(/^\d+[ _-]*/, ""),
    data: `data:image/${/png$/i.test(f) ? "png" : "jpeg"};base64,${readFileSync(join(dir, f)).toString("base64")}`
  }));
}

export default async function build({ esbuild, toolDir, outDir, rootDir, common, manifest }) {
  const nm = join(rootDir, "node_modules");
  const mathjaxVersion = JSON.parse(readFileSync(join(nm, "mathjax-full/package.json"), "utf8")).version;
  const define = { PACKAGE_VERSION: JSON.stringify(mathjaxVersion), __SPEC_VERSION__: JSON.stringify(manifest.version) };

  mkdirSync(join(outDir, "fonts"), { recursive: true });
  mkdirSync(join(outDir, "library"), { recursive: true });
  copyFileSync(join(nm, "@resvg/resvg-wasm/index_bg.wasm"), join(outDir, "resvg.wasm"));
  copyFileSync(join(toolDir, "media/spec.css"), join(outDir, "spec.css"));
  copyFileSync(join(toolDir, "src/desktop/theme.css"), join(outDir, "theme.css"));
  // pdf.js : son fil d'exécution, les polices de base et les décodeurs d'images (PDF scannés), lus au premier PDF.
  const pdfjs = join(nm, "pdfjs-dist");
  // Réglage : pdf.js recolle au texte voisin un indice décalé de moins d'un quart de ligne ; on veut le garder à part.
  const worker = readFileSync(join(pdfjs, "legacy/build/pdf.worker.mjs"), "utf8"), shift = "const VERTICAL_SHIFT_RATIO = 0.25;";
  if (!worker.includes(shift)) throw new Error("pdf.js a changé : VERTICAL_SHIFT_RATIO introuvable dans pdf.worker.mjs.");
  writeFileSync(join(outDir, "pdf.worker.js"), (await esbuild.transform(worker.replace(shift, shift.replace("0.25", "0.02")), { minify: true, format: "esm", legalComments: "none" })).code);
  cpSync(join(pdfjs, "standard_fonts"), join(outDir, "pdf/fonts"), { recursive: true });
  cpSync(join(pdfjs, "wasm"), join(outDir, "pdf/wasm"), { recursive: true, filter: f => !/quickjs|QUICKJS/.test(f) });
  cpSync(join(toolDir, "media/fonts"), join(outDir, "fonts"), { recursive: true });
  cpSync(join(toolDir, "library"), join(outDir, "library"), { recursive: true });
  writeFileSync(join(outDir, "index.html"), `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SPEC</title>
<link rel="stylesheet" href="spec.css">
<link rel="stylesheet" href="../../studio.css">
<link rel="stylesheet" href="theme.css">
</head>
<body class="vscode-dark">
<div id="app"><div id="boot">Chargement de SPEC…</div></div>
<script type="module" src="spec.js"></script>
</body>
</html>
`);

  return [
    { ...common, define: { ...define, __COVER_IMAGES__: JSON.stringify(coverImages(join(rootDir, "data/couvertures"))) }, entryPoints: { spec: join(toolDir, "src/desktop/boot.ts"), thumbnail: join(toolDir, "src/desktop/thumbnail.ts") }, outdir: outDir, format: "esm", splitting: true, chunkNames: "chunks/[name]-[hash]", platform: "browser" },
    { ...common, define, entryPoints: [join(toolDir, "src/webview/services/mathEntry.ts")], outfile: join(outDir, "mathjax.js"), format: "iife", platform: "browser" }
  ];
}
