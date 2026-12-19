import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocument, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import {
  PITCH, blockMinSize, blockNaturalSize, blockProps, blockScene, fitBlock, ink, mix, portPlaces, validateBlock, type BlockProps, type Port
} from "../src/core/blocks/blocks.ts";
import { BLOCK_PRESETS, createBlock, newPort } from "../src/core/blocks/catalog.ts";
import { objectItem } from "../src/core/scene/scene.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function docWith(objs: SpecObject[]): SpecDocument {
  const d = createDocument("Blocs", NOW);
  const p = d.pages[0]!;
  for (const o of objs) { o.page = p.id; d.objects[o.id] = o; p.order.push(o.id); }
  return d;
}

const setPorts = (o: SpecObject, ports: Port[]) => { o.props = { ...o.props, ports }; };

test("catalogue : chaque modèle donne un bloc valide, en variante pleine et document", () => {
  const objs = BLOCK_PRESETS.flatMap((pr, i) => [
    createBlock(pr.id, "", 15, 15 + i * 40, FONTS),
    createBlock(pr.id, "", 110, 15 + i * 40, FONTS, { variant: "document" })
  ]);
  assert.deepEqual(validateDocument(docWith(objs)), []);
  for (const o of objs) {
    const ids = blockProps(o).ports.map(p => p.id);
    assert.equal(new Set(ids).size, ids.length, "identifiants de ports uniques");
  }
});

test("grille : un bloc posé sur la grille a tous ses ports sur la grille (pas de 5 mm)", () => {
  for (const pr of BLOCK_PRESETS) {
    const o = createBlock(pr.id, "", 17, 23, FONTS); // position arrondie au pas
    assert.equal(o.x % PITCH, 0);
    assert.equal(o.y % PITCH, 0);
    for (const pl of portPlaces(o)) {
      const onGrid = (v: number) => Math.abs(v / PITCH - Math.round(v / PITCH)) < 1e-9;
      // Côtés gauche/droit : la hauteur est sur la grille ; haut/bas : l'abscisse.
      // Bloc de 5 mm (entrée / sortie, cercle) : son port unique est au milieu (2,5 mm), hors grille.
      if ((pl.nx && o.h === PITCH) || (!pl.nx && o.w === PITCH)) continue;
      if (pl.nx) assert.ok(onGrid(o.y + pl.y), `${pr.id}.${pl.port.name} y=${o.y + pl.y}`);
      else assert.ok(onGrid(o.x + pl.x), `${pr.id}.${pl.port.name} x=${o.x + pl.x}`);
    }
  }
});

test("ports répartis régulièrement sur toute la hauteur, sur la grille ; côté le moins chargé centré", () => {
  const o = createBlock("custom", "", 0, 0, FONTS);
  setPorts(o, [0, 1].map(i => newPort({ name: `i${i}`, dir: "in", width: 1, side: "left" })).concat([newPort({ name: "y", dir: "out", width: 1, side: "right" })]));
  const n = blockNaturalSize(o, FONTS);
  for (const h of [n.h, n.h + 15, n.h + 40]) {
    const pl = portPlaces({ ...o, w: n.w, h }), ins = pl.filter(p => p.port.side === "left").map(p => p.y), out = pl.find(p => p.port.side === "right")!.y;
    assert.ok([...ins, out].every(v => Math.abs(v / 5 - Math.round(v / 5)) < 1e-6), `h=${h} : sur la grille`);
    const top = ins[0]!, bottom = h - ins[1]!; // marges en haut et en bas : groupe centré
    assert.ok(Math.abs(top - bottom) <= 5 + 1e-6, `h=${h} : marges équilibrées (${top} / ${bottom})`);
    assert.ok(Math.abs(out - (ins[0]! + ins[1]!) / 2) <= 2.5 + 1e-6, `h=${h} : sortie au milieu`);
  }
  // Deux blocs identiques alignés : fils droits.
  const a = createBlock("alu", "", 20, 40, FONTS), b = createBlock("alu", "", 100, 40, FONTS);
  assert.equal(a.y + portPlaces(a)[0]!.y, b.y + portPlaces(b)[0]!.y);
});

