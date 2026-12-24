// Construction de l'outil « Cours » (appelée par scripts/build.mjs). Le fil d'exécution de pdf.js, ses polices et ses
// décodeurs sont ceux de SPEC (dist/tools/spec).
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function build({ toolDir, outDir, common }) {
  copyFileSync(join(toolDir, "media/cours.css"), join(outDir, "cours.css"));
  writeFileSync(join(outDir, "index.html"), `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cours</title>
<link rel="stylesheet" href="../../theme.css">
<link rel="stylesheet" href="cours.css">
</head>
<body>
<div id="app"></div>
<script type="module" src="cours.js"></script>
</body>
</html>
`);
  return [{ ...common, entryPoints: { cours: join(toolDir, "src/main.ts"), indexer: join(toolDir, "src/indexer.ts"), thumbnail: join(toolDir, "src/thumbnail.ts") }, outdir: outDir, format: "esm", splitting: true, chunkNames: "chunks/[name]-[hash]", platform: "browser" }];
}
