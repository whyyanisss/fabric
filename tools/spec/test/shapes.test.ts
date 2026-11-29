import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import {
  SHAPE_KINDS, DEFAULT_STYLES, DEFAULT_SIZE, shapePaths, shapeStyle, lineEnds, lineFromPoints, snapAngle45, labelFrame, validateShape,
  dashPattern, type ShapeKind
} from "../src/core/shapes/shapes.ts";
import { aabb, resizeRotated, rotatePoint, rotationAngle, normAngle } from "../src/core/geometry/geometry.ts";
import { objectItem, toPage, objectBounds, layoutLabel } from "../src/core/scene/scene.ts";
import { createDocument, newId, validateDocument, containedObjects, alignObjects, setRotation, setStyle, objectsOutside, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { exportPdf, itemMatrix, MM_PT } from "../src/export/pdf.ts";
import { plainDoc } from "../src/core/text/richtext.ts";
import { FONT_BYTES, FONTS } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

function shape(kind: ShapeKind, over: Partial<SpecObject> = {}, props: Record<string, unknown> = {}): SpecObject {
  const s = DEFAULT_SIZE[kind];
  return { id: newId("o"), page: "p", type: "shape", x: 10, y: 20, w: s.w || 40, h: s.h, rot: 0, locked: false, hidden: false, group: null, props: { shape: kind, ...props }, style: {}, ...over };
}

function docWith(objs: SpecObject[]): SpecDocument {
  const d = createDocument("F", NOW);
  const p = d.pages[0]!;
  for (const o of objs) { o.page = p.id; d.objects[o.id] = o; p.order.push(o.id); }
  return d;
}

test("chaque forme produit des tracés limités à M/L/C/Z et un document valide", () => {
  const objs = SHAPE_KINDS.map(k => shape(k, {}, k === "line" ? { heads: { start: "dot", end: "arrow" } } : {}));
  for (const o of objs) {
    const paths = shapePaths(o);
    assert.ok(paths.length >= 1, o.props.shape as string);
    for (const p of paths) assert.match(p.d, /^M[-\d. MLCZ]+$/, `${o.props.shape} : ${p.d.slice(0, 40)}`);
  }
  assert.deepEqual(validateDocument(docWith(objs)), []);
});

test("styles : valeurs par défaut de la forme, puis réglages de l'objet", () => {
  const z = shape("zone");
  assert.equal(shapeStyle(z).fillOpacity, DEFAULT_STYLES.zone.fillOpacity);
  z.style = { fill: null, strokeWidth: 0.7 };
  assert.equal(shapeStyle(z).fill, null);
  assert.equal(shapeStyle(z).strokeWidth, 0.7);
  assert.equal(shapePaths(z)[0]!.fill, null);
  assert.deepEqual(dashPattern("solid", 0.35), null);
  assert.ok(dashPattern("dotted", 0.35)![0]! < 0.01);
});

test("rectangle arrondi : courbes de Bézier aux quatre coins, rayon borné", () => {
  const r = shape("rect", { style: { radius: 100 } });
  assert.equal((shapePaths(r)[0]!.d.match(/C/g) ?? []).length, 4);
  assert.equal((shapePaths(shape("rect"))[0]!.d.match(/C/g) ?? []).length, 0);
});

test("traits : extrémités, sens, pointes, contrainte à 45°", () => {
  const o = shape("line", { w: 30, h: 10 }, { from: "br", heads: { start: "none", end: "arrow" } });
  const [a, b] = lineEnds(o);
  assert.deepEqual([a, b], [{ x: 30, y: 10 }, { x: 0, y: 0 }]);
  const paths = shapePaths(o);
  assert.equal(paths.length, 2, "trait + pointe");
  assert.equal(paths[1]!.fill, DEFAULT_STYLES.line.stroke, "pointe pleine de la couleur du trait");
  assert.match(paths[1]!.d, /^M0 0L/, "la pointe est à l'extrémité d'arrivée");
  const back = lineFromPoints({ x: 40, y: 30 }, { x: 10, y: 20 });
  assert.deepEqual(back, { x: 10, y: 20, w: 30, h: 10, from: "br" });
  const s = snapAngle45({ x: 0, y: 0 }, { x: 10, y: 1 });
  assert.ok(near(s.y, 0) && near(s.x, Math.hypot(10, 1)));
});

test("étiquettes : zone inscrite, texte centré dans une forme, en haut dans une note", () => {
  const e = shape("ellipse", { w: 40, h: 20 });
  const f = labelFrame(e)!;
  assert.ok(near(f.w, 40 * Math.SQRT1_2) && f.align === "center");
  const r = shape("rect", { w: 60, h: 30 }, { label: plainDoc("Contrôleur") });
  const l = layoutLabel(r, FONTS)!;
  const frag = l.fragments[0]!;
  const width = (FONTS[frag.font].advance("Contrôleur") / 1000) * frag.size;
  assert.ok(near(frag.x + width / 2, 30, 1e-3), "centré horizontalement");
  assert.ok(near(l.frame.y + (l.frame.h - l.height) / 2 + l.height / 2, 15, 1e-3), "centré verticalement");
  const n = shape("note", { w: 50, h: 30 }, { label: plainDoc("À vérifier") });
  assert.equal(layoutLabel(n, FONTS)!.fragments[0]!.x, 3, "note : en haut à gauche");
  const c = shape("container", { w: 80, h: 50, style: {} }, { label: plainDoc("Sous-système") });
  assert.equal(layoutLabel(c, FONTS)!.fragments[0]!.color, "#FFFFFF", "titre blanc sur le bandeau");
  assert.equal(objectItem(c, FONTS)!.fragments.length, 1);
});

test("validation des formes", () => {
  const bad = (props: Record<string, unknown>, style: Record<string, unknown>, re: RegExp) =>
    assert.ok(validateShape({ props, style }, "$").some(e => re.test(e)), JSON.stringify(validateShape({ props, style }, "$")));
  bad({ shape: "hexagone" }, {}, /forme inconnue/);
  bad({ shape: "rect" }, { fill: "red" }, /couleur/);
  bad({ shape: "rect" }, { opacity: 2 }, /opacity/);
  bad({ shape: "line", heads: { start: "flèche", end: "none" } }, {}, /extrémité inconnue/);
  bad({ shape: "line", from: "xx" }, {}, /coin inconnu/);
  bad({ shape: "rect", label: { type: "doc", content: [] } }, {}, /au moins un bloc/);
  assert.deepEqual(validateShape({ props: { shape: "rect" }, style: { fill: null, dash: "dotted" } }, "$"), []);
});

test("rotation : point, encombrement, angle normalisé", () => {
  const p = rotatePoint(10, 0, 0, 0, 90);
  assert.ok(near(p.x, 0) && near(p.y, 10), "90° = sens horaire à l'écran");
  const b = aabb({ x: 0, y: 0, w: 40, h: 10 }, 90);
  assert.ok(near(b.x, 15) && near(b.y, -15) && near(b.w, 10) && near(b.h, 40));
  assert.equal(normAngle(270), -90);
  assert.equal(normAngle(-360), 0);
  assert.equal(rotationAngle(0, 0, 10, 0, false), 90);
  assert.equal(rotationAngle(0, 0, 10, -1, true), 90);
  assert.equal(rotationAngle(0, 0, 1, -20, false), 0, "aimanté vers 0°");
});

test("redimensionner une forme tournée : le côté opposé reste immobile", () => {
  const box = { x: 0, y: 0, w: 40, h: 20 }, rot = 30;
  const it = { ...box, rot };
  const anchor = toPage(it, 0, 10); // milieu du côté gauche, opposé à la poignée « e »
  const nb = resizeRotated(box, rot, "e", 10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6));
  assert.ok(near(nb.w, 50, 1e-9) && near(nb.h, 20, 1e-9));
  const after = toPage({ ...nb, rot }, 0, 10);
  assert.ok(near(after.x, anchor.x) && near(after.y, anchor.y), `${JSON.stringify(after)} ≠ ${JSON.stringify(anchor)}`);
});

