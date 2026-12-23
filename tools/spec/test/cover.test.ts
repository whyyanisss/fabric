import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument } from "../src/core/model/document.ts";
import { validateDocument } from "../src/core/model/validate.ts";
import { addCover, COVER_MODELS, coverArt, coverPreview, PALETTES } from "../src/core/cover/cover.ts";
import { aabb } from "../src/core/geometry/geometry.ts";
import { FONT_BYTES, FONTS } from "./fonts.ts";
import { flatten, refract } from "../src/core/cover/verre.ts";
import { outlinesFromBytes } from "../src/export/glyphs.ts";

const info = { title: "Unité de calcul MIPS32", author: "Auteur", date: "19 décembre 2026", seed: 12 };
const asset = { id: "a_cover", mime: "image/svg+xml", path: "t.assets/cover.svg" };

test("page de garde : chaque modèle ajoute une première page valide, peinture verrouillée et textes modifiables", () => {
  for (const m of COVER_MODELS) {
    const d = createDocument("T");
    const id = addCover(d, m.id, info, asset, FONTS);
    assert.equal(d.pages[0]!.id, id, m.id);
    assert.equal(d.pages.length, 2);
    assert.deepEqual(validateDocument(d), [], m.id);
    const objs = d.pages[0]!.order.map(o => d.objects[o]!);
    assert.equal(objs[0]!.type, "image");
    assert.equal(objs[0]!.locked, true);
    assert.ok(objs.length > 1 && objs.slice(1).every(o => o.type === "text" && o.h > 0), m.id);
    /* « Verre » dessine le titre dans l'image : il n'a pas de zone de texte à part. */
    if (m.id !== "verre") assert.ok(JSON.stringify(objs).includes("MIPS32"), `${m.id} : titre`);
    for (const o of objs) {
      const b = aabb(o, o.rot), { w, h } = d.pages[0]!.size;
      assert.ok(b.x > -.5 && b.y > -.5 && b.x + b.w < w + .5 && b.y + b.h < h + .5, `${m.id} : objet hors page ${JSON.stringify(b)}`);
    }
    assert.ok(coverArt(m.id, info).length < 2_000_000, `${m.id} : image raisonnable`);
    assert.ok(coverPreview(m.id, info).includes("MIPS32"), `${m.id} : aperçu`);
  }
});

test("page de garde : un titre très long est réduit pour tenir en deux lignes", () => {
  const d = createDocument("T");
  addCover(d, "ciel", { ...info, title: "Conception et vérification complète d'une unité de calcul MIPS32 à pipeline" }, asset, FONTS);
  const title = d.objects[d.pages[0]!.order[1]!]!;
  assert.ok((title.style.textSize as number) < 39 && title.y + title.h < 62, `${title.style.textSize} pt, bas à ${title.y + title.h}`);
});

test("page de garde « Tranche » : mentions vides absentes, textes sans chevauchement, titre court ou long", () => {
  const plain = COVER_MODELS.filter(m => m.id === "tranche");
  assert.equal(plain.length, 1);
  for (const m of plain) for (const title of ["UART", info.title, "Conception et vérification complète d'une unité de calcul MIPS32 à pipeline"]) {
    const full = { ...info, title, subtitle: "Architecture, réalisation et mesures sur carte FPGA", kind: "Spécification", supervisor: "Prénom Nom", version: "1.2" };
    const d = createDocument("T");
    addCover(d, m.id, full, asset, FONTS);
    const texts = d.pages[0]!.order.slice(1).map(o => d.objects[o]!);
    for (const word of ["Spécification", "Encadrant", "1.2"]) assert.ok(JSON.stringify(texts).includes(word), `${m.id} : ${word}`);
    /* Rectangle de l'encre : hauteur de la zone, largeur utile seulement pour les textes bornés. */
    texts.forEach((a, i) => texts.slice(i + 1).forEach(b => {
      const over = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const beside = a.x + a.w <= b.x + 6 || b.x + b.w <= a.x + 6 || a.y === b.y;
      assert.ok(over < 1.5 || beside, `${m.id} « ${title} » : ${JSON.stringify([a.props.content, b.props.content])} (${over.toFixed(1)} mm)`);
    }));
    const bare = coverPreview(m.id, { ...info, title });
    assert.doesNotMatch(bare, /Encadrant|Version|undefined|NaN/, m.id);
  }
});

test("page de garde : la palette choisie change la peinture, « Du modèle » garde la sienne", () => {
  for (const m of COVER_MODELS) {
    const own = coverArt(m.id, info);
    assert.equal(coverArt(m.id, { ...info, palette: m.palette }), own, m.id);
    assert.notEqual(coverArt(m.id, { ...info, palette: m.palette === "foret" ? "braise" : "foret" }), own, m.id);
    for (const palette of PALETTES) {
      const d = createDocument("T");
      addCover(d, m.id, { ...info, palette: palette.id }, asset, FONTS);
      assert.deepEqual(validateDocument(d), [], `${m.id} ${palette.id}`);
      assert.doesNotMatch(coverPreview(m.id, { ...info, palette: palette.id }), /NaN|undefined/, `${m.id} ${palette.id}`);
    }
  }
});

test("page de garde : « Autre tirage » change la composition, et chaque tirage reste une page valide", () => {
  for (const m of COVER_MODELS) {
    const seen = new Set<string>();
    for (let n = 0; n < 12; n++) {
      const draw = { ...info, seed: 12 + 31 * n };
      const art = coverArt(m.id, draw);
      assert.doesNotMatch(art, /NaN|undefined|Infinity/, `${m.id} tirage ${n}`);
      assert.ok(art.length < 2_000_000, `${m.id} tirage ${n} : image raisonnable`);
      seen.add(art);
      const d = createDocument("T");
      addCover(d, m.id, draw, asset, FONTS);
      assert.deepEqual(validateDocument(d), [], `${m.id} tirage ${n}`);
    }
    assert.equal(seen.size, 12, `${m.id} : tirages identiques`);
  }
});


test("page de garde « Verre » : le titre est tracé puis déformé, sans rien déplacer au bord de la goutte", () => {
  const draw = outlinesFromBytes(FONT_BYTES);
  const outline = (text: string, size: number) => draw("sans-semibold", text, size);
  const drop = { x: 100, y: 100, r: 50, a: 0, b: 0, twist: .3 };
  assert.deepEqual(refract(drop, 1.5)([200, 100]), [200, 100]);
  assert.ok(refract(drop, 1.5)([120, 100])[0] !== 120, "grossi à l'intérieur");
  assert.equal(flatten("M0 0L10 0C10 5 10 5 10 10Z", 1)[0]!.length > 25, true);
  for (const title of ["glass.", "Unité de calcul MIPS32", "Conception et vérification complète d'une unité de calcul à pipeline"]) {
    const art = coverArt("verre", { ...info, title, outline });
    assert.doesNotMatch(art, /NaN|undefined|Infinity|<text/, title);
    assert.ok(art.length < 2_000_000, `${title} : ${art.length}`);
  }
});
