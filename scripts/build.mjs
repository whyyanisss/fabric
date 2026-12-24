// Construction de Fabric : le hub, puis chaque outil de `tools/*/tool.json`, dans `dist/` (servi par Tauri).
//   node scripts/build.mjs           construction minifiée
//   node scripts/build.mjs --watch   reconstruction continue (recharger la fenêtre avec F5)
//
// Un outil = un dossier `tools/<id>/` avec :
//   tool.json   manifeste (nom, version, types de fichiers, actions, icône…) — voir sdk/tools.ts
//   build.mjs   (facultatif) export par défaut : ({ esbuild, toolDir, outDir, rootDir, common, manifest }) → options esbuild[]
// Le hub lit `dist/tools.json` : il ne connaît aucun outil à l'avance.
import * as esbuild from "esbuild";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(rootDir, "dist");
const watch = process.argv.includes("--watch");
const pkg = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8"));
const common = { bundle: true, sourcemap: "linked", logLevel: "warning", target: "es2022", minify: !watch, legalComments: "linked" };

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

/* ---------- Hub ---------- */
// Thème commun aux outils (chargé par ../../theme.css) ; le lanceur a son propre style (hub.css).
copyFileSync(join(rootDir, "sdk/theme.css"), join(dist, "theme.css"));
// Coque du lanceur, à la taille d'un outil (Tracfin, Elastic Search).
copyFileSync(join(rootDir, "sdk/console.css"), join(dist, "console.css"));
// Coque des outils à grand plan de travail (SPEC, CMOS, MIPS).
copyFileSync(join(rootDir, "sdk/studio.css"), join(dist, "studio.css"));
copyFileSync(join(rootDir, "hub/hub.css"), join(dist, "hub.css"));
// Mouvement commun (animations), ajouté à chaque page par addIcon.
copyFileSync(join(rootDir, "sdk/motion.css"), join(dist, "motion.css"));
writeFileSync(join(dist, "index.html"), readFileSync(join(rootDir, "hub/index.html"), "utf8").replace("__VERSION__", pkg.version));
const builds = [
  { ...common, entryPoints: [join(rootDir, "hub/hub.ts")], outfile: join(dist, "hub.js"), format: "esm", platform: "browser" },
  // Apparence (thème et bassin) : script classique, exécuté en tête de page avant le premier affichage.
  { ...common, entryPoints: [join(rootDir, "sdk/look.ts")], outfile: join(dist, "look.js"), format: "iife", platform: "browser" },
  // Liste de tâches (Ctrl+Espace) : en tête de page aussi, pour recevoir les touches avant les outils.
  { ...common, entryPoints: [join(rootDir, "sdk/tasks.ts")], outfile: join(dist, "tasks.js"), format: "iife", platform: "browser" },
  // Passage rapide d'un document à l'autre (Ctrl+K dans un outil) : même raison.
  { ...common, entryPoints: [join(rootDir, "sdk/palette.ts")], outfile: join(dist, "palette.js"), format: "iife", platform: "browser" },
  // Flèches d'une commande à l'autre : après les deux panneaux, qui gardent les leurs.
  // Lettres sur Alt, retour au lieu précédent.
  { ...common, entryPoints: [join(rootDir, "sdk/keys.ts")], outfile: join(dist, "keys.js"), format: "iife", platform: "browser" },
  { ...common, entryPoints: [join(rootDir, "sdk/arrows.ts")], outfile: join(dist, "arrows.js"), format: "iife", platform: "browser" }
];

/* Icône de la fenêtre, claire et sombre (scripts/icon.mjs) : look.ts choisit selon le thème. */
copyFileSync(join(rootDir, "hub/window.png"), join(dist, "icon.png"));
copyFileSync(join(rootDir, "hub/window-dark.png"), join(dist, "icon-dark.png"));
// Edge garde les icônes en cache par adresse : elle change avec l'image.
const iconVersion = createHash("sha1").update(readFileSync(join(dist, "icon.png"))).update(readFileSync(join(dist, "icon-dark.png"))).digest("hex").slice(0, 8);
/** Icône et apparence commune, ajoutées en tête de chaque page. */
const addIcon = (file, up) => writeFileSync(file, readFileSync(file, "utf8").replace("<head>", `<head>\n<link rel="icon" type="image/png" href="${up}icon.png?v=${iconVersion}" data-dark="${up}icon-dark.png?v=${iconVersion}">\n<link rel="stylesheet" href="${up}motion.css">\n<script src="${up}look.js"></script>\n<script src="${up}tasks.js"></script>\n<script src="${up}palette.js"></script>\n<script src="${up}keys.js"></script>\n<script src="${up}arrows.js"></script>`));
addIcon(join(dist, "index.html"), "");

/* ---------- Outils ---------- */
const manifests = [];
const toolsDir = join(rootDir, "tools");
for (const id of readdirSync(toolsDir).sort()) {
  const toolDir = join(toolsDir, id);
  const mf = join(toolDir, "tool.json");
  if (!existsSync(mf)) continue;
  const manifest = JSON.parse(readFileSync(mf, "utf8"));
  if (manifest.id !== id) throw new Error(`tools/${id}/tool.json : "id" doit valoir "${id}"`);
  const { build, icon, ...pub } = manifest;
  const out = { fileTypes: [], actions: [], window: { width: 1280, height: 820 }, ...pub };
  if (icon) out.icon = readFileSync(join(toolDir, icon), "utf8").trim();
  manifests.push(out);
  if (build && !manifest.preview) {
    const outDir = join(dist, "tools", id);
    mkdirSync(outDir, { recursive: true });
    const mod = await import(pathToFileURL(join(toolDir, build)).href);
    builds.push(...await mod.default({ esbuild, toolDir, outDir, rootDir, common, manifest }));
    addIcon(join(outDir, "index.html"), "../../");
  }
}
// Outils prêts d'abord, ceux en préparation ensuite.
manifests.sort((a, b) => Number(!!a.preview) - Number(!!b.preview) || a.name.localeCompare(b.name));
writeFileSync(join(dist, "tools.json"), JSON.stringify(manifests, null, 2));

if (watch) {
  for (const b of builds) await (await esbuild.context(b)).watch();
  console.log(`Fabric : surveillance de ${builds.length} paquets (${manifests.length} outils).`);
} else {
  const t = Date.now();
  await Promise.all(builds.map(b => esbuild.build(b)));
  console.log(`Fabric : ${manifests.length} outil(s), ${builds.length} paquets construits en ${Date.now() - t} ms → dist/`);
}
