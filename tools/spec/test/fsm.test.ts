import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocument, deleteObjects, moveObjects, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { circleOf, createState, fitState, joinTransition, splitTransition, stateMinD, stateScene } from "../src/core/fsm/fsm.ts";
import { OPPOSED_BEND, connectorProps, createConnector, createTransition, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { objectItem } from "../src/core/scene/scene.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function setup(): { d: SpecDocument; page: string; state: (cx: number, cy: number) => SpecObject; trans: (a: SpecObject, b: SpecObject, label?: string) => SpecObject } {
  const d = createDocument("FSM", NOW);
  const page = d.pages[0]!.id;
  const put = (o: SpecObject) => { d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; };
  return {
    d, page,
    state: (cx, cy) => put(createState(d, page, cx, cy, FONTS)),
    trans: (a, b, label) => put(createTransition(d, newId("o"), page, a.id, b.id, label))
  };
}
const pts = (o: SpecObject) => connectorProps(o).points.map(([x, y]) => ({ x: x + o.x, y: y + o.y }));
const onCircleOf = (s: SpecObject, p: { x: number; y: number }) => { const c = circleOf(s); return Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r) < 1e-3; }; // coordonnées arrondies au 1/10 000 mm

test("états : noms S0, S1…, le premier est initial, centre sur la grille", () => {
  const { d, state } = setup();
  const a = state(40, 40), b = state(100, 40);
  assert.deepEqual([a.props.name, b.props.name], ["S0", "S1"]);
  assert.equal(a.props.initial, true);
  assert.equal(b.props.initial, undefined);
  assert.equal(a.w, 10);
  assert.deepEqual([a.x + a.w / 2, a.y + a.h / 2], [40, 40]);
  assert.deepEqual(validateDocument(d), []);
});

test("taille : les sorties n'agrandissent pas le cercle (elles sont dehors), le nom si", () => {
  const { state } = setup();
  const a = state(50, 50);
  a.props = { ...a.props, outputs: "busy\ndone\nerr_overflow_flag" };
  assert.equal(stateMinD(a, FONTS), 10);
  a.props = { ...a.props, name: "WAIT_FOR_ACKNOWLEDGE_LONG" };
  fitState(a, FONTS);
  assert.equal(a.w, a.h);
  assert.ok(a.w > 10 && a.w % 5 === 0);
  assert.deepEqual([a.x + a.w / 2, a.y + a.h / 2], [50, 50]);
});

test("transition : arc dont les extrémités sont sur les cercles, face à face", () => {
  const { d, state, trans } = setup();
  const a = state(40, 40), b = state(100, 40);
  const t = trans(a, b, "start / busy <= 1");
  const p = pts(t);
  assert.equal(p.length, 4);
  assert.ok(onCircleOf(a, p[0]!) && onCircleOf(b, p[3]!));
  const r = a.w / 2;
  assert.ok(Math.abs(p[0]!.x - (40 + r)) < 1e-6 && Math.abs(p[3]!.x - (100 - r)) < 1e-6, "droit, courbure nulle");
  assert.deepEqual(validateDocument(d), []);
});

test("transitions opposées : courbées de part et d'autre, sans se superposer", () => {
  const { state, trans } = setup();
  const a = state(40, 40), b = state(100, 40);
  const ab = trans(a, b), ba = trans(b, a);
  assert.equal(connectorProps(ab).bend, OPPOSED_BEND);
  assert.equal(connectorProps(ba).bend, OPPOSED_BEND);
  const midY = (o: SpecObject) => { const p = pts(o); return (p[0]!.y + 3 * p[1]!.y + 3 * p[2]!.y + p[3]!.y) / 8; };
  assert.ok(Math.sign(midY(ab) - 40) === -Math.sign(midY(ba) - 40) && Math.abs(midY(ab) - 40) > 4, `${midY(ab)} / ${midY(ba)}`);
});

test("boucle : départ et arrivée sur le même cercle, de part et d'autre du sommet, contrôle à l'extérieur", () => {
  const { state, trans } = setup();
  const a = state(60, 60);
  const p = pts(trans(a, a, "!start"));
  assert.ok(onCircleOf(a, p[0]!) && onCircleOf(a, p[3]!));
  assert.ok(p[0]!.x < 60 && p[3]!.x > 60, "à cheval sur le sommet");
  assert.ok(p[1]!.y < a.y && p[2]!.y < a.y, "au-dessus de l'état");
});

