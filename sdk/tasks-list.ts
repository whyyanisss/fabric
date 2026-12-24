/** La liste de tâches elle-même : lecture du fichier et opérations, sans interface ni accès au disque. */

import { fold } from "./text.ts";

export interface Task {
  id: string;
  text: string;
  done: boolean;
  /** Échéance, AAAA-MM-JJ. */
  due?: string;
  /** Temps estimé, en minutes : « TD ARCHI 2h ». */
  mins?: number;
}
/** Tâche retirée et la place qu'elle occupait, pour la remettre. */
export interface Removed { task: Task; at: number }

/** Lève une erreur si le contenu n'est pas une liste de tâches : mieux vaut ne rien écrire que l'écraser. */
export function parse(json: string): Task[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data) || !data.every(t => typeof t?.id === "string" && typeof t.text === "string" && typeof t.done === "boolean" && (t.due === undefined || typeof t.due === "string") && (t.mins === undefined || typeof t.mins === "number")))
    throw new Error("ce n'est pas une liste de tâches");
  return data as Task[];
}

export function add(list: Task[], typed: string, id: string, now = new Date()): Task[] {
  const { text, due, mins } = parseTask(typed, now);
  return text ? [...list, { id, text, done: false, ...(due && { due }), ...(mins && { mins }) }] : list;
}

export const toggle = (list: Task[], id: string): Task[] => list.map(t => (t.id === id ? { ...t, done: !t.done } : t));

/** Un texte vidé laisse la tâche telle qu'elle était ; la date retirée du texte retire l'échéance. */
export function edit(list: Task[], id: string, typed: string, now = new Date()): Task[] {
  const { text, due, mins } = parseTask(typed, now);
  return text ? list.map(t => (t.id === id ? { id: t.id, text, done: t.done, ...(due && { due }), ...(mins && { mins }) } : t)) : list;
}

export function remove(list: Task[], ids: string[]): { list: Task[]; removed: Removed[] } {
  const removed = list.flatMap((task, at) => (ids.includes(task.id) ? [{ task, at }] : []));
  return { list: list.filter(t => !ids.includes(t.id)), removed };
}

export function restore(list: Task[], removed: Removed[]): Task[] {
  const out = [...list];
  for (const { task, at } of removed) if (!out.some(t => t.id === task.id)) out.splice(at, 0, task);
  return out;
}

/** Ordre d'affichage : à faire d'abord (les échéances par date, puis le reste dans l'ordre de saisie), terminées ensuite. */
export function ordered(list: Task[]): Task[] {
  const todo = list.filter(t => !t.done);
  return [...todo.filter(t => t.due).sort((a, b) => a.due!.localeCompare(b.due!)), ...todo.filter(t => !t.due), ...list.filter(t => t.done)];
}

/* ---------- Échéances ---------- */

const pad = (n: number) => String(n).padStart(2, "0");
/** Date locale en AAAA-MM-JJ. */
export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];

