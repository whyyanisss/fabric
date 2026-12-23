// Construction de l'outil « Tracfin » dans Fabric (appelée par scripts/build.mjs).
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function build({ toolDir, outDir, common }) {
  copyFileSync(join(toolDir, "media/tracfin.css"), join(outDir, "tracfin.css"));
  writeFileSync(join(outDir, "index.html"), `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tracfin</title>
<link rel="stylesheet" href="../../theme.css">
<link rel="stylesheet" href="../../console.css">
<link rel="stylesheet" href="tracfin.css">
</head>
<body>
<div id="app"><div id="boot">Chargement…</div></div>
<script type="module" src="tracfin.js"></script>
</body>
</html>
`);
  return [{ ...common, entryPoints: { tracfin: join(toolDir, "src/app/main.ts") }, outdir: outDir, format: "esm", platform: "browser" }];
}
