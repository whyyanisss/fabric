// Construction de l'outil « Elastic Search » dans Fabric (appelée par scripts/build.mjs).
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function build({ toolDir, outDir, common }) {
  copyFileSync(join(toolDir, "media/elastic.css"), join(outDir, "elastic.css"));
  writeFileSync(join(outDir, "index.html"), `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Elastic Search</title>
<link rel="stylesheet" href="../../theme.css">
<link rel="stylesheet" href="../../console.css">
<link rel="stylesheet" href="elastic.css">
</head>
<body>
<div id="app"><div id="boot">Chargement…</div></div>
<script type="module" src="elastic.js"></script>
</body>
</html>
`);
  return [{ ...common, entryPoints: { elastic: join(toolDir, "src/app/main.ts") }, outdir: outDir, format: "esm", platform: "browser" }];
}
