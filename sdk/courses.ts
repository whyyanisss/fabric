/**
 * Emploi du temps du master d'informatique (cal.ufr-info-p6.jussieu.fr) : lecture des agendas et choix de ses cours.
 * Les séances se superposent aux blocs de la semaine sans y être recopiées : une salle qui change est à jour partout.
 * Ni disque, ni réseau, ni page ici (courses-store.ts s'en charge).
 */
import { fold, splitTag, tagKey } from "./text.ts";
import { dateOf, type Block } from "./week-plan.ts";

/** Agendas lus d'office : le parcours, les cours pris ailleurs (NOYAU est au parcours SAR), le calendrier des semaines. */
export const COMMON = "MasterInfo/M1";
export const DEFAULTS = ["SESI/M1_SESI", "SAR/M1_SAR"];
/** Agendas proposés, sous le chemin qu'ils ont sur le serveur. */
export const CALENDARS = ["ANDROIDE", "BIM", "DAC", "IMA", "IQ", "RES", "SAR", "SESI", "SFPN", "STL"].flatMap(p => [`${p}/M1_${p}`, `${p}/M2_${p}`]);
export const calendarName = (path: string): string => path.split("/")[1]!.replace("_", " ");

/** Séance brute, telle que l'agenda la donne. `date` AAAA-MM-JJ, minutes depuis minuit ; journée entière : `end` = 0. */
export interface Session { cal: string; date: string; until?: string; start: number; end: number; name: string; place: string }
/** Ce qui est gardé dans `data/.cours.json`. */
export interface Courses {
  /** Agendas lus, le premier est le parcours. */
  calendars: string[];
  /** Matières suivies ; `null` tant que rien n'est choisi : celles qu'on a déjà dans ses tâches, blocs et dossiers. */
  subjects: string[] | null;
  /** Séries masquées (« ARCHI TD1 ») : les autres groupes. */
  off: string[];
  /** Dernière lecture (ms). */
  read: number;
  sessions: Session[];
}
export const none = (): Courses => ({ calendars: DEFAULTS, subjects: null, off: [], read: 0, sessions: [] });

export function parse(json: string): Courses {
  const d = JSON.parse(json) as Partial<Courses> | null;
  if (!d || !Array.isArray(d.calendars) || !Array.isArray(d.off) || !Array.isArray(d.sessions)) throw new Error("ce n'est pas un emploi du temps");
  return { ...none(), ...d };
}

/* ---------- Agenda iCalendar ---------- */

const unescape = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").replace(/\s+/g, " ").trim();
const day = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const paris = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });

/** « 20270104T083000 », en heure de Paris ; un instant UTC (« …Z ») y est ramené. */
function when(v: string): { date: string; min: number; whole: boolean } {
  if (!v.includes("T")) return { date: day(v), min: 0, whole: true };
  if (v.endsWith("Z")) {
    const [d, t] = paris.format(new Date(`${day(v)}T${v.slice(9, 11)}:${v.slice(11, 13)}:00Z`)).split(" ");
    return { date: d!, min: +t!.slice(0, 2) * 60 + +t!.slice(3, 5), whole: false };
  }
  return { date: day(v), min: +v.slice(9, 11) * 60 + +v.slice(11, 13), whole: false };
}

