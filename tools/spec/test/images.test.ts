import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import { createDocument, newId, validateDocument } from "../src/core/model/index.ts";
import { createImage, cropTo, dragCrop, fullBox, imageSize } from "../src/core/images/image.ts";
import { layoutTextObject, objectItem, pageScene } from "../src/core/scene/scene.ts";
import { pageSvg } from "../src/export/svg.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { initPng, rasterizeSvgImage, svgToPng } from "../src/export/png.ts";
import { pickFont } from "../src/core/text/fonts.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const PNG = new Uint8Array(readFileSync("test/references/reference.png"));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#1D4ED8"/></svg>';

function docWithImages() {
  const d = createDocument("Images");
  const page = d.pages[0]!;
  const a1 = { id: "a_png", mime: "image/png", path: "doc.assets/a.png" }, a2 = { id: "a_svg", mime: "image/svg+xml", path: "doc.assets/b.svg" };
  d.assets[a1.id] = a1; d.assets[a2.id] = a2;
  const i1 = createImage(page.id, a1, 20, 20, 80, 113), i2 = createImage(page.id, a2, 110, 20, 40, 20);
  for (const o of [i1, i2]) { d.objects[o.id] = o; page.order.push(o.id); }
  return { d, i1, i2 };
}

test("image : taille à 96 ppp ramenée à la largeur utile, validation de la ressource", () => {
  assert.deepEqual(imageSize(96, 48, 200), { w: 25, h: 13 }, "millimètres entiers");
  assert.deepEqual(imageSize(1920, 1080, 180), { w: 180, h: 101 });
  const { d, i1 } = docWithImages();
  assert.deepEqual(validateDocument(d), []);
  d.objects[i1.id]!.props = { asset: "a_absente" };
  assert.ok(validateDocument(d).some(e => e.includes("props.asset")));
  const bad = createDocument("x");
  bad.assets["a_x"] = { id: "a_x", mime: "image/png", path: "../hors.png" };
  assert.ok(validateDocument(bad).some(e => e.includes("path")));
});

test("image : SVG (href data:) et PDF (PNG incorporé, SVG rastérisé) ; fichier absent → cadre barré", async () => {
  const { d } = docWithImages();
  const page = d.pages[0]!;
  const href = (id: string) => (id === "a_png" ? `data:image/png;base64,${Buffer.from(PNG).toString("base64")}` : null);
  const svg = pageSvg(d, page, FONTS, { textMode: "text", assetHref: href });
  assert.equal((svg.match(/<image /g) ?? []).length, 1);
  assert.ok(svg.includes('stroke="#9CA3AF"'), "SVG absent : cadre barré");
  await initPng(readFileSync("../../node_modules/@resvg/resvg-wasm/index_bg.wasm"));
  const png = await svgToPng(pageSvg(d, page, FONTS, { textMode: "text", assetHref: href, background: "#FFFFFF" }), 30);
  assert.ok(png.width > 0);
  const bytes = await exportPdf(d, FONT_BYTES, {
    asset: id => (id === "a_png" ? { bytes: PNG, mime: "image/png" } : id === "a_svg" ? { bytes: new TextEncoder().encode(SVG), mime: "image/svg+xml" } : null),
    rasterizeSvg: (s, w) => rasterizeSvgImage(s, w)
  });
  const pdf = await PDFDocument.load(bytes);
  const xo = pdf.getPages()[0]!.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  assert.equal(xo.keys().length, 2, "deux images incorporées");
  assert.equal(pageScene(d, page, FONTS).filter(it => it.images?.length).length, 2);
});

