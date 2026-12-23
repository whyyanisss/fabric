// Construction de l'outil « Atelier MIPS32 » dans Fabric (appelée par scripts/build.mjs).
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function build({ toolDir, outDir, common }) {
  copyFileSync(join(toolDir, "media/mips.css"), join(outDir, "mips.css"));
  writeFileSync(join(outDir, "index.html"), `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Atelier MIPS32</title>
<link rel="stylesheet" href="../../theme.css">
<link rel="stylesheet" href="../../studio.css">
<link rel="stylesheet" href="mips.css">
</head>
<body>
<div id="app"><div id="boot">Chargement…</div></div>
<script type="module" src="mips.js"></script>
</body>
</html>
`);
  return [{ ...common, entryPoints: { mips: join(toolDir, "src/app/main.ts"), thumbnail: join(toolDir, "src/core/source.ts") }, outdir: outDir, format: "esm", platform: "browser" }];
}
