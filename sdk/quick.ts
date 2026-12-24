import { calc } from "./calc.ts";
import * as store from "./tasks-store.ts";
import { dueLabel, minsLabel, parseDate, parseTask, type Task } from "./tasks-list.ts";
import { toast } from "./ui.ts";

/** Ce qui se fait en le tapant, sans quitter la page : un calcul, une tâche. Partagé par Ctrl+K et le lanceur. */
export interface Quick { key: string; group: string; name: string; detail: string; run: () => Promise<void> }

/** « rendre TD vendredi » : ici la date se voit avant de valider, elle n'a donc pas besoin de « pour ». */
export function readTask(typed: string, now: Date): Pick<Task, "text" | "due" | "mins"> {
  const t = parseTask(typed, now), words = t.text.split(/\s+/);
  if (!t.due) for (let n = Math.min(3, words.length - 1); n > 0; n--) {
    const due = parseDate(words.slice(-n).join(" "), now), text = words.slice(0, -n).join(" ");
    if (due && !/(?:^|\s)(?:du?|des?|le|à|ce)$/i.test(text)) return { ...parseTask(text, now), due, ...(t.mins ? { mins: t.mins } : {}) };
  }
  return t;
}

export function quick(line: string, now = new Date()): Quick[] {
  const c = calc(line);
  if (c) return [{ key: "calc", group: "calcul", name: c.text, detail: c.also || "copier", run: async () => { await navigator.clipboard.writeText(c.text.replaceAll("_", "")); toast(`${c.text} copié`, { kind: "ok" }); } }];
  const m = /^(?:t[âa]ches?|todo)\s+(\S.*)$/i.exec(line.trim()), t = m && readTask(m[1]!, now);
  if (!m || !t?.text) return [];
  return [{ key: "task", group: "nouvelle tâche", name: t.text, detail: [t.mins ? minsLabel(t.mins) : "", t.due ? dueLabel(t.due, now) : ""].filter(Boolean).join(" · "), run: async () => {
    await store.change(list => [...list, { id: crypto.randomUUID(), done: false, ...t }]);
    toast(`${t.text}${t.due ? ` · ${dueLabel(t.due, now)}` : ""}`, { kind: "ok" });
  } }];
}
