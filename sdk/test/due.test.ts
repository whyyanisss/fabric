import { test } from "node:test";
import assert from "node:assert/strict";
import { add, dueLabel, edit, editable, ordered, parseDate, parseDue, type Task } from "../tasks-list.ts";
import { todayLine } from "../today.ts";

/** Mercredi 23 décembre 2026, 14h20. */
const NOW = new Date(2026, 11, 23, 14, 20);

test("dates en français", () => {
  const cases: [string, string | null][] = [
    ["aujourd'hui", "2026-12-23"], ["demain", "2026-12-24"], ["après-demain", "2026-12-25"], ["vendredi", "2026-12-25"], ["ven", "2026-12-25"],
    ["mercredi", "2026-12-30"], ["dans 3 jours", "2026-12-26"], ["dans 2 semaines", "2027-01-06"], ["12/01", "2027-01-12"], ["le 24/12", "2026-12-24"],
    ["3/12/2026", "2026-12-03"], ["3/12/26", "2026-12-03"], ["12 janvier", "2027-01-12"], ["1er févr.", "2027-02-01"], ["31/02", null], ["15 ju", null], ["15 jui", null], ["noël", null], ["", null]
  ];
  for (const [typed, day] of cases) assert.equal(parseDate(typed, NOW), day, typed);
});

test("l'échéance n'est prise qu'à la fin, après « pour », « avant » ou « @ »", () => {
  assert.deepEqual(parseDue("rendre le TD pour vendredi", NOW), { text: "rendre le TD", due: "2026-12-25" });
  assert.deepEqual(parseDue("rapport pour le labo avant le 12/01", NOW), { text: "rapport pour le labo", due: "2027-01-12" });
  assert.deepEqual(parseDue("mail @demain", NOW), { text: "mail", due: "2026-12-24" });
  for (const s of ["préparer le cours de lundi", "acheter un cadeau pour Paul", "pour demain", "écrire à a@demain"]) assert.deepEqual(parseDue(s, NOW), { text: s });
});

test("modifier garde, change ou retire l'échéance ; une date passée le reste", () => {
  const old: Task = { id: "1", text: "x", done: false, due: "2026-12-01" };
  assert.equal(editable(old), "x @01/12/2026");
  assert.deepEqual(edit([old], "1", editable(old), NOW), [old]);
  assert.deepEqual(edit([old], "1", "x", NOW), [{ id: "1", text: "x", done: false }]);
});

test("les échéances passent devant, par date", () => {
  let l = add([], "sans date", "a", NOW);
  l = add(l, "tard @12/01", "b", NOW);
  l = add(l, "tôt @demain", "c", NOW);
  assert.deepEqual(ordered(l).map(t => t.id), ["c", "b", "a"]);
});

test("libellés", () => {
  assert.deepEqual(["2026-12-20", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-27"].map(d => dueLabel(d, NOW)), ["3 j de retard", "hier", "aujourd'hui", "demain", "dimanche"]);
});

test("la journée en une ligne", () => {
  const b = (day: number, start: number, end: number, text: string) => ({ id: text, day, start: start * 60, end: end * 60, text });
  const plan = { type: [], weeks: { "2026-12-21": [b(2, 16, 18, "TD FPGA"), b(2, 14, 15, "Archi"), b(3, 8, 9, "demain")] } };
  const tasks: Task[] = [{ id: "1", text: "x", done: false, due: "2026-12-23" }, { id: "2", text: "y", done: true, due: "2026-12-01" }];
  assert.deepEqual(todayLine(tasks, plan, NOW), { text: "1 pour aujourd'hui · Archi jusqu'à 15h · 16h TD FPGA", urgent: true });
  assert.deepEqual(todayLine([], { type: [], weeks: {} }, NOW), { text: "liste et semaines", urgent: false });
});