test("matrice PDF : l'origine locale tombe là où l'écran la place, rotation comprise", () => {
  const it = { ...objectItem(shape("rect", { x: 30, y: 40, w: 50, h: 20, rot: 30 }), FONTS)! };
  const [a, b, c, d, e, f] = itemMatrix(it, 297);
  const apply = (s: number, t: number) => [a * s + c * t + e, b * s + d * t + f];
  for (const [u, v] of [[0, 0], [50, 0], [50, 20], [12, 7]] as const) {
    const [X, Y] = apply(u * MM_PT, -v * MM_PT);
    const q = toPage(it, u, v);
    assert.ok(near(X!, q.x * MM_PT, 1e-6) && near(Y!, (297 - q.y) * MM_PT, 1e-6), `(${u}, ${v})`);
  }
});

test("conteneur : contenu = objets au-dessus et entièrement à l'intérieur", () => {
  const c = shape("container", { x: 10, y: 10, w: 100, h: 60 });
  const inside = shape("rect", { x: 20, y: 30, w: 20, h: 10 });
  const across = shape("rect", { x: 100, y: 30, w: 20, h: 10 });
  const below = shape("rect", { x: 20, y: 20, w: 10, h: 10 });
  const d = docWith([below, c, inside, across]);
  assert.deepEqual(containedObjects(d, c.id), [inside.id]);
});

