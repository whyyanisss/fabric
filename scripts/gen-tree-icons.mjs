// Génère tools/spec/src/core/filetree/icons.ts à partir de l'extension VS Code « Material Icon Theme » (licence MIT) :
// les icônes de dossiers et de fichiers, converties en tracés pleins, et les tables nom → icône qu'elle utilise.
//   node scripts/gen-tree-icons.mjs [dossier de l'extension]
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "tools/spec/src/core/filetree");
const ext = process.argv[2] ?? (() => {
  const base = join(homedir(), ".vscode", "extensions");
  const found = existsSync(base) ? readdirSync(base).filter(d => d.startsWith("pkief.material-icon-theme-")).sort().pop() : undefined;
  if (!found) throw new Error("Material Icon Theme introuvable : passez son dossier en argument.");
  return join(base, found);
})();
const theme = JSON.parse(readFileSync(join(ext, "dist/material-icons.json"), "utf8"));
const iconFile = id => join(ext, "icons", theme.iconDefinitions[id].iconPath.replace(/^.*icons[\\/]/, ""));

const r = n => String(+n.toFixed(1));

/** Chemin SVG → commandes absolues (M L H V C S Q T A Z), arcs et nombres collés compris. */
function absolute(d) {
  const toks = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const argc = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0;
  const parts = [];
  const num = () => Number(toks[i++]);
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase(), c = cmd.toLowerCase(), n = argc[c];
    if (n === undefined) throw new Error(`commande ${cmd}`);
    if (c === "z") { parts.push("Z"); x = sx; y = sy; continue; }
    const a = [];
    for (let k = 0; k < n; k++) {
      if (c === "a" && (k === 3 || k === 4)) { // indicateurs d'arc : un seul chiffre, parfois collé au suivant
        const t = toks[i];
        if (t.length > 1 && /^[01]/.test(t)) { a.push(Number(t[0])); toks[i] = t.slice(1); } else { a.push(Number(t)); i++; }
      } else a.push(num());
    }
    const X = v => (rel ? x + v : v), Y = v => (rel ? y + v : v);
    switch (c) {
      case "m": { const nx = X(a[0]), ny = Y(a[1]); parts.push(`M${r(nx)} ${r(ny)}`); x = sx = nx; y = sy = ny; cmd = rel ? "l" : "L"; break; }
      case "l": { x = X(a[0]); y = Y(a[1]); parts.push(`L${r(x)} ${r(y)}`); break; }
      case "h": { x = rel ? x + a[0] : a[0]; parts.push(`H${r(x)}`); break; }
      case "v": { y = rel ? y + a[0] : a[0]; parts.push(`V${r(y)}`); break; }
      case "c": parts.push(`C${r(X(a[0]))} ${r(Y(a[1]))} ${r(X(a[2]))} ${r(Y(a[3]))} ${r(X(a[4]))} ${r(Y(a[5]))}`); x = X(a[4]); y = Y(a[5]); break;
      case "s": case "q": parts.push(`${c.toUpperCase()}${r(X(a[0]))} ${r(Y(a[1]))} ${r(X(a[2]))} ${r(Y(a[3]))}`); x = X(a[2]); y = Y(a[3]); break;
      case "t": x = X(a[0]); y = Y(a[1]); parts.push(`T${r(x)} ${r(y)}`); break;
      case "a": { const nx = X(a[5]), ny = Y(a[6]); parts.push(`A${r(a[0])} ${r(a[1])} ${r(a[2])} ${a[3]} ${a[4]} ${r(nx)} ${r(ny)}`); x = nx; y = ny; break; }
    }
  }
  return parts.join("");
}

const ellipse = (cx, cy, rx, ry) => `M${r(cx - rx)} ${r(cy)}A${r(rx)} ${r(ry)} 0 1 0 ${r(cx + rx)} ${r(cy)}A${r(rx)} ${r(ry)} 0 1 0 ${r(cx - rx)} ${r(cy)}Z`;
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

