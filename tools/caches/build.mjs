// Construction de l'outil « Caches et mémoire » dans Fabric (appelée par scripts/build.mjs).
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function build({ toolDir, outDir, common }) {
  copyFileSync(join(toolDir, "media/caches.css"), join(outDir, "caches.css"));
  writeFileSync(join(outDir, "index.html"), `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Caches et mémoire</title>
<link rel="stylesheet" href="../../theme.css">
<link rel="stylesheet" href="caches.css">
</head>
<body>
<div id="app"><div id="boot">Chargement…</div></div>
<script type="module" src="caches.js"></script>
</body>
</html>
`);
  return [{ ...common, entryPoints: { caches: join(toolDir, "src/app/main.ts") }, outdir: outDir, format: "esm", platform: "browser" }];
}