test("zone de texte : corps, police supplémentaire et couleur propres", () => {
  const d = createDocument("T");
  const o = { id: newId("o"), page: d.pages[0]!.id, type: "text", x: 0, y: 0, w: 100, h: 0, rot: 0, locked: false, hidden: false, group: null,
    props: { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Bascule D et horloge système" }] }, { type: "paragraph", content: [{ type: "text", text: "assign", marks: [{ type: "code" }] }] }] } }, style: {} };
  const base = layoutTextObject(o, FONTS);
  const big = layoutTextObject({ ...o, style: { textSize: 21 } }, FONTS);
  assert.ok(Math.abs(big.fragments[0]!.size - base.fragments[0]!.size * 2) < 1e-9, "21 pt = 2 × 10,5 pt");
  assert.ok(big.height > base.height * 1.9);
  const x1 = layoutTextObject({ ...o, style: { font: "x1", textColor: "#1D4ED8" } }, FONTS);
  assert.equal(x1.fragments[0]!.font, pickFont("x1", 400, false));
  assert.equal(x1.fragments[0]!.color, "#1D4ED8");
  assert.ok(x1.fragments.some(f => f.font.startsWith("mono-")), "le code reste en police de code");
  assert.equal(objectItem({ ...o, style: { font: "x2" } }, FONTS)!.fragments[0]!.font, "x2-regular");
});

test("recadrage : l'image ne bouge pas sur la page, même tournée, et se retrouve entière", () => {
  const { d, i1 } = docWithImages(), o = d.objects[i1.id]!;
  cropTo(o, { x: 0.25, y: 0, w: 0.5, h: 0.5 });
  assert.deepEqual([o.x, o.y, o.w, o.h], [40, 20, 40, 56.5]);
  assert.deepEqual(validateDocument(d), []);
  assert.deepEqual(fullBox(o), { x: 20, y: 20, w: 80, h: 113 });
  o.rot = 30;
  const before = fullBox(o);
  cropTo(o, { x: 0.1, y: 0.2, w: 0.3, h: 0.6 });
  const after = fullBox(o);
  for (const k of ["x", "y", "w", "h"] as const) assert.ok(Math.abs(before[k] - after[k]) < 1e-9, k);
  cropTo(o, { x: 0, y: 0, w: 1, h: 1 });
  assert.equal("crop" in o.props, false);
  o.props.crop = { x: 0.5, y: 0, w: 0.8, h: 1 };
  assert.ok(validateDocument(d).some(e => e.includes("props.crop")));
});

test("recadrage : le cadre tiré reste dans l'image et garde une taille minimale", () => {
  const c = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, min = { w: 0.125, h: 0.125 };
  assert.deepEqual(dragCrop(c, "nw", -1, -1, min), { x: 0, y: 0, w: 0.75, h: 0.75 });
  assert.deepEqual(dragCrop(c, "e", -1, 1, min), { x: 0.25, y: 0.25, w: 0.125, h: 0.5 });
  assert.deepEqual(dragCrop(c, "", 1, -1, min), { x: 0.5, y: 0, w: 0.5, h: 0.5 });
});

test("recadrage : PNG et PDF ne montrent que la partie choisie", async () => {
  const two = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="#FF0000"/><rect x="20" width="20" height="20" fill="#0000FF"/></svg>';
  const { d, i1, i2 } = docWithImages(), page = d.pages[0]!;
  delete d.objects[i1.id];
  page.order = [i2.id];
  cropTo(d.objects[i2.id]!, { x: 0.5, y: 0, w: 0.5, h: 1 });
  await initPng(readFileSync("../../node_modules/@resvg/resvg-wasm/index_bg.wasm")).catch(() => {}); // déjà prêt
  const svg = pageSvg(d, page, FONTS, { textMode: "text", assetHref: () => `data:image/svg+xml;base64,${Buffer.from(two).toString("base64")}`, background: "#FFFFFF" });
  assert.match(svg, /<svg x="0" y="0" width="20" height="20" overflow="hidden"><image x="-20" y="0" width="40"/);
  assert.ok((await svgToPng(svg, 30)).width > 0);
  let asked = 0;
  const bytes = await exportPdf(d, FONT_BYTES, {
    asset: () => ({ bytes: new TextEncoder().encode(two), mime: "image/svg+xml" }),
    rasterizeSvg: (s, w) => { asked = w; return rasterizeSvgImage(s, w); }
  });
  assert.ok(Math.abs(asked - 40) < 1e-9, "rendue à la taille de l'image entière");
  assert.ok((await PDFDocument.load(bytes)).getPageCount() > 0);
});