const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
/** Dates d'une séance répétée (chaque jour, chaque semaine) ; toute autre règle ne garde que la première. */
function repeat(first: string, rule: string): string[] {
  const r = Object.fromEntries(rule.split(";").map(p => p.split("="))) as Record<string, string>;
  const every = r.FREQ === "WEEKLY" ? 7 : r.FREQ === "DAILY" ? 1 : 0;
  if (!every) return [first];
  const last = r.UNTIL ? when(r.UNTIL).date : plus(first, 366), max = r.COUNT ? +r.COUNT : Infinity, step = every * (+(r.INTERVAL ?? 1) || 1);
  const monday = plus(first, -((new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7));
  const on = every === 7 && r.BYDAY ? r.BYDAY.split(",").map(d => WEEKDAYS.indexOf(d)).filter(i => i >= 0).sort((a, b) => a - b) : null;
  const out: string[] = [];
  for (let from = on ? monday : first; from <= last && out.length < max; from = plus(from, step))
    for (const d of on ? on.map(i => plus(from, i)) : [from]) if (d >= first && d <= last && out.length < max) out.push(d);
  return out;
}

/** Toutes les séances d'une réponse CalDAV (ou d'un fichier .ics). */
export function readCalendar(cal: string, reply: string): Session[] {
  const text = reply.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&#(?:13|xD);/gi, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\r/g, "").replace(/\n[ \t]/g, "");
  const out: Session[] = [], moved = new Map<string, Set<string>>();
  const events = (text.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? []).map(v => {
    // Une alarme a ses propres champs.
    const body = v.replace(/BEGIN:VALARM[\s\S]*?END:VALARM/g, "");
    const all = (k: string) => [...body.matchAll(new RegExp(`^${k}(?:;[^:\n]*)?:(.*)$`, "gm"))].map(m => m[1]!.trim());
    return { all, one: (k: string) => all(k)[0] ?? "" };
  });
  for (const e of events) if (e.one("RECURRENCE-ID")) moved.set(e.one("UID"), (moved.get(e.one("UID")) ?? new Set()).add(when(e.one("RECURRENCE-ID")).date));
  for (const e of events) {
    if (!e.one("DTSTART")) continue;
    const a = when(e.one("DTSTART")), b = e.one("DTEND") ? when(e.one("DTEND")) : a;
    const skip = new Set([...e.all("EXDATE").flatMap(x => x.split(",").map(d => when(d).date)), ...(e.one("RECURRENCE-ID") ? [] : moved.get(e.one("UID")) ?? [])]);
    const cancelled = e.one("STATUS") === "CANCELLED" ? " ANNULÉ" : "";
    for (const date of e.one("RRULE") ? repeat(a.date, e.one("RRULE")) : [a.date]) if (!skip.has(date))
      out.push({ cal, date, start: a.min, end: a.whole ? 0 : b.date > a.date ? 1440 : b.min, name: unescape(e.one("SUMMARY")) + cancelled, place: unescape(e.one("LOCATION")), ...(a.whole && { until: plus(b.date, b.date > a.date ? -1 : 0) }) });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || x.start - y.start);
}

/* ---------- Ce qu'est une séance ---------- */

export interface Course { subject: string; kind: string; exam: boolean; off: boolean; room: string; link: string }

/** « UM4IN100-ARCHI1-TD2 » : ARCHI, TD2. Sans code d'UE (« Conférence métiers »), le nom entier est la matière. */
export function describe(s: Pick<Session, "name" | "place">): Course {
  const off = /annul/i.test(`${s.name} ${s.place}`), link = /https?:\/\/\S+/.exec(`${s.place} ${s.name}`)?.[0] ?? "";
  const name = s.name.replace(/https?:\/\/\S+/g, "").replace(/[-–\s]*annul[ée]e?s?/gi, "").replace(/\s*(à|a)\s+distance/gi, "").trim();
  const code = /^(?:[UL]?M?\d?U?M?\d[A-Z]{2}\w*\d)\s*-\s*(.+)$/.exec(name), parts = (code?.[1] ?? name).split(/\s*-\s*/).filter(Boolean);
  let subject = parts[0] ?? name, kind = parts.slice(1).join(" ");
  if (code) {
    const [first = "", ...rest] = subject.split(/\s+/);
    subject = first.replace(/(?<=\p{L}{2})\d+$/u, "").toUpperCase();
    kind = [...rest, kind].join(" ").trim();
  } else if (/^anglais/i.test(subject)) subject = "ANGLAIS";
  else { subject = name; kind = ""; }
  if (subject === "ANGLAIS") kind = "Cours";
  const exam = /\bER\s*\d|examen/i.exec(kind);
  if (exam) {
    const n = /(?:\bER|examen\s*R)\s*(\d)/i.exec(kind)?.[1];
    kind = `${/anglais/i.test(kind) ? "anglais " : ""}${n ? `ER${n}` : kind.replace(/\*/g, "").trim()}`;
  } else if (/anglais/i.test(kind)) kind = "Cours anglais";
  else kind = kind.replace(/\*/g, "").replace(/\bcours\b/gi, "Cours").replace(/\b(TD|TP|TME)\s+(\d)/g, "$1$2").replace(/\bGpe\s+/g, "").trim();
  return { subject, kind, exam: !!exam, off, room: roomOf(s.place, link), link };
}

function roomOf(place: string, link: string): string {
  if (link || /^[àa] distance$/i.test(place.trim())) return "à distance";
  if (/^(annul|réservation)/i.test(place)) return "";
  const p = place.replace(/\(?r[ée]servation\s*n?[°:]?\s*:?\s*\d+\)?/gi, "").replace(/\bsalles?\s+sesi\s*:?\s*/i, "").replace(/\bsalles?\s*:?\s*/i, "").replace(/\bamphi\s*\.?\s*(\w+)/gi, (_, n: string) => `Amphi ${n.length > 3 ? n[0]! + n.slice(1).toLowerCase() : n}`).replace(/bâtiment\s+/i, "").replace(/,\s*/g, " ").trim();
  return /moodle/i.test(p) ? "voir Moodle" : p;
}

const seriesOf = (c: Course) => `${c.subject} ${c.kind}`.trim();

export interface Subject { name: string; cal: string; on: boolean; coded: boolean; series: { key: string; kind: string; on: boolean }[] }

/**
 * Les matières des agendas lus. Une matière présente dans deux agendas est celle du premier. `known` : les tags et
 * dossiers qu'on a déjà, qui décident de ce qui est suivi tant qu'on n'a rien choisi.
 */
export function subjects(c: Courses, known: Set<string>): Subject[] {
  const all = new Map<string, Subject>();
  for (const cal of c.calendars) for (const s of c.sessions) {
    if (s.cal !== cal || !s.end) continue;
    const d = describe(s), coded = d.subject === d.subject.toUpperCase();
    const at = all.get(d.subject) ?? { name: d.subject, cal, coded, on: c.subjects ? c.subjects.includes(d.subject) : coded ? known.has(fold(d.subject)) || (d.subject === "ANGLAIS" && cal === c.calendars[0]) : cal === c.calendars[0], series: [] };
    if (at.cal !== cal) continue;
    all.set(d.subject, at);
    const key = seriesOf(d);
    if (!d.exam && !d.off && d.kind && !at.series.some(x => x.key === key)) at.series.push({ key, kind: d.kind, on: !c.off.includes(key) });
  }
  for (const s of all.values()) s.series.sort((a, b) => a.kind.localeCompare(b.kind, "fr", { numeric: true }));
  return [...all.values()].sort((a, b) => Number(b.coded) - Number(a.coded) || a.name.localeCompare(b.name));
}

/** Bloc d'emploi du temps : il se lit, il ne se déplace pas. */
export interface CourseBlock extends Block { room: string; exam: boolean; off: boolean; link: string }

/** Séances suivies de la semaine `key` (son lundi). Un bloc à soi au même horaire et du même tag prend leur place. */
export function weekOf(c: Courses, key: string, known: Set<string>, own: Block[] = []): CourseBlock[] {
  const followed = new Map(subjects(c, known).filter(s => s.on).map(s => [s.name, s])), out = new Map<string, CourseBlock>();
  const days = new Map(Array.from({ length: 7 }, (_, i) => [dateOf(key, i).toISOString().slice(0, 10), i]));
  for (const s of c.sessions) {
    const i = days.get(s.date);
    if (i === undefined || !s.end) continue;
    const d = describe(s), name = seriesOf(d);
    if (followed.get(d.subject)?.cal !== s.cal || c.off.includes(name)) continue;
    const end = Math.max(s.end, s.start + 15);
    if (own.some(b => b.day === i && b.start === s.start && b.end === end && fold(b.text).includes(fold(d.subject)))) continue;
    const id = `cours ${s.date} ${s.start} ${name}`;
    out.set(id, { id, day: i, start: s.start, end, text: name, room: d.room, exam: d.exam, off: d.off, link: d.link });
  }
  return [...out.values()];
}

/** Salle d'un examen ou d'un cours qu'on a posé soi-même au même horaire. */
export function roomFor(c: Courses, key: string, b: Block): string {
  const date = dateOf(key, b.day).toISOString().slice(0, 10);
  for (const s of c.sessions) if (s.date === date && s.start === b.start && s.end === b.end) {
    const d = describe(s);
    if (fold(b.text).includes(fold(d.subject))) return d.room;
  }
  return "";
}

/** Prochain examen de chaque matière suivie, le plus proche d'abord. */
export function exams(c: Courses, known: Set<string>, from: string): { subject: string; kind: string; date: string; start: number; room: string }[] {
  const on = new Map(subjects(c, known).filter(s => s.on).map(s => [s.name, s.cal]));
  return c.sessions.flatMap(s => {
    const d = s.end && s.date >= from ? describe(s) : null;
    return d?.exam && !d.off && on.get(d.subject) === s.cal ? [{ subject: d.subject, kind: d.kind, date: s.date, start: s.start, room: d.room }] : [];
  });
}

/** Ce que l'agenda commun dit d'une semaine : « cours 8 · TD/TME 7 », « examens R2 », « vacances ». */
export function weekName(c: Courses, key: string): string {
  const thursday = dateOf(key, 3).toISOString().slice(0, 10);
  const names = c.sessions.filter(s => s.cal === COMMON && !s.end && s.date <= thursday && (s.until ?? s.date) >= dateOf(key, 0).toISOString().slice(0, 10)).map(s => s.name);
  const name = names.find(n => /^M\dS\d_/.test(n)) ?? names.find(n => /vacances|férié/i.test(n));
  if (!name) return "";
  return name.replace(/^M\dS\d_/, "").split("_").map(p => p.replace(/^Cours(\d+)$/, "cours $1").replace(/^(TD\/TME)(\d+)$/, "$1 $2").replace(/^ExamenR(\d)$/, "examens R$1").replace(/^(Semaine|Vacances)/, w => w.toLowerCase()).replace(/^vacances Fin/, "vacances de fin")).join(" · ");
}

/** Tags déjà employés (blocs et tâches) : la première idée de ce qu'on suit. */
export const tagsOf = (texts: { text: string }[]): string[] => texts.flatMap(t => {
  const { tag, rest } = splitTag(t.text);
  // « ER MOBJ » : la matière est le mot d'après.
  return tag ? [tagKey(t.text), ...rest.split(/\s+/).slice(0, 1).filter(Boolean).map(fold)] : [];
});
