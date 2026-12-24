import assert from "node:assert/strict";
import test from "node:test";
import { filesOf, homeOf, momentOf, subjectOf } from "../subject.ts";
import { editable, parse, parseTask } from "../tasks-list.ts";
import { fill, type Plan } from "../week-plan.ts";

const f = (rel: string, dir = false) => ({ rel, path: `D:/${rel}`, dir });
const all = [f("spec/S1", true), f("spec/S1/ARCHI.spec.json"), f("spec/S1/VLSI.spec.json"), f("spec/S1/MOBJ.spec.json"), f("spec/EACN", true), f("spec/EACN/CM.spec.json"), f("spec/Stage.spec.json"), { ...f("spec/EACN/Cours/tp eacn.pdf"), outside: true }];

test("documents et dossier d'une matière", () => {
  assert.deepEqual(filesOf(all, "ARCHI").map(x => x.rel), ["spec/S1/ARCHI.spec.json"]);
  assert.deepEqual(filesOf(all, "eacn").length, 2);
  assert.equal(homeOf(all, "EACN"), "spec/EACN");
  assert.equal(homeOf(all, "archi"), "spec/S1");
  assert.equal(homeOf(all, "SIGNAL"), null);
  // Le pointer porte souvent le même nom : c'est le dossier qui le contient qu'on veut.
  assert.equal(homeOf([{ ...f("spec/S1/VLSI/VLSI", true), pointer: true }, f("spec/S1/VLSI", true)], "VLSI"), "spec/S1/VLSI");
});

test("matière d'un bloc, bloc en cours", () => {
  assert.deepEqual(subjectOf("ER MOBJ", ["MOBJ"]), { subject: "MOBJ", kind: "ER" });
  assert.deepEqual(subjectOf("ARCHI TD2", ["ARCHI"]), { subject: "ARCHI", kind: "TD2" });
  assert.equal(subjectOf("Travail").subject, "");
  const b = (id: string, start: number, end: number, off = false) => ({ id, day: 1, start, end, text: id, off });
  const m = momentOf([b("prévu", 600, 900), b("cours TD", 660, 780), b("cours annulé", 610, 700, true), b("soir", 1000, 1100)], x => x.id.startsWith("cours"), 1, 670);
  assert.equal(m.at?.id, "cours TD");
  assert.equal(m.next?.id, "soir");
});

test("la durée écrite dans la tâche", () => {
  const now = new Date(2026, 11, 24);
  assert.deepEqual(parseTask("ARCHI TD 2h pour demain", now), { text: "ARCHI TD", mins: 120, due: "2026-12-25" });
  assert.deepEqual(parseTask("ARCHI TD pour demain 1h30", now), { text: "ARCHI TD", mins: 90, due: "2026-12-25" });
  assert.deepEqual(parseTask("relire 45 min", now), { text: "relire", mins: 45 });
  assert.deepEqual(parseTask("dentiste à 14h", now), { text: "dentiste à 14h" });
  assert.deepEqual(parseTask("2h", now), { text: "2h" });
  const t = { id: "a", text: "ARCHI TD", done: false, mins: 90, due: "2026-12-25" };
  assert.deepEqual(parseTask(editable(t), now), { text: t.text, mins: 90, due: t.due });
  assert.deepEqual(parse(JSON.stringify([t])), [t]);
});

test("les tâches se posent dans les trous, avant l'échéance, en morceaux", () => {
  let n = 0;
  const thursday = new Date(2026, 11, 24, 9, 10), empty: Plan = { type: [], weeks: {} };
  const busy = (key: string) => (key === "2026-12-21" ? [{ id: "c", day: 3, start: 600, end: 1080, text: "cours" }] : []);
  const { add, short } = fill(empty, [{ text: "A", mins: 300, due: "2026-12-29" }, { text: "B", mins: 60, due: "2026-12-24" }], busy, thursday, () => String(n++));
  const say = [...add].flatMap(([k, l]) => l.map(b => `${k} ${b.text} ${b.day} ${b.start}-${b.end}`));
  assert.deepEqual(say, ["2026-12-21 B 3 570-600", "2026-12-21 B 3 1080-1110", "2026-12-21 A 3 1110-1200", "2026-12-21 A 4 540-720", "2026-12-21 A 5 540-570"]);
  assert.deepEqual(short, []);
  assert.deepEqual(fill(empty, [{ text: "C", mins: 900, due: "2026-12-25" }], busy, thursday, () => "x").short, ["C"]);
});