/** SVG → { s: côté du carré, p: [[couleur, tracé, opacité]] } ; null si l'icône sort du cadre (dégradé, transformation…). */
function convert(svg) {
  if (/<use|linearGradient|radialGradient|transform=|<image|<text|clipPath/.test(svg)) return null;
  const s = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)?.[1] ?? 16), p = [], fills = [attrs(/<svg\b([^>]*)>/.exec(svg)?.[1] ?? "").fill];
  for (const m of svg.matchAll(/<(\/?)(g|path|circle|ellipse|rect)\b([^>]*?)(\/?)>/g)) {
    const [, close, name, rest, self] = m, a = attrs(rest);
    if (name === "g") { if (close) fills.pop(); else if (!self) fills.push(a.fill ?? fills.at(-1)); continue; }
    if (close) continue;
    const fill = a.fill ?? fills.at(-1) ?? "#000000";
    if (fill === "none" || a.stroke) { if (a.stroke) return null; continue; }
    const op = Number(a["fill-opacity"] ?? a.opacity ?? 1);
    let d;
    if (name === "path") d = absolute(a.d);
    else if (name === "circle") d = ellipse(+a.cx, +a.cy, +a.r, +a.r);
    else if (name === "ellipse") d = ellipse(+a.cx, +a.cy, +a.rx, +a.ry);
    else { const x = +(a.x ?? 0), y = +(a.y ?? 0), w = +a.width, h = +a.height; if (a.rx) return null; d = `M${r(x)} ${r(y)}H${r(x + w)}V${r(y + h)}H${r(x)}Z`; }
    p.push(op < 1 ? [fill, d, op] : [fill, d]);
  }
  return p.length ? { s, p } : null;
}

const icons = {}, skipped = [];
const need = new Set([theme.folder, theme.folderExpanded, theme.file]);
for (const k of ["folderNames", "folderNamesExpanded", "fileExtensions", "fileNames"]) for (const v of Object.values(theme[k] ?? {})) need.add(v);
for (const id of need) {
  if (!theme.iconDefinitions[id]) continue;
  const c = convert(readFileSync(iconFile(id), "utf8"));
  if (c) icons[id] = c; else skipped.push(id);
}

for (const [k, v] of Object.entries(theme.folderNamesExpanded ?? {})) if (icons[v] && v !== theme.folderNames[k] + "-open") console.warn(`dossier ouvert hors convention : ${k} → ${v}`);
const keep = map => Object.fromEntries(Object.entries(map ?? {}).filter(([k, v]) => icons[v] && /^[\x20-\x7e]+$/.test(k)).sort(([a], [b]) => a.localeCompare(b)));
const data = {
  folder: theme.folder, folderOpen: theme.folderExpanded, file: theme.file,
  folderNames: keep(theme.folderNames),
  fileExtensions: keep(theme.fileExtensions), fileNames: keep(theme.fileNames),
  icons: Object.fromEntries(Object.entries(icons).sort(([a], [b]) => a.localeCompare(b)))
};

const version = JSON.parse(readFileSync(join(ext, "package.json"), "utf8")).version;
writeFileSync(join(out, "icons.ts"), `// GÉNÉRÉ par scripts/gen-tree-icons.mjs — ne pas modifier à la main.
// Icônes de « Material Icon Theme » ${version} (licence MIT, voir ICONS-LICENSE.txt), converties en tracés pleins.
export interface IconShape { /** Côté du carré de dessin. */ s: number; /** [couleur, tracé absolu, opacité]. */ p: ([string, string] | [string, string, number])[] }
export interface IconTheme {
  folder: string; folderOpen: string; file: string;
  /** Nom de dossier → icône ; la version ouverte est « <icône>-open ». */
  folderNames: Record<string, string>;
  fileExtensions: Record<string, string>; fileNames: Record<string, string>;
  icons: Record<string, IconShape>;
}
export const ICON_THEME: IconTheme = ${JSON.stringify(data)};
`);
copyFileSync(join(ext, "LICENSE.txt"), join(out, "ICONS-LICENSE.txt"));
console.log(`${Object.keys(icons).length} icônes (${skipped.length} ignorées : ${skipped.slice(0, 8).join(", ")}…), ${(readFileSync(join(out, "icons.ts")).length / 1024).toFixed(0)} Ko`);
