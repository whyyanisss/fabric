import assert from "node:assert/strict";
import test from "node:test";
import * as c from "../courses.ts";

const say = (name: string, place = "") => { const d = c.describe({ name, place }); return [d.subject, d.kind, d.room, d.exam, d.off].join("|"); };

test("une séance se lit dans son nom", () => {
  assert.equal(say("UM4IN100-ARCHI1-TD2", "Salle 56.66.201BIS"), "ARCHI|TD2|56.66.201BIS|false|false");
  assert.equal(say("UM4IN104-SIGNAL-TME1", "Salle SESI : 24.25.307"), "SIGNAL|TME1|24.25.307|false|false");
  assert.equal(say("UM4IN103-MOBJ-ER2*", "AMPHI.ASTIER"), "MOBJ|ER2|Amphi Astier|true|false");
  assert.equal(say("UM4IN100-ARCHI-CoursAnglais", "Salle: 24.34.102"), "ARCHI|Cours anglais|24.34.102|false|false");
  assert.equal(say("UM4IN106-MULTI- Anglais-Cours"), "MULTI|Cours anglais||false|false");
  assert.equal(say("UM4IN106-MULTI ANGLAIS-ER 1"), "MULTI|anglais ER1||true|false");
  assert.equal(say("UM4IN401-NOYAU-ExamenR2"), "NOYAU|ER2||true|false");
  assert.equal(say("UM4IN401-NOYAU-cours", "AMPHI.45A"), "NOYAU|Cours|Amphi 45A|false|false");
  assert.equal(say("UM4IN108-FPGA-TME-Gpe CIMES", "Bâtiment Esclangon salle 227"), "FPGA|TME CIMES|Esclangon 227|false|false");
  assert.equal(say("UM4EE101-ESA-Examen session 2"), "ESA|Examen session 2||true|false");
  assert.equal(say("UM4IN111-PPSE"), "PPSE||" + "|false|false");
  assert.equal(say("AnglaisSESI-Anglais-Cours", "Voir Moodle pour les groupes et les salles"), "ANGLAIS|Cours|voir Moodle|false|false");
  assert.equal(say("Conférence métiers"), "Conférence métiers|||false|false");
});

test("une séance annulée le reste, où que ce soit écrit", () => {
  assert.equal(say("UM4IN100-ARCHI-Cours- ANNULÉ", "AMPHI.45A"), "ARCHI|Cours|Amphi 45A|false|true");
  assert.equal(say("UM4IN104-SIGNAL-TME1", "ANNULÉ"), "SIGNAL|TME1||false|true");
  assert.equal(c.describe({ name: "UM4EE101-ESA-TD À DISTANCE", place: " https://visio.example/x" }).room, "à distance");
});

const ics = (...events: string[]) => events.map(e => `<C:calendar-data>BEGIN:VCALENDAR&#13;\nBEGIN:VEVENT&#13;\n${e.split("\n").join("&#13;\n")}&#13;\nEND:VEVENT&#13;\nEND:VCALENDAR</C:calendar-data>`).join("");

test("l'agenda est lu à l'heure de Paris, lignes repliées, répétitions et exceptions comprises", () => {
  const s = c.readCalendar("X/A", ics(
    "UID:1\nDTSTART;TZID=Europe/Paris:20270104T083000\nDTEND;TZID=Europe/Paris:20270104T103000\nSUMMARY:UM4IN103-MOBJ\n -ER2*\nLOCATION:Bâtiment B\\, salle 2",
    "UID:2\nDTSTART:20270119T124500Z\nDTEND:20270119T144500Z\nSUMMARY:R&amp;D\nRRULE:FREQ=WEEKLY;UNTIL=20270209T225959Z\nEXDATE:20270126T124500Z",
    "UID:2\nRECURRENCE-ID:20270202T124500Z\nDTSTART:20270203T124500Z\nDTEND:20270203T144500Z\nSUMMARY:R&amp;D déplacé"));
  assert.deepEqual(s.map(x => `${x.date} ${x.start}-${x.end} ${x.name}`), [
    "2027-01-04 510-630 UM4IN103-MOBJ-ER2*", "2027-01-19 825-945 R&D", "2027-02-03 825-945 R&D déplacé", "2027-02-09 825-945 R&D"]);
  assert.equal(s[0]!.place, "Bâtiment B, salle 2");
});

const at = (cal: string, date: string, name: string, start = 510, end = 630, place = ""): c.Session => ({ cal, date, start, end, name, place });
const data: c.Courses = { ...c.none(), sessions: [
  at("SESI/M1_SESI", "2027-01-04", "UM4IN103-MOBJ-ER2*", 510, 630, "AMPHI.ASTIER"), at("SESI/M1_SESI", "2027-01-05", "UM4IN100-ARCHI1-TD1"), at("SESI/M1_SESI", "2027-01-05", "UM4IN100-ARCHI1-TD2", 825, 1080),
  at("SESI/M1_SESI", "2027-01-08", "UM4EE101-ESA-ER1"), at("SAR/M1_SAR", "2027-01-05", "UM4IN100-ARCHI-TD9"), at("SAR/M1_SAR", "2027-01-06", "UM4IN401-NOYAU-Cours"), at("SAR/M1_SAR", "2027-01-06", "Réunion SAR"),
  { cal: c.COMMON, date: "2027-01-04", until: "2027-01-10", start: 0, end: 0, name: "M1S1_ExamenR2", place: "" }] };
const known = new Set(["mobj", "archi", "noyau"]);

test("sans choix, on suit les matières qu'on a déjà ; une matière commune vient du premier agenda", () => {
  assert.deepEqual(c.weekOf(data, "2027-01-04", known).map(b => `${b.day} ${b.text}`), ["0 MOBJ ER2", "1 ARCHI TD1", "1 ARCHI TD2", "2 NOYAU Cours"]);
  assert.deepEqual(c.weekOf({ ...data, off: ["ARCHI TD1"], subjects: ["ARCHI"] }, "2027-01-04", known).map(b => b.text), ["ARCHI TD2"]);
});

test("un bloc posé à la main au même horaire remplace la séance et en prend la salle", () => {
  const own = { id: "a", day: 0, start: 510, end: 630, text: "ER MOBJ" };
  assert.ok(!c.weekOf(data, "2027-01-04", known, [own]).some(b => b.text.startsWith("MOBJ")));
  assert.equal(c.roomFor(data, "2027-01-04", own), "Amphi Astier");
});

test("nom de la semaine, examens, tags connus", () => {
  assert.equal(c.weekName(data, "2027-01-04"), "examens R2");
  assert.equal(c.weekName(data, "2027-01-11"), "");
  assert.deepEqual(c.exams(data, known, "2026-12-24").map(e => e.subject), ["MOBJ"]);
  assert.deepEqual(c.tagsOf([{ text: "ER MOBJ" }, { text: "Travail" }]), ["er", "mobj"]);
});
