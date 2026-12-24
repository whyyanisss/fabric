import { migrate } from "../src/core/model/migrate.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocument, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import {
  PITCH, blockMinSize, blockNaturalSize, blockTightSize, blockProps, blockScene, fitBlock, ink, mix, portPlaces, validateBlock, type BlockProps, type Port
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
      // Bloc simple de 10 mm : ses deux ports d'un côté sont à 2,5 et 7,5 mm.
      if ((pl.nx ? o.h : o.w) === 2 * PITCH && blockProps(o).ports.filter(q => q.side === pl.port.side).length === 2) continue;
      // Registre de 15 mm : D et Q au milieu (7,5 mm), en face du second port d'un bloc de 10 mm.
      if (pr.id === "reg") continue;
      if (pl.nx) assert.ok(onGrid(o.y + pl.y), `${pr.id}.${pl.port.name} y=${o.y + pl.y}`);
      else assert.ok(onGrid(o.x + pl.x), `${pr.id}.${pl.port.name} x=${o.x + pl.x}`);
    }
  }
});

test("redimensionner garde chaque port à la même fraction de son côté, sans saut", () => {
  const o = createBlock("custom", "", 0, 0, FONTS);
  setPorts(o, [0, 1].map(i => newPort({ name: `i${i}`, dir: "in", width: 1, side: "left" })).concat([newPort({ name: "y", dir: "out", width: 1, side: "right" })]));
  for (let h = 60; h >= 4; h -= 1) {
    const pl = portPlaces({ ...o, w: 20, h });
    [0.25, 0.75, 0.5].forEach((f, i) => assert.ok(Math.abs(pl[i]!.y - f * h) <= 0.005 + 1e-9, `h=${h}, port ${i} : ${pl[i]!.y}`));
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
    assert.ok(Math.abs(ys[0]! - (n.h - ys[ys.length - 1]!)) < 1e-6, `${side} : centré`);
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
  assert.equal(doc.fragments.find(f => f.text === "RAM")!.color, "#000000");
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

test("variante document : noir et blanc seulement, coins vifs, même avec une couleur réglée", () => {
  for (const pr of BLOCK_PRESETS) {
    const o = createBlock(pr.id, "", 0, 0, FONTS, { variant: "document" });
    if (blockProps(o).symbol) continue; // symboles analogiques : sans variante
    for (const category of [blockProps(o).category, "subsystem"]) {
      const s = blockScene({ ...o, props: { ...o.props, category }, style: { ...o.style, color: "#DC2626" } }, FONTS);
      const colors = [...s.paths.flatMap(p => [p.fill, p.stroke]), ...s.fragments.map(f => f.color)];
      for (const c of colors) assert.ok(c === null || c === "#000000" || c === "#FFFFFF", `${pr.id} : ${c}`);
      assert.ok(s.paths.every(p => p.opacity === 1 && p.fillOpacity === 1), pr.id);
    }
    if (blockProps(o).form === "rect" && !blockProps(o).gate) assert.doesNotMatch(blockScene(o, FONTS).paths[0]!.d, /C/, pr.id);
  }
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
  const objs = [createBlock("ram", "", 20, 20, FONTS), createBlock("fifo", "", 110, 20, FONTS, { variant: "document" }), createBlock("mux2", "", 20, 80, FONTS)];
  const bytes = await exportPdf(docWith(objs), FONT_BYTES, { date: new Date(NOW) });
  assert.ok(bytes.length < 80_000);
  if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) return;
  const dir = mkdtempSync(join(tmpdir(), "spec-blocks-"));
  try {
    const file = join(dir, "b.pdf");
    writeFileSync(file, bytes);
    const txt = execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
    for (const w of ["RAM", "1024 × 32", "wr_clk", "empty", "m1", "sel"]) assert.ok(txt.includes(w), `« ${w} » extrait du PDF`);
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

test("fichier de version 1 : les ports gardent leur place à l'ouverture", () => {
  const port = (id: string, side: string, more = {}) => ({ id, name: id, dir: "in", width: 1, side, ...more });
  const block = { type: "block", w: 20, h: 35, props: { ports: [port("a", "left"), port("b", "left"), port("c", "right", { at: 7 })] } };
  const natural = { type: "block", w: 20, h: 20, props: { ports: [port("d", "left"), port("e", "left")] } };
  const m = migrate({ format: "spec", version: 1, objects: { block, natural } });
  assert.ok(m.status === "ok");
  const objects = m.doc.objects as Record<string, typeof block>;
  // h = 35 : l'ancienne répartition posait les entrées à 15 et 25 mm, et un port déplacé était noté en mm.
  assert.deepEqual(portPlaces(objects.block!).map(p => p.y), [15, 25, 7]);
  // À la taille confortable, rien à figer.
  assert.ok(objects.natural!.props.ports.every(p => !("t" in p)));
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

test("blocs simples : 10 × 10 mm, symbole seul, nom affiché dès 20 mm de haut", () => {
  for (const id of ["add", "mul", "gate", "eq", "shl", "slice", "concat", "mux2", "adc", "vco"]) {
    const o = createBlock(id, "", 0, 0, FONTS);
    assert.deepEqual([o.w, o.h], [10, 10], id);
    for (const f of blockScene(o, FONTS).fragments.filter(f => f.color !== "#475569")) assert.ok(f.x >= 0 && f.x + (FONTS[f.font].advance(f.text) / FONTS[f.font].unitsPerEm) * f.size <= o.w + 1e-6, `${id} : ${f.text}`);
  }
  const o = createBlock("add", "", 0, 0, FONTS), texts = (h: number) => blockScene({ ...o, h }, FONTS).fragments.map(f => f.text);
  assert.ok(!texts(10).includes("a1") && texts(20).includes("a1"));
});

test("registre : 10 × 15 mm, D et Q au milieu ; un ancien registre garde sa taille", () => {
  const o = createBlock("reg", "", 0, 20, FONTS);
  assert.deepEqual([o.w, o.h], [10, 15]);
  assert.deepEqual(portPlaces(o).map(p => [p.x, p.y]), [[0, 7.5], [10, 7.5]]);
  assert.deepEqual(blockNaturalSize(o, FONTS), { w: 10, h: 15 });
  assert.equal(blockTightSize(o, FONTS).h, 10);
  const old = { ...o, h: 10 };
  fitBlock(old, FONTS);
  assert.equal(old.h, 10);
});

test("taille du texte : les ports et leurs noms ne changent pas", () => {
  const o = createBlock("ram", "", 0, 0, FONTS), big = { ...o, style: { ...o.style, textScale: 2 } };
  const names = (x: typeof o) => blockScene(x, FONTS).fragments.filter(f => f.color === "#475569");
  assert.equal(names(o).length, 5);
  assert.deepEqual(names(big), names(o));
  assert.equal(blockNaturalSize(big, FONTS).h, o.h);
});

test("blocs détaillés : leur nature en grand, le détail dessous, sans indice de trop", () => {
  for (const [id, glyph, title] of [["alu", "ALU", "32 bits"], ["ram", "RAM", "1024 × 32"], ["counter", "Compteur", "modulo 256"]] as const) {
    const o = createBlock(id, "", 0, 0, FONTS), f = blockScene(o, FONTS).fragments, at = (t: string) => f.find(x => x.text === t)!;
    assert.ok(at(glyph).size > at(title).size && at(glyph).y < at(title).y, id);
    assert.ok(!f.some(x => x.text === "32" || x.text === "8"), id);
  }
  assert.ok(!BLOCK_PRESETS.some(p => p.id === "uart"));
});
