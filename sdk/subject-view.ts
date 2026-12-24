import * as courses from "./courses.ts";
import * as store from "./courses-store.ts";
import { stem, type Found } from "./find.ts";
import { openDocument, type Situation } from "./now-view.ts";
import { subjectOf } from "./subject.ts";
import { dayKey, daysLeft, dueLabel, minsLabel, type Task } from "./tasks-list.ts";
import { fold, splitTag } from "./text.ts";
import * as week from "./week-plan.ts";

/** Tout ce qui concerne une matière, réuni : sa page dans le lanceur. */
export interface Line { key: string; group: string; name: string; what?: string; opt?: string; urgent?: boolean; run?: () => unknown }

const WEEKS = 3;
const date = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });

export async function page(s: Situation, subject: string, files: Found[], tasks: Task[], plan: week.Plan, toggle: (id: string) => unknown, now = new Date()): Promise<Line[]> {
  const c = await store.read().catch(courses.none), f = fold(subject), mine = (text: string) => fold(subjectOf(text, s.subjects).subject) === f;
  const out: Line[] = [], today = dayKey(now), minute = now.getHours() * 60 + now.getMinutes();
  for (const d of files.filter(x => !x.outside)) out.push({ key: d.path, group: "documents", name: stem(d.rel), opt: d.rel.split("/").slice(1, -1).join(" / "), run: () => openDocument(d.path) });
  for (const t of tasks.filter(t => !t.done && mine(t.text))) out.push({ key: t.id, group: "à faire", name: splitTag(t.text).rest, what: t.mins ? minsLabel(t.mins) : "", ...(t.due ? { opt: dueLabel(t.due, now), urgent: daysLeft(t.due, now) < 2 } : {}), run: () => toggle(t.id) });
  const next: { day: string; b: week.Block & { room?: string; off?: boolean } }[] = [];
  for (let n = 0, key = week.mondayOf(now); n < WEEKS; n++, key = week.shiftWeek(key, 1)) {
    const own = week.blocksOf(plan, key);
    for (const b of [...own.map(b => ({ ...b, room: courses.roomFor(c, key, b) })), ...courses.weekOf(c, key, s.known, own)]) {
      const day = week.dateOf(key, b.day).toISOString().slice(0, 10);
      if (mine(b.text) && (day > today || (day === today && b.end > minute)) && !s.exams.some(e => e.date === day && e.start === b.start)) next.push({ day, b });
    }
  }
  next.sort((a, b) => a.day.localeCompare(b.day) || a.b.start - b.b.start);
  for (const { day, b } of next.slice(0, 5)) out.push({ key: `${day} ${b.id}`, group: "prochaines séances", name: `${date(day)} ${week.clock(b.start)}`, what: subjectOf(b.text, s.subjects).kind, opt: b.off ? "annulé" : b.room ?? "" });
  for (const e of s.exams.filter(e => fold(e.subject) === f)) out.push({ key: `ex ${e.date}`, group: "examen", name: `${date(e.date)} ${week.clock(e.start)}`, what: e.kind, opt: [`J-${daysLeft(e.date, now)}`, e.room].filter(Boolean).join(" · "), urgent: daysLeft(e.date, now) < 8 });
  // Les fichiers du dossier visé par le pointer : les PDF d'abord.
  const pdf = (x: Found) => Number(!/\.pdf$/i.test(x.path));
  for (const d of files.filter(x => x.outside).sort((a, b) => pdf(a) - pdf(b) || a.rel.localeCompare(b.rel, "fr", { numeric: true }))) out.push({ key: d.path, group: "fichiers du cours", name: d.rel.slice(d.rel.lastIndexOf("/") + 1), opt: d.rel.split("/").slice(-2, -1)[0] ?? "", run: () => openDocument(d.path) });
  return out;
}