test("bloc compact : côtés opposés de parités différentes, chacun centré", () => {
  const o = createBlock("add", "", 0, 0, FONTS);
  setPorts(o, [0, 1, 2, 3].map(i => newPort({ name: `i${i}`, dir: "in", width: 1, side: "left" })).concat([0, 1, 2, 3, 4].map(i => newPort({ name: `o${i}`, dir: "out", width: 1, side: "right" }))));
  const n = blockNaturalSize(o, FONTS), pl = portPlaces({ ...o, ...n });
  for (const side of ["left", "right"]) {
    const ys = pl.filter(p => p.port.side === side).map(p => p.y);
    assert.equal(ys[0]!, n.h - ys[ys.length - 1]!, `${side} : centré`);
  }
});

test("taille confortable avec les ports et les noms ; fitBlock ne rétrécit jamais", () => {
  const o = createBlock("custom", "", 0, 0, FONTS);
  const n0 = blockNaturalSize(o, FONTS);
  const many = Array.from({ length: 8 }, (_, i) => newPort({ name: `in${i}`, dir: "in", width: 1, side: "left" }));
  setPorts(o, [...blockProps(o).ports, ...many]);
  assert.ok(blockNaturalSize(o, FONTS).h > n0.h, "plus de ports → plus haut (taille confortable)");
  o.props = { ...o.props, title: "un_nom_de_bloc_vraiment_tres_long_pour_voir" };
  assert.ok(blockNaturalSize(o, FONTS).w > n0.w, "nom long → plus large");
  const big = { ...o, w: 200, h: 200 };
  fitBlock(big, FONTS);
  assert.deepEqual([big.w, big.h], [200, 200], "une taille plus grande est conservée");
});

test("multiplexeur : ports de droite sur le côté court, port de sélection sur le biseau du bas", () => {
  const o = createBlock("mux2", "", 0, 0, FONTS);
  const s = Math.min(o.h * 0.2, o.w * 0.35);
  for (const pl of portPlaces(o)) {
    if (pl.port.side === "right") assert.ok(pl.y >= s && pl.y <= o.h - s, `${pl.port.name} entre les biseaux`);
    if (pl.port.side === "bottom") assert.ok(pl.y < o.h && pl.y > o.h - s, "sur le bord bas incliné");
  }
});

test("contraste automatique et mélange de couleurs", () => {
  assert.equal(ink("#1D4ED8"), "#FFFFFF");
  assert.equal(ink("#FEF3C7"), "#111827");
  assert.equal(ink("#FFFFFF"), "#111827");
  assert.equal(mix("#000000", "#FFFFFF", 0.5), "#808080");
});

test("scène : tracés M/L/C/Z, noms de ports et exposant de largeur de bus ; variantes distinctes", () => {
  const o = createBlock("ram", "", 0, 0, FONTS);
  const solid = blockScene(o, FONTS);
  for (const p of solid.paths) assert.match(p.d, /^[MLCZ0-9 .\-]+$/);
  const texts = solid.fragments.map(f => f.text);
  for (const t of ["RAM", "1024 × 32", "clk", "addr", "dout"]) assert.ok(texts.includes(t), t);
  const doc = blockScene({ ...o, props: { ...o.props, variant: "document" } }, FONTS);
  assert.notDeepEqual(doc.paths.map(p => p.fill), solid.paths.map(p => p.fill));
  // Titre sombre sur le corps clair en variante document, blanc sur l'aplat.
  assert.equal(doc.fragments.find(f => f.text === "RAM")!.color, "#1F2937");
  assert.equal(solid.fragments.find(f => f.text === "RAM")!.color, "#FFFFFF");
  // Texte blanc sur TOUS les aplats, même clairs (décalage ambre, comparaison cyan).
  for (const id of ["shl", "eq", "const", "input", "output"]) {
    const b = createBlock(id, "", 0, 0, FONTS);
    for (const f of blockScene(b, FONTS).fragments) assert.equal(f.color.slice(0, 7), f.font === "mono-regular" ? f.color.slice(0, 7) : "#FFFFFF", `${id} : ${f.text}`);
  }
  // Nom et symbole restent dans le bloc (les noms de ports s'écrivent à l'extérieur).
  for (const f of solid.fragments.filter(f => f.font !== "mono-regular")) assert.ok(f.x >= 0 && f.x < o.w && f.y > 0 && f.y < o.h, `${f.text} dans le bloc`);
  const it = objectItem(o, FONTS)!;
  assert.equal(it.kind, "block");
  assert.equal(it.h, o.h);
});

