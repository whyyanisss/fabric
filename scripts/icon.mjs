// Icône de Fabric (npm run icon) : la flèche ❯ du bouton « fabric », dans ses couleurs claires et sombres. Un seul dessin,
// d'où sortent toutes les tailles ; en petit, la flèche prend plus de place dans la tuile.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initWasm, Resvg } from "@resvg/resvg-wasm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Couleurs du lanceur (sdk/theme.css) : fond et contour du bouton, flèche. */
const LIGHT = { paper: "#fcfcfb", edge: "#dededa", mark: "#b4472f" };
const DARK = { paper: "#141416", edge: "#2e2e33", mark: "#d97c66" };

/** La flèche telle que la police du lanceur la dessine, autour de son centre : 300 × 491. */
const MARK = "M-150-245.5H-24L150-3V3L-24 245.5H-150L24 3V-3Z";

export function svg(theme, small = false) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect x="${small ? 16 : 24}" y="${small ? 16 : 24}" width="${small ? 992 : 976}" height="${small ? 992 : 976}" rx="208" fill="${theme.paper}" stroke="${theme.edge}" stroke-width="${small ? 32 : 16}"/><path transform="translate(524 512) scale(${small ? 1.32 : 1.12})" fill="${theme.mark}" d="${MARK}"/></svg>\n`;
}

/** Windows : chaque taille en PNG, y compris celles des écrans à 125, 150 et 200 %. */
function ico(sizes, png) {
  const files = sizes.map(png), head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  sizes.forEach((s, i) => {
    const o = 6 + 16 * i;
    head[o] = head[o + 1] = s % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(files[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += files[i].length;
  });
  return Buffer.concat([head, ...files]);
}

/** macOS : une suite de PNG étiquetés. */
function icns(png) {
  const chunk = (type, data) => { const h = Buffer.alloc(8); h.write(type, "latin1"); h.writeUInt32BE(data.length + 8, 4); return Buffer.concat([h, data]); };
  return chunk("icns", Buffer.concat(Object.entries({ ic11: 32, ic12: 64, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512, ic10: 1024 }).map(([type, s]) => chunk(type, png(s)))));
}

/* node scripts/icon.mjs [dossier d'essai] : sans dossier, remplace les icônes du projet. */
const trial = process.argv[2], icons = trial ? resolve(trial) : join(root, "src-tauri/icons"), hub = trial ? icons : join(root, "hub");
mkdirSync(icons, { recursive: true });
await initWasm(readFileSync(join(root, "node_modules/@resvg/resvg-wasm/index_bg.wasm")));
const render = (drawing, s) => Buffer.from(new Resvg(drawing, { fitTo: { mode: "width", value: s } }).render().asPng());
const png = s => render(svg(LIGHT, s <= 64), s);
const out = { "32x32": 32, "64x64": 64, "128x128": 128, "128x128@2x": 256, icon: 512, StoreLogo: 50 };
for (const s of [30, 44, 71, 89, 107, 142, 150, 284, 310]) out[`Square${s}x${s}Logo`] = s;
for (const [name, s] of Object.entries(out)) writeFileSync(join(icons, `${name}.png`), png(s));
const win = ico([16, 20, 24, 32, 40, 48, 64, 96, 128, 256], png);
writeFileSync(join(icons, "icon.ico"), win);
writeFileSync(join(hub, "icon.ico"), win);
writeFileSync(join(icons, "icon.icns"), icns(png));
writeFileSync(join(icons, "fabric.svg"), svg(LIGHT));
writeFileSync(join(hub, "icon.svg"), svg(LIGHT));
// Fenêtre et barre des tâches : toujours affichées en petit.
writeFileSync(join(hub, "window.png"), render(svg(LIGHT, true), 256));
writeFileSync(join(hub, "window-dark.png"), render(svg(DARK, true), 256));
if (trial) writeFileSync(join(icons, "dark.png"), render(svg(DARK), 512));
