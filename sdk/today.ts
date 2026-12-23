import { daysLeft, type Task } from "./tasks-list.ts";
import { blocksOf, clock, mondayOf, type Plan } from "./week-plan.ts";

/** La journée en une ligne, pour l'accueil du lanceur : échéances, puis ce qui est prévu maintenant et ensuite. */
export function todayLine(tasks: Task[], plan: Plan, now: Date): { text: string; urgent: boolean } {
  const todo = tasks.filter(t => !t.done), left = todo.flatMap(t => (t.due ? [daysLeft(t.due, now)] : []));
  const late = left.filter(n => n < 0).length, today = left.filter(n => n === 0).length, tomorrow = left.filter(n => n === 1).length;
  const min = now.getHours() * 60 + now.getMinutes(), day = (now.getDay() + 6) % 7;
  const blocks = blocksOf(plan, mondayOf(now)).filter(b => b.day === day).sort((a, b) => a.start - b.start);
  const at = blocks.find(b => b.start <= min && min < b.end), next = blocks.find(b => b.start > min);
  const name = (s: string) => s.trim() || "(sans nom)";
  const parts = [
    late ? `${late} en retard` : "",
    today ? `${today} pour aujourd'hui` : "",
    !late && !today && tomorrow ? `${tomorrow} pour demain` : "",
    at ? `${name(at.text)} jusqu'à ${clock(at.end)}` : "",
    next ? `${clock(next.start)} ${name(next.text)}` : ""
  ].filter(Boolean);
  return { text: parts.join(" · ") || (todo.length ? `${todo.length} à faire` : "liste et semaines"), urgent: late > 0 || today > 0 };
}
