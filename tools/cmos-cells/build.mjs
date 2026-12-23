// Construction de l'outil « Cellules CMOS » dans Fabric (appelée par scripts/build.mjs).
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function build({ toolDir, outDir, common }) {
  mkdirSync(join(outDir, "rules"), { recursive: true });
  cpSync(join(toolDir, "rules"), join(outDir, "rules"), { recursive: true });
  copyFileSync(join(toolDir, "media/cells.css"), join(outDir, "cells.css"));
  writeFileSync(join(outDir, "index.html"), `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cellules CMOS</title>
<link rel="stylesheet" href="../../theme.css">
<link rel="stylesheet" href="../../studio.css">
<link rel="stylesheet" href="cells.css">
</head>
<body>
<div id="app"><div id="boot">Chargement…</div></div>
<script type="module" src="cells.js"></script>
</body>
</html>
`);
  return [{ ...common, entryPoints: { cells: join(toolDir, "src/app/main.ts"), thumbnail: join(toolDir, "src/app/thumbnail.ts"), autoroute: join(toolDir, "src/app/autoroute.worker.ts") }, outdir: outDir, format: "esm", platform: "browser" }];
}
