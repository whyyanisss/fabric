import { test } from "node:test";
import assert from "node:assert/strict";
import { add, blocksOf, dateOf, edit, labelKey, lanes, mondayOf, neighbour, nudge, own, palette, move, parse, remove, resize, resizeStart, setBlocks, shiftWeek, span, stretch, totals, weekLabel, when, DAY_END, DAY_START, type Block } from "../week-plan.ts";

const b = (id: string, day: number, start: number, end: number, text = id): Block => ({ id, day, start, end, text });

test("créneau : ramené au quart d'heure, dans l'ordre, d'au moins 15 min", () => {
  assert.deepEqual(span(9 * 60 + 7, 8 * 60 + 2), { start: 480, end: 540 });
  assert.deepEqual(span(600, 603), { start: 600, end: 615 });
  assert.deepEqual(span(-30, DAY_END + 60), { start: DAY_START, end: DAY_END }, "la journée commence à 6h");
});

test("ajout, renommage, déplacement dans la journée, fin réglée", () => {
  let l = add([], { id: "a", day: 9, start: 600, end: 690, text: "  Cours " });
  assert.deepEqual(l[0], b("a", 6, 600, 690, "Cours"));
  l = move(l, "a", 1, 23 * 60);
  assert.deepEqual([l[0]!.day, l[0]!.start, l[0]!.end], [1, DAY_END - 90, DAY_END], "même durée, ne dépasse pas minuit");
  l = resize(l, "a", 0);
  assert.equal(l[0]!.end - l[0]!.start, 15, "au moins un pas");
  const top = resizeStart([b("t", 0, 600, 660)], "t", 8 * 60 + 7)[0]!;
  assert.deepEqual([top.start, top.end], [480, 660], "étiré vers le haut, la fin ne bouge pas");
  assert.equal(resizeStart([b("t", 0, 600, 660)], "t", 0)[0]!.start, DAY_START, "pas avant 6h");
  assert.equal(resizeStart([b("t", 0, 600, 660)], "t", 700)[0]!.start, 645, "au moins un pas avant la fin");
  assert.equal(edit(l, "a", " Sport ")[0]!.text, "Sport");
});

test("au clavier : décaler, étirer, passer d'un bloc à l'autre", () => {
  const l = [b("mar", 1, 480, 540), b("lun2", 0, 900, 960), b("lun1", 0, 480, 600)];
  assert.deepEqual(nudge(l, "mar", 1, -15)[0], b("mar", 2, 465, 525));
  assert.deepEqual(nudge([b("a", 6, DAY_END - 60, DAY_END)], "a", 1, 15)[0], b("a", 6, DAY_END - 60, DAY_END), "s'arrête au bord");
  assert.equal(nudge(l, "absent", 1, 0), l);
  assert.equal(stretch(l, "mar", 15)[0]!.end, 555);
  assert.equal(stretch([b("a", 0, 480, 495)], "a", -15)[0]!.end, 495, "au moins un pas");
  assert.deepEqual([neighbour(l, null, 1), neighbour(l, null, -1), neighbour(l, "lun1", 1), neighbour(l, "lun2", 1), neighbour(l, "mar", 1), neighbour([], null, 1)],
    ["lun1", "mar", "lun2", "mar", "mar", null]);
  assert.equal(when(b("a", 1, 14 * 60, 15 * 60 + 30)), "mar 14h – 15h30");
});

test("suppression d'un bloc", () => {
  assert.deepEqual(remove([b("a", 0, 0, 60), b("b", 0, 60, 120), b("c", 1, 0, 60)], "b").map(x => x.id), ["a", "c"]);
});

test("une semaine commence vide ; ce qu'on y pose ne touche ni les autres ni la semaine type", () => {
  const type = [b("a", 0, 480, 600)], plan = { type, weeks: {} }, k = "2026-12-21";
  assert.equal(own(plan, k), undefined);
  assert.deepEqual(blocksOf(plan, k), []);
  assert.deepEqual(blocksOf(plan, null), type);
  const filled = setBlocks(plan, k, [...type, b("b", 1, 480, 600)]);
  assert.equal(blocksOf(filled, k).length, 2);
  assert.deepEqual(blocksOf(filled, "2026-12-28"), []);
  assert.deepEqual(filled.type, type);
  assert.deepEqual(setBlocks(filled, k, undefined), plan);
});

test("dates : lundi de la semaine, passage d'année et changement d'heure", () => {
  assert.equal(mondayOf(new Date(2026, 11, 21, 0, 5)), "2026-12-21");
  assert.equal(mondayOf(new Date(2026, 11, 27, 23, 55)), "2026-12-21", "le dimanche clôt la semaine");
  assert.equal(mondayOf(new Date(2027, 0, 1)), "2026-12-28");
  assert.equal(shiftWeek("2026-12-28", 1), "2027-01-04");
  assert.equal(shiftWeek("2027-03-22", 1), "2027-03-29");
  assert.equal(shiftWeek("2026-10-26", -1), "2026-10-19");
  assert.equal(dateOf("2026-12-28", 6).getUTCDate(), 3);
  assert.equal(weekLabel("2026-12-21"), "21 – 27 déc. 2026");
  assert.equal(weekLabel("2026-12-28"), "28 déc. 2026 – 3 janv. 2027");
});

test("chevauchements : côte à côte dans le groupe, pleine largeur ailleurs", () => {
  const m = lanes([b("a", 0, 480, 600), b("b", 0, 540, 660), b("c", 0, 600, 720), b("d", 0, 720, 780), b("e", 1, 480, 600)]);
  assert.deepEqual(m.get("a"), { col: 0, cols: 2 });
  assert.deepEqual(m.get("b"), { col: 1, cols: 2 });
  assert.deepEqual(m.get("c"), { col: 0, cols: 2 }, "reprend la colonne libérée par a");
  assert.deepEqual(m.get("d"), { col: 0, cols: 1 });
  assert.deepEqual(m.get("e"), { col: 0, cols: 1 });
});

test("répartition des heures par libellé, et même couleur pour le même libellé", () => {
  assert.deepEqual(totals([b("a", 0, 0, 90, "Cours"), b("b", 1, 0, 60, "Sport"), b("c", 2, 0, 60, "Cours")]), [{ text: "Cours", minutes: 150 }, { text: "Sport", minutes: 60 }]);
  const p = palette([b("a", 0, 0, 60, "Cours"), b("b", 0, 0, 60, "Sport"), b("c", 0, 0, 60, " cours "), b("d", 0, 0, 60, "Repas")]);
  assert.equal(p.size, 3);
  assert.equal(p.get(labelKey("Cours")), p.get(labelKey(" cours ")));
  assert.equal(new Set(p.values()).size, 3, "trois libellés, trois teintes");
});

test("fichier : l'ancien format devient la semaine type, le nouveau est relu, autre chose est refusé", () => {
  const l = [b("a", 0, 0, 60)], plan = { type: l, weeks: { "2026-12-21": [] } };
  assert.deepEqual(parse(JSON.stringify(l)), { type: l, weeks: {} });
  assert.deepEqual(parse(JSON.stringify(plan)), plan);
  assert.throws(() => parse('{"type":[],"weeks":{"x":[]}}'));
  assert.throws(() => parse('{"type":[],"weeks":{"2026-12-21":[1]}}'));
  assert.throws(() => parse("null"));
  assert.throws(() => parse('[{"id":"a"}]'));
  assert.throws(() => parse('{"a":1}'));
});
