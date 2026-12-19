import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument } from "../src/core/model/document.ts";
import { validateDocument } from "../src/core/model/validate.ts";
import { addCover, COVER_MODELS, coverArt, coverPreview } from "../src/core/cover/cover.ts";
import { aabb } from "../src/core/geometry/geometry.ts";
import { FONTS } from "./fonts.ts";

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
    assert.ok(JSON.stringify(objs).includes("MIPS32"), `${m.id} : titre`);
    for (const o of objs) {
      const b = aabb(o, o.rot), { w, h } = d.pages[0]!.size;
      assert.ok(b.x > -.5 && b.y > -.5 && b.x + b.w < w + .5 && b.y + b.h < h + .5, `${m.id} : objet hors page ${JSON.stringify(b)}`);
    }
    assert.ok(coverArt(m.id, info).length < 2_000_000, `${m.id} : image raisonnable`);
    assert.ok(coverPreview(m.id, info).includes("MIPS32"));
  }
});

test("page de garde : un titre très long est réduit pour tenir en deux lignes", () => {
  const d = createDocument("T");
  addCover(d, "ciel", { ...info, title: "Conception et vérification complète d'une unité de calcul MIPS32 à pipeline" }, asset, FONTS);
  const title = d.objects[d.pages[0]!.order[1]!]!;
  assert.ok((title.style.textSize as number) < 39 && title.y + title.h < 62, `${title.style.textSize} pt, bas à ${title.y + title.h}`);
});
