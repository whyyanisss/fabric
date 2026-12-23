import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * Règles de dépendance entre couches (voir docs/ARCHITECTURE.md). Un import qui les viole fait échouer les tests :
 * la structure ne se dégrade pas sans qu'on le voie.
 *
 *   core     → core seulement (TypeScript pur : ni DOM, ni Node, ni VS Code)
 *   shared   → core
 *   export   → core, Node (pas de DOM, pas de VS Code)
 *   desktop  → core, shared, export, webview (chargement), SDK de Fabric, Tauri (hôte de l'application de bureau)
 *   webview  → core, shared, DOM (pas de Node, pas de VS Code, pas d'export)
 */

const SRC = resolve("src");
const LAYERS = ["core", "shared", "export", "desktop", "webview"] as const;
type Layer = (typeof LAYERS)[number];
const ALLOWED: Record<Layer, Layer[]> = {
  core: ["core"],
  shared: ["shared", "core"],
  export: ["export", "core"],
  desktop: ["desktop", "core", "shared", "export", "webview"],
  webview: ["webview", "core", "shared"]
};
/** Paquets externes permis par couche (préfixes). */
const PACKAGES: Record<Layer, string[]> = {
  core: ["prosemirror-", "mathjax-full", "prismjs"],
  shared: [],
  export: ["node:", "pdf-lib", "@pdf-lib/", "fontkit", "@resvg/"],
  desktop: ["@tauri-apps/", "pdfjs-dist"],
  webview: ["prosemirror-", "@pdf-lib/fontkit", "prismjs", "mathjax-full"]
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });
}

const layerOf = (p: string): Layer | null => {
  const top = relative(SRC, p).split(/[\\/]/)[0];
  return (LAYERS as readonly string[]).includes(top!) ? (top as Layer) : null;
};

const IMPORT = /^\s*(?:import|export)\b[^"'`;]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/gm;

test("architecture : chaque couche n'importe que ce qu'elle a le droit d'importer", () => {
  const bad: string[] = [];
  for (const f of files(SRC)) {
    const layer = layerOf(f);
    if (!layer) continue;
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3]!;
      const where = `${relative(SRC, f).replace(/\\/g, "/")} → ${spec}`;
      if (spec.startsWith(".")) {
        const target = layerOf(resolve(dirname(f), spec));
        if (target && !ALLOWED[layer].includes(target)) bad.push(where);
      } else if (!PACKAGES[layer].some(p => spec.startsWith(p))) {
        bad.push(where);
      }
    }
  }
  assert.deepEqual(bad, [], `imports interdits :\n  ${bad.join("\n  ")}`);
});

test("architecture : le cœur n'utilise ni le DOM ni Node", () => {
  const bad: string[] = [];
  for (const f of files(join(SRC, "core"))) {
    // Commentaires et chaînes retirés (« ../model/document.ts » n'est pas un accès au DOM).
    const src = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").replace(/"[^"\n]*"|'[^'\n]*'/g, '""');
    if (/\b(document|window|localStorage|navigator)\.\w|\bprocess\.\w|\bBuffer\.\w|\brequire\(/.test(src)) bad.push(relative(SRC, f));
  }
  assert.deepEqual(bad, []);
});

test("architecture : aucun fichier source démesuré (> 900 lignes)", () => {
  const big = files(SRC).map(f => [relative(SRC, f), readFileSync(f, "utf8").split("\n").length] as const).filter(([, n]) => n > 900);
  assert.deepEqual(big, []);
});

test("architecture : l'hôte de bureau ne charge pas de code Node (fontFiles, fontScan, fontsNode)", () => {
  const bad: string[] = [];
  for (const f of files(join(SRC, "desktop"))) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3]!;
      if (/export\/(fontFiles|fontScan|fontsNode)\.ts$/.test(spec)) bad.push(`${relative(SRC, f)} → ${spec}`);
    }
  }
  assert.deepEqual(bad, []);
});
