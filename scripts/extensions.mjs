// Extensions VS Code hébergées par Fabric : `extensions/<id>/package.json`, paquets dans `extensions/<id>/releases/`.
//   node scripts/extensions.mjs           construit tous les .vsix
//   node scripts/extensions.mjs venturi   un seul
// SPEC partage son code (tools/spec/src) avec l'outil de bureau ; seul l'hôte VS Code vit dans extensions/spec/host.
import * as esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");

/** vsce : celui de Fabric s'il est installé, sinon celui du dépôt SPEC voisin (ou `VSCE=<chemin de vsce>`). */
const vsce = [process.env.VSCE, join(nm, "@vscode/vsce/vsce"), join(root, "../SPEC/node_modules/@vscode/vsce/vsce")]
  .find(p => p && existsSync(p));

async function buildSpec(dir) {
  const spec = join(root, "tools/spec");
  for (const d of ["dist", "media", "library"]) rmSync(join(dir, d), { recursive: true, force: true });
  mkdirSync(join(dir, "dist"), { recursive: true });
  cpSync(join(spec, "media"), join(dir, "media"), { recursive: true });
  cpSync(join(spec, "library"), join(dir, "library"), { recursive: true });
  copyFileSync(join(dir, "icon.png"), join(dir, "media/icon.png"));
  copyFileSync(join(nm, "@resvg/resvg-wasm/index_bg.wasm"), join(dir, "dist/resvg.wasm"));
  const version = JSON.parse(readFileSync(join(nm, "mathjax-full/package.json"), "utf8")).version;
  const common = { bundle: true, minify: true, logLevel: "warning", target: "es2022", legalComments: "linked", nodePaths: [nm], define: { PACKAGE_VERSION: JSON.stringify(version) } };
  const out = f => join(dir, "dist", f);
  await Promise.all([
    esbuild.build({ ...common, entryPoints: [join(dir, "host/extension.ts")], outfile: out("extension.cjs"), platform: "node", format: "cjs", external: ["vscode"] }),
    esbuild.build({ ...common, entryPoints: [join(dir, "host/exporter.ts")], outfile: out("exporter.cjs"), platform: "node", format: "cjs" }),
    esbuild.build({ ...common, entryPoints: [join(spec, "src/webview/main.ts")], outfile: out("webview.js"), platform: "browser", format: "iife" }),
    esbuild.build({ ...common, entryPoints: [join(spec, "src/webview/services/mathEntry.ts")], outfile: out("mathjax.js"), platform: "browser", format: "iife" })
  ]);
}

const wanted = process.argv.slice(2);
for (const id of wanted.length ? wanted : ["spec", "venturi", "file-marks"]) {
  const dir = join(root, "extensions", id);
  const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  if (id === "spec") await buildSpec(dir);
  if (!vsce) throw new Error("vsce introuvable : npm i -D @vscode/vsce, ou VSCE=<chemin>.");
  mkdirSync(join(dir, "releases"), { recursive: true });
  const file = join(dir, "releases", `${id}-${version}.vsix`);
  const r = spawnSync(process.execPath, [vsce, "package", "--no-dependencies", "--allow-missing-repository", "-o", file], { cwd: dir, stdio: "inherit" });
  if (r.status !== 0) { process.exitCode = 1; break; }
}
