// Icône de Fabric : un seul dessin, d'où sortent toutes les tailles (npm run icon). Trois plaques l'une derrière l'autre ;
// celle de devant est un verre dépoli qui laisse deviner les autres. Sombre et claire, selon le thème. Aux petites
// tailles, les plaques occupent plus de place dans la tuile.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { initWasm, Resvg } from "@resvg/resvg-wasm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const DARK = {
  tile: [[0, "#303030"], [.3, "#212121"], [.66, "#040404"], [1, "#000"]],
  edge: [[0, "#8d8d8d"], [.35, "#4a4a4a"], [.6, "#3a3a3a"], [1, "#747474"]],
  back: [[0, "#7b7b7b"], [.4, "#686868"], [.75, "#333"]], middle: [[0, "#b4b4b4"], [1, "#d2d2d2"]],
  glass: [[0, "#363637"], [.5, "#272728"], [1, "#1b1b1b"]],
  through: "#d0d0d1", warm: "#b98352", rim: "#fff", line: "#e9e9e9", shade: .55
};
const LIGHT = {
  tile: [[0, "#fff"], [.5, "#f3f3f5"], [1, "#dedee3"]],
  edge: [[0, "#fff"], [.5, "#d3d3d9"], [1, "#b9b9c1"]],
  back: [[0, "#b9b9bf"], [.4, "#adadb4"], [.75, "#7f7f88"]], middle: [[0, "#5d5d63"], [1, "#3c3c41"]],
  glass: [[0, "#fff"], [.5, "#f4f4f6"], [1, "#e6e6eb"]],
  through: "#434348", warm: "#d08a4c", rim: "#fff", line: "#fff", shade: .3
};

const stops = list => list.map(([at, colour, alpha = 1]) => `<stop offset="${at}" stop-color="${colour}" stop-opacity="${alpha}"/>`).join("");
const down = (id, list) => `<linearGradient id="${id}" x2="0" y2="1">${stops(list)}</linearGradient>`;
const blur = (id, by) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-290" y="-290" width="580" height="580"><feGaussianBlur stdDeviation="${by}"/></filter>`;

/** Tuile aux coins continus : une superellipse, comme celles du système. */
const TILE = `M${Array.from({ length: 180 }, (_, n) => [Math.cos, Math.sin].map(f => f(n * Math.PI / 90)).map(v => (Math.sign(v) * 276 * Math.abs(v) ** .42).toFixed(1)).join(" ")).join("L")}Z`;
/** Plaque de devant, vue de biais. */
const GLASS = "M-25-141C-25-172 4-191 33-179L125-139Q150-127 150-100V110Q150 137 125 148L33 183C4 194-25 174-25 146Z";
/** Ce que le verre laisse deviner des plaques de derrière. */
const THROUGH = "M-50-150-20-118C8-62 88-42 88 0S8 62-20 122L-50 155Z";

function svg(c, scale = 1) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-284 -284 568 568"><defs>
${down("tile", c.tile)}${down("middle", c.middle)}${down("glass", c.glass)}
<linearGradient id="edge" x2="1" y2="1">${stops(c.edge)}</linearGradient><linearGradient id="back">${stops(c.back)}</linearGradient>
<linearGradient id="rim" gradientUnits="userSpaceOnUse" x1="150" y1="-150" x2="0" y2="40">${stops([[0, c.rim, .06], [.25, c.rim, .18], [.46, c.rim, .95], [1, c.rim, .9]])}</linearGradient>
${blur("soft", 9)}${blur("glow", 5)}${blur("cast", 12)}<clipPath id="pane"><path d="${GLASS}"/></clipPath><clipPath id="inside"><path d="${TILE}"/></clipPath></defs>
<path d="${TILE}" fill="url(#tile)"/><path d="${TILE}" fill="none" stroke="url(#edge)" stroke-width="12" clip-path="url(#inside)"/>
<g${scale === 1 ? "" : ` transform="scale(${scale})"`}>
<rect x="-149" y="-82" width="84" height="168" rx="41" fill="url(#back)" stroke="${c.line}" stroke-opacity=".45" stroke-width="2"/>
<rect x="-87" y="-124" width="84" height="249" rx="42" fill="url(#middle)" stroke="${c.line}" stroke-width="3"/>
<path d="${GLASS}" fill="#000" opacity="${c.shade}" filter="url(#cast)"/>
<path d="${GLASS}" fill="none" stroke="url(#rim)" stroke-opacity=".6" stroke-width="5" filter="url(#glow)"/>
<path d="${GLASS}" fill="url(#glass)"/>
<g clip-path="url(#pane)"><g filter="url(#soft)"><path d="${THROUGH}" fill="${c.warm}" transform="translate(7 0) scale(1 1.12)" opacity=".5"/><path d="${THROUGH}" fill="${c.through}"/><ellipse cx="156" cy="0" rx="22" ry="52" fill="${c.warm}"/></g>
<path d="${GLASS}" fill="none" stroke="url(#rim)" stroke-width="14" filter="url(#glow)"/><path d="${GLASS}" fill="none" stroke="url(#rim)" stroke-width="5"/></g>
</g></svg>\n`;
}

/** Le dessin à `size` pixels. */
const png = (c, size) => Buffer.from(new Resvg(svg(c, size <= 24 ? 1.36 : size <= 48 ? 1.22 : 1), { fitTo: { mode: "width", value: size } }).render().asPng());

/** .ico : en-tête, une entrée de 16 octets par taille, puis les PNG. */
function ico(sizes) {
  const images = sizes.map(s => png(DARK, s)), head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = s % 256;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(images[i].length, e + 8);
    head.writeUInt32LE(at, e + 12);
    at += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

/** .icns : une suite de blocs « type, longueur, PNG ». */
function icns(types) {
  const block = (type, data) => { const h = Buffer.alloc(8); h.write(type, "latin1"); h.writeUInt32BE(data.length + 8, 4); return Buffer.concat([h, data]); };
  return block("icns", Buffer.concat(Object.entries(types).map(([type, size]) => block(type, png(DARK, size)))));
}

await initWasm(readFileSync(join(root, "node_modules/@resvg/resvg-wasm/index_bg.wasm")));
const hub = (name, data) => writeFileSync(join(root, "hub", name), data);
const tauri = (name, data) => writeFileSync(join(root, "src-tauri/icons", name), data);

hub("icon.svg", svg(LIGHT));
hub("icon-dark.svg", svg(DARK));
hub("icon.png", png(LIGHT, 256));
hub("icon-dark.png", png(DARK, 256));
// Hors de l'app (raccourci, installeur), l'icône ne suit pas le thème : la sombre.
tauri("fabric.svg", svg(DARK));
tauri("icon.png", png(DARK, 512));
for (const s of [32, 64, 128]) tauri(`${s}x${s}.png`, png(DARK, s));
tauri("128x128@2x.png", png(DARK, 256));
for (const s of [30, 44, 71, 89, 107, 142, 150, 284, 310]) tauri(`Square${s}x${s}Logo.png`, png(DARK, s));
tauri("StoreLogo.png", png(DARK, 50));
const windows = ico([16, 24, 32, 48, 64, 256]);
hub("icon.ico", windows);
tauri("icon.ico", windows);
tauri("icon.icns", icns({ ic07: 128, ic08: 256, ic09: 512, ic10: 1024 }));
console.log("Icône : hub/ et src-tauri/icons/ à jour.");