/** Date écrite en français, ou null. Un jour de la semaine est le prochain ; une date sans année, la prochaine aussi. */
export function parseDate(typed: string, now: Date): string | null {
  const s = fold(typed).trim().replace(/^le /, "").replace(/\.$/, "");
  if (/^(aujourd['’]?hui|auj|ce soir)$/.test(s)) return dayKey(now);
  if (s === "demain") return dayKey(plus(now, 1));
  if (s === "apres-demain" || s === "apres demain") return dayKey(plus(now, 2));
  const rel = /^dans (\d{1,3}) (jours?|semaines?)$/.exec(s);
  if (rel) return dayKey(plus(now, Number(rel[1]) * (rel[2]!.startsWith("s") ? 7 : 1)));
  const week = s.length >= 3 ? WEEKDAYS.findIndex(d => d === s || (s.length === 3 && d.startsWith(s))) : -1;
  if (week >= 0) return dayKey(plus(now, (week - now.getDay() + 7) % 7 || 7));
  let day = 0, month = 0, year: number | null = null;
  const num = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/.exec(s), word = /^(\d{1,2})(?:er)? ([a-z]{3,})(?: (\d{4}))?$/.exec(s);
  if (num) { day = +num[1]!; month = +num[2]!; if (num[3]) year = +num[3] + (num[3].length === 2 ? 2000 : 0); }
  else if (word) {
    const hits = MONTHS.flatMap((m, i) => (m.startsWith(word[2]!) ? [i + 1] : []));
    if (hits.length !== 1) return null;
    day = +word[1]!; month = hits[0]!; if (word[3]) year = +word[3];
  } else return null;
  const at = (y: number) => { const d = new Date(y, month - 1, day); return d.getMonth() === month - 1 && d.getDate() === day ? dayKey(d) : null; };
  if (year !== null) return at(year);
  const next = at(now.getFullYear());
  return next && next >= dayKey(now) ? next : at(now.getFullYear() + 1);
}

/**
 * Échéance à la fin d'une tâche tapée : « rendre le TD pour vendredi », « … avant le 12/01 », « … @demain ». Sans l'un
 * de ces mots, la date reste du texte (« préparer le cours de lundi »).
 */
export function parseDue(typed: string, now: Date): { text: string; due?: string } {
  const clean = typed.trim();
  const at = [...clean.matchAll(/(?:^|\s)(?:@\s*|pour\s+|avant\s+)(?=\S)/giu)];
  for (const m of at) {
    const due = parseDate(clean.slice(m.index + m[0].length), now), text = clean.slice(0, m.index).trim();
    if (due && text) return { text, due };
  }
  return { text: clean };
}

/** Tâche tapée : son échéance, et le temps qu'elle demande s'il est écrit à la fin (« 2h », « 1h30 », « 45 min »). */
export function parseTask(typed: string, now: Date): { text: string; due?: string; mins?: number } {
  const read = (s: string): { text: string; mins?: number } => {
    // « à 14h », « de 8h » : une heure de la journée, pas une durée.
    const m = /^(.*\S)\s+(?:(\d{1,2})\s?h(?:\s?([0-5]\d))?|(\d{1,3})\s?min(?:utes?)?)$/iu.exec(s);
    if (!m || /(?:^|\s)(?:à|a|de|vers|dès|avant|après)$/iu.test(m[1]!)) return { text: s };
    const mins = m[4] ? +m[4] : +m[2]! * 60 + +(m[3] ?? 0);
    return mins ? { text: m[1]!, mins } : { text: s };
  };
  const whole = parseDue(typed, now);
  if (whole.due) return { ...read(whole.text), due: whole.due };
  // La durée peut aussi suivre la date : « TD pour vendredi 2h ».
  const cut = read(whole.text), again = parseDue(cut.text, now);
  return { text: again.text, ...(again.due && { due: again.due }), ...(cut.mins && { mins: cut.mins }) };
}

/** Temps en clair : « 2h », « 1h30 », « 45 min ». */
export const minsLabel = (m: number): string => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`);

/** Texte à modifier : la tâche, son temps, sa date en clair avec l'année (une date passée le reste). */
export const editable = (t: Task): string => [t.text, t.mins ? minsLabel(t.mins) : "", t.due ? `@${t.due.split("-").reverse().join("/")}` : ""].filter(Boolean).join(" ");

/** Jours restants (négatif : en retard). */
export const daysLeft = (due: string, now: Date): number => Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${dayKey(now)}T00:00:00Z`)) / 86_400_000);

export function dueLabel(due: string, now: Date): string {
  const n = daysLeft(due, now);
  if (n < -1) return `${-n} j de retard`;
  if (n < 2) return ["hier", "aujourd'hui", "demain"][n + 1]!;
  const d = new Date(`${due}T00:00:00Z`), f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...o }).format(d);
  return n < 7 ? f({ weekday: "long" }) : f({ day: "numeric", month: "short", ...(due.slice(0, 4) !== String(now.getFullYear()) && n > 180 && { year: "numeric" }) });
}