test("alignement, rotation, style et débordement tiennent compte de l'encombrement tourné", () => {
  const a = shape("rect", { x: 0, y: 0, w: 40, h: 10 }), b = shape("rect", { x: 100, y: 50, w: 40, h: 10 });
  const d = docWith([a, b]);
  setRotation(d, [b.id], 450);
  assert.equal(d.objects[b.id]!.rot, 90);
  alignObjects(d, [a.id, b.id], "left");
  assert.ok(near(objectBounds(d.objects[b.id]!).x, 0), "le bord gauche RÉEL de la forme tournée est aligné");
  setStyle(d, [a.id], { fill: null });
  assert.equal(d.objects[a.id]!.style.fill, null);
  d.objects[a.id]!.x = 195;
  d.objects[a.id]!.rot = 0;
  assert.equal(objectsOutside(d, d.pages[0]!), 1);
  d.objects[a.id]!.x = 170;
  d.objects[a.id]!.rot = 90; // tournée, elle tient dans la largeur
  d.objects[a.id]!.y = 30;
  assert.equal(objectsOutside(d, d.pages[0]!), 0);
});

test("PDF : formes, étiquettes et rotation exportées ; l'étiquette reste du texte réel", async () => {
  const objs = [
    shape("rect", { x: 20, y: 20, w: 60, h: 25, style: { radius: 2 } }, { label: plainDoc("Processeur") }),
    shape("ellipse", { x: 100, y: 20, w: 50, h: 25, rot: 15 }, { label: plainDoc("Mémoire") }),
    shape("line", { x: 20, y: 60, w: 130, h: 0 }, { heads: { start: "none", end: "arrow" } }),
    shape("note", { x: 20, y: 80, w: 60, h: 30, style: { dash: "dashed" } }, { label: plainDoc("Note de revue") }),
    shape("container", { x: 100, y: 80, w: 80, h: 50 }, { label: plainDoc("Bus") })
  ];
  const doc = docWith(objs);
  const bytes = await exportPdf(doc, FONT_BYTES, { date: new Date(NOW) });
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.ok(bytes.length < 80_000);
  if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) return;
  const dir = mkdtempSync(join(tmpdir(), "spec-shapes-"));
  try {
    const file = join(dir, "f.pdf");
    writeFileSync(file, bytes);
    const txt = execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
    for (const w of ["Processeur", "Note de revue", "Bus"]) assert.ok(txt.includes(w), `« ${w} » extrait du PDF`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