test("validation des blocs", () => {
  const ok = createBlock("alu", "", 0, 0, FONTS);
  assert.deepEqual(validateBlock(ok, "$"), []);
  const bad = (patch: Partial<BlockProps> | Record<string, unknown>, re: RegExp, style: Record<string, unknown> = {}) => {
    const errs = validateBlock({ props: { ...ok.props, ...patch }, style }, "$");
    assert.ok(errs.some(e => re.test(e)), JSON.stringify(errs));
  };
  const p0 = blockProps(ok).ports[0]!;
  bad({ category: "magic" }, /category/);
  bad({ variant: "neon" }, /variant/);
  bad({ form: "hex" }, /form/);
  bad({ ports: [p0, { ...p0 }] }, /en double/);
  bad({ ports: [{ ...p0, dir: "up" }] }, /dir/);
  bad({ ports: [{ ...p0, width: 0 }] }, /width/);
  bad({ ports: [{ ...p0, side: "middle" }] }, /side/);
  bad({ ports: "a,b" }, /liste/);
  bad({}, /color/, { color: "red" });
  assert.ok(validateDocument(docWith([{ ...ok, props: { ...ok.props, title: 3 } }])).some(e => /title/.test(e)));
});

test("PDF : blocs exportés, titres et noms de ports en texte réel", async () => {
  const objs = [createBlock("uart", "", 20, 20, FONTS), createBlock("fifo", "", 110, 20, FONTS, { variant: "document" }), createBlock("mux2", "", 20, 80, FONTS)];
  const bytes = await exportPdf(docWith(objs), FONT_BYTES, { date: new Date(NOW) });
  assert.ok(bytes.length < 80_000);
  if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) return;
  const dir = mkdtempSync(join(tmpdir(), "spec-blocks-"));
  try {
    const file = join(dir, "b.pdf");
    writeFileSync(file, bytes);
    const txt = execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
    for (const w of ["UART TX", "115 200 bauds", "wr_clk", "empty", "m1", "sel"]) assert.ok(txt.includes(w), `« ${w} » extrait du PDF`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("aucune taille minimale : un bloc réduit garde des ports distincts sur son contour, le titre se resserre", () => {
  for (const id of ["custom", "reg", "add", "input", "mux", "ram"]) {
    const o = createBlock(id, "", 0, 0, FONTS);
    assert.deepEqual(blockMinSize(o), { w: 2, h: 2 });
    for (const [w, h] of [[4, 3], [8, 6], [o.w, o.h]] as [number, number][]) {
      const small = { ...o, w, h };
      const pl = portPlaces(small);
      assert.equal(new Set(pl.map(p => `${p.x.toFixed(3)},${p.y.toFixed(3)}`)).size, pl.length, `${id} ${w}×${h} : ports distincts`);
      for (const p of pl) assert.ok(p.x >= -1e-6 && p.x <= w + 1e-6 && p.y >= -1e-6 && p.y <= h + 1e-6, `${id} ${w}×${h} : port sur le bloc`);
      assert.ok(blockScene(small, FONTS).paths.length > 0);
    }
  }
  const big = createBlock("custom", "", 0, 0, FONTS);
  const t = blockScene({ ...big, w: 20 }, FONTS).fragments.find(f => f.text === blockProps(big).title)!;
  const t0 = blockScene(big, FONTS).fragments.find(f => f.text === blockProps(big).title)!;
  assert.ok(t.size <= t0.size);
  // Taille confortable : les ports restent sur la grille de 5 mm.
  for (const p of portPlaces(big)) assert.equal(p.y % 5, 0);
});

test("portes logiques (option) : symbole normalisé, bulle d'inversion, ports sur la grille, validation", async () => {
  const { GATES } = await import("../src/core/blocks/blocks.ts");
  for (const [g] of GATES) {
    const o = createBlock(g === "not" || g === "buf" ? "not" : "and", "", 0, 0, FONTS);
    o.props = { ...o.props, gate: g, form: "rect" };
    Object.assign(o, blockNaturalSize(o, FONTS));
    assert.equal(o.w % PITCH, 0); assert.equal(o.h % PITCH, 0);
    for (const pl of portPlaces(o)) { assert.equal(pl.y % PITCH, 0, `${g} : port sur la grille`); assert.ok(pl.x === 0 || pl.x === o.w); }
    const sc = blockScene(o, FONTS);
    for (const p of sc.paths) assert.match(p.d, /^[MLCZ0-9 .\-]+$/);
    const bubble = sc.paths.some(p => p.fill === "#FFFFFF" && p.width === 0.4);
    assert.equal(bubble, ["nand", "nor", "xnor", "not"].includes(g), `${g} : bulle`);
    assert.ok(!sc.fragments.some(f => f.text === "&"), "pas de symbole texte sur une porte");
    assert.deepEqual(validateBlock(o, "$"), []);
  }
  const bad = createBlock("gate", "", 0, 0, FONTS);
  bad.props = { ...bad.props, gate: "maybe" };
  assert.ok(validateBlock(bad, "$").some(e => e.includes("gate")));
});

test("réduction progressive : ports répartis régulièrement, sortie unique en face du milieu des entrées", () => {
  const o = createBlock("custom", "", 0, 0, FONTS);
  setPorts(o, [0, 1, 2, 3].map(i => newPort({ name: `i${i}`, dir: "in", width: 1, side: "left" })).concat([newPort({ name: "y", dir: "out", width: 1, side: "right" })]));
  for (let h = 34; h >= 8; h -= 2) { // en dessous de 8 mm, 4 ports ne tiennent plus sur la grille : répartis librement
    const pl = portPlaces({ ...o, w: 30, h });
    const ins = pl.filter(p => p.port.side === "left").map(p => p.y), out = pl.find(p => p.port.side === "right")!.y;
    const gaps = ins.slice(1).map((v, i) => v - ins[i]!);
    assert.ok(gaps.every(g => Math.abs(g - gaps[0]!) < 0.02), `h=${h} : écarts égaux`);
    assert.ok(Math.abs(out - (ins[0]! + ins[3]!) / 2) < 0.05 || h >= 30, `h=${h} : sortie au milieu des entrées`);
    assert.ok(ins.every(v => v > 0 && v < h));
    // Sur la grille (5, 2,5 ou 1 mm) : alignés sur les ports des blocs voisins posés au millimètre.
    assert.ok([...ins, out].every(v => Math.abs(v * 2 - Math.round(v * 2)) < 1e-6 || Math.abs(v - Math.round(v)) < 1e-6), `h=${h} : ports sur la grille`);
  }
  const add = createBlock("add", "", 0, 0, FONTS);
  for (const h of [16, 12, 8]) {
    const pl = portPlaces({ ...add, h });
    const ins = pl.filter(p => p.port.side === "left").map(p => p.y), out = pl.find(p => p.port.side === "right")!.y;
    assert.ok(Math.abs(out - (ins[0]! + ins[1]!) / 2) < 0.05, `additionneur h=${h} : sortie centrée`);
  }
});

test("nom sur plusieurs lignes : une ligne de texte par ligne, centré, bloc assez haut", () => {
  const o = createBlock("filter", "", 0, 0, FONTS);
  const one = blockScene(o, FONTS).fragments.filter(f => f.font === "mono-bold");
  assert.equal(one.length, 1);
  o.props = { ...o.props, title: "Convertisseur\nA/N" };
  const lines = blockScene(o, FONTS).fragments.filter(f => f.font === "mono-bold");
  assert.deepEqual(lines.map(f => f.text), ["Convertisseur", "A/N"]);
  assert.ok(lines[1]!.y > lines[0]!.y, "deuxième ligne dessous");
  const cx = (f: typeof lines[number]) => f.x + FONTS["mono-bold"].advance(f.text) / FONTS["mono-bold"].unitsPerEm * f.size / 2;
  assert.ok(Math.abs(cx(lines[0]!) - cx(lines[1]!)) < 0.01, "lignes centrées sur le même axe");
  o.props = { ...o.props, title: "a\nb\nc\nd\ne" };
  assert.ok(blockNaturalSize(o, FONTS).h >= 20, "cinq lignes : hauteur suffisante");
});