test("les transitions suivent les états ; un angle fixé est respecté ; supprimer un état supprime ses transitions", () => {
  const { d, page, state, trans } = setup();
  const a = state(40, 40), b = state(100, 40);
  const t = trans(a, b);
  moveObjects(d, [b.id], 0, 40);
  relayoutConnectors(d);
  const p = pts(t);
  assert.ok(onCircleOf(b, p[3]!), "arrive toujours sur le cercle déplacé");
  const fixed = createConnector(d, newId("o"), page, { obj: a.id, angle: 90 }, { obj: b.id, angle: null }, { route: "arc" });
  d.objects[fixed.id] = fixed; d.pages[0]!.order.push(fixed.id);
  const f0 = pts(fixed)[0]!;
  assert.ok(Math.abs(f0.x - 40) < 1e-3 && Math.abs(f0.y - (40 + a.w / 2)) < 1e-3, "angle 90° = bas du cercle");
  assert.equal(deleteObjects(d, [b.id]), 3);
  assert.deepEqual(validateDocument(d), []);
});

test("scène : double cercle pour l'état initial comme pour le final, sans flèche", () => {
  const { state } = setup();
  const a = state(40, 40);
  const circles = (o: typeof a) => stateScene(o, FONTS).paths.filter(p => p.d.includes("C")).length;
  a.props = { name: "S0" };
  assert.equal(circles(a), 1);
  a.props = { name: "S0", initial: true };
  assert.equal(circles(a), 2);
  assert.ok(!stateScene(a, FONTS).paths.some(p => !p.d.includes("C")), "plus de flèche initiale");
  a.props = { name: "S0", final: true };
  assert.equal(circles(a), 2);
  assert.equal(objectItem(a, FONTS)!.kind, "state");
});

test("scène : sorties actives hors de la bulle, une par ligne, du côté choisi", () => {
  const { state } = setup();
  const a = state(40, 40), r = a.w / 2;
  const frag = (outAt?: number) => {
    a.props = { name: "S0", outputs: "busy\n\n  load  ", ...(outAt !== undefined ? { outAt } : {}) };
    return stateScene(a, FONTS).fragments.slice(1);
  };
  const def = frag();
  assert.deepEqual(def.map(f => f.text), ["busy", "load"], "lignes vides et espaces retirés");
  assert.ok(def[1]!.y > def[0]!.y, "lignes empilées");
  assert.ok(def.every(f => f.x > r && f.y > r), "en bas à droite par défaut, hors du cercle");
  assert.equal(def[0]!.x, def[1]!.x, "alignées à gauche, contre la bulle");
  const left = frag(180);
  assert.ok(left.every(f => f.x < 0), "à gauche : avant le bord gauche du cercle");
  const top = frag(-90);
  assert.ok(top.every(f => f.y < 0), "en haut : au-dessus du cercle");
});

test("condition / action : découpage et assemblage", () => {
  assert.deepEqual(splitTransition("start && ready / busy <= 1"), { cond: "start && ready", action: "busy <= 1" });
  assert.deepEqual(splitTransition("a/b"), { cond: "a/b", action: "" });
  assert.equal(joinTransition(" go ", ""), "go");
  assert.equal(joinTransition("go", " x++ "), "go / x++");
});

test("validation des états et des transitions", () => {
  const { d, state, trans } = setup();
  const a = state(40, 40), b = state(100, 40), t = trans(a, b);
  const check = (o: SpecObject, patch: Record<string, unknown>, re: RegExp, style = false) => {
    const save = style ? o.style : o.props;
    if (style) o.style = { ...o.style, ...patch }; else o.props = { ...o.props, ...patch };
    const errs = validateDocument(d);
    if (style) o.style = save; else o.props = save;
    assert.ok(errs.some(e => re.test(e)), JSON.stringify(errs));
  };
  check(a, { name: 3 }, /name/);
  check(a, { final: "oui" }, /final/);
  check(a, { fill: "blue" }, /fill/, true);
  check(t, { from: { obj: a.id, angle: "nord" } }, /angle/);
  check(t, { bend: "beaucoup" }, /bend/);
});

test("PDF : noms d'états et conditions en texte réel", async () => {
  const { d, state, trans } = setup();
  const a = state(40, 40), b = state(100, 40);
  trans(a, b, "start / busy <= 1");
  trans(b, b, "!done");
  const bytes = await exportPdf(d, FONT_BYTES, { date: new Date(NOW) });
  if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) return;
  const dir = mkdtempSync(join(tmpdir(), "spec-fsm-"));
  try {
    const file = join(dir, "f.pdf");
    writeFileSync(file, bytes);
    const txt = execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
    for (const w of ["S0", "S1", "start / busy <= 1", "!done"]) assert.ok(txt.includes(w), `« ${w} » extrait du PDF`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("boucle : placée du côté libre de l'état, loin des autres transitions", () => {
  const { state, trans } = setup();
  const a = state(60, 30), b = state(60, 90);
  trans(a, b); // b reçoit une flèche venant du haut
  const loop = trans(b, b, "x");
  const bend = connectorProps(loop).bend!;
  assert.ok(Math.abs(((bend - -90) % 360 + 540) % 360 - 180) >= 90, `boucle à ${bend}°, pas vers le haut`);
});
