/**
 * Semaines de la liste de tâches : des blocs posés sur une grille jours × heures. Une semaine datée
 * commence vide ; la semaine type est un modèle qu'on peut y reprendre. Ce module ne touche ni au disque ni à la page.
 */

import { fold, splitTag, tagKey } from "./text.ts";

export interface Block {
  id: string;
  /** 0 = lundi … 6 = dimanche. */
  day: number;
  /** Minutes depuis minuit, début inclus, fin exclue. */
  start: number;
  end: number;
  text: string;
}
/** Tout le fichier : la semaine type, et les semaines planifiées, par date de leur lundi (AAAA-MM-JJ). */
export interface Plan { type: Block[]; weeks: Record<string, Block[]> }
/** Lundi d'une semaine datée, ou `null` pour la semaine type. */
export type WeekKey = string | null;

export const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
/** Pas de la grille, en minutes : tout début et toute fin y sont ramenés. */
export const STEP = 15;
/** La journée de la grille : de 6h à minuit. */
export const DAY_START = 6 * 60;
export const DAY_END = 24 * 60;

export const snap = (min: number): number => Math.round(min / STEP) * STEP;
const clampDay = (d: number) => Math.max(0, Math.min(6, Math.round(d)));

/**
 * Lève une erreur si le contenu n'est pas un planning : mieux vaut ne rien écrire que l'écraser.
 * Un simple tableau est l'ancien format, sans dates : il devient la semaine type.
 */
export function parse(json: string): Plan {
  const data = JSON.parse(json) as Partial<Plan> | Block[] | null;
  const ok = (b: Block) => typeof b?.id === "string" && typeof b.text === "string" && [b.day, b.start, b.end].every(n => typeof n === "number" && Number.isFinite(n));
  const list = (l: unknown): l is Block[] => Array.isArray(l) && l.every(ok);
  if (list(data)) return { type: data, weeks: {} };
  if (!data || Array.isArray(data) || !list(data.type) || !data.weeks || typeof data.weeks !== "object" || Array.isArray(data.weeks)
    || !Object.entries(data.weeks).every(([k, l]) => /^\d{4}-\d\d-\d\d$/.test(k) && list(l))) throw new Error("ce n'est pas un planning de semaines");
  return { type: data.type, weeks: data.weeks };
}

/** Blocs propres à une semaine ; `undefined` si elle n'a jamais été planifiée. */
export const own = (plan: Plan, key: WeekKey): Block[] | undefined => (key === null ? plan.type : plan.weeks[key]);
/** Blocs à montrer pour une semaine. */
export const blocksOf = (plan: Plan, key: WeekKey): Block[] => own(plan, key) ?? [];
/** Remplace les blocs d'une semaine ; `undefined` : comme jamais planifiée. */
export function setBlocks(plan: Plan, key: WeekKey, blocks: Block[] | undefined): Plan {
  if (key === null) return { ...plan, type: blocks ?? [] };
  const { [key]: _, ...weeks } = plan.weeks;
  return { ...plan, weeks: blocks ? { ...weeks, [key]: blocks } : weeks };
}

// Dates comptées en UTC : le changement d'heure ne décale pas les jours.
const DAY_MS = 86_400_000;
const utc = (key: string) => Date.parse(`${key}T00:00:00Z`);
/** Date du jour `day` (0 = lundi) de la semaine `key`. */
export const dateOf = (key: string, day: number): Date => new Date(utc(key) + day * DAY_MS);
/** Lundi de la semaine qui contient cette date locale. */
export const mondayOf = (d: Date): string =>
  new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))).toISOString().slice(0, 10);
/** Lundi `n` semaines plus tard (ou plus tôt). */
export const shiftWeek = (key: string, n: number): string => dateOf(key, 7 * n).toISOString().slice(0, 10);
/** « 21 – 27 déc. 2026 », « 28 déc. 2026 – 3 janv. 2027 ». */
export function weekLabel(key: string): string {
  const a = dateOf(key, 0), b = dateOf(key, 6), year = a.getUTCFullYear() !== b.getUTCFullYear(), month = a.getUTCMonth() !== b.getUTCMonth();
  const text = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", timeZone: "UTC", ...o }).format(d);
  return `${text(a, { ...(month && { month: "short" }), ...(year && { year: "numeric" }) })} – ${text(b, { month: "short", year: "numeric" })}`;
}

/** Créneau entre deux instants (dans n'importe quel ordre), ramené à la grille et d'au moins un pas. */
export function span(a: number, b: number): { start: number; end: number } {
  let start = snap(Math.min(a, b)), end = snap(Math.max(a, b));
  start = Math.max(DAY_START, Math.min(DAY_END - STEP, start));
  end = Math.max(start + STEP, Math.min(DAY_END, end));
  return { start, end };
}

export function add(list: Block[], b: Omit<Block, "start" | "end"> & { start: number; end: number }): Block[] {
  return [...list, { ...b, day: clampDay(b.day), ...span(b.start, b.end), text: b.text.trim() }];
}

/** Déplace un bloc (même durée) : il reste dans la journée. */
export function move(list: Block[], id: string, day: number, start: number): Block[] {
  return list.map(b => {
    if (b.id !== id) return b;
    const len = b.end - b.start, s = Math.max(DAY_START, Math.min(DAY_END - len, snap(start)));
    return { ...b, day: clampDay(day), start: s, end: s + len };
  });
}

/** Change la fin d'un bloc (au moins un pas après son début). */
export const resize = (list: Block[], id: string, end: number): Block[] =>
  list.map(b => (b.id === id ? { ...b, end: Math.max(b.start + STEP, Math.min(DAY_END, snap(end))) } : b));

/** Change le début d'un bloc, sa fin restant en place (au moins un pas avant elle, pas avant 6h). */
export const resizeStart = (list: Block[], id: string, start: number): Block[] =>
  list.map(b => (b.id === id ? { ...b, start: Math.min(b.end - STEP, Math.max(DAY_START, snap(start))) } : b));

/** Décale un bloc de `days` jours et de `minutes` : au bord de la semaine ou de la journée, il s'arrête. */
export function nudge(list: Block[], id: string, days: number, minutes: number): Block[] {
  const b = list.find(x => x.id === id);
  return b ? move(list, id, b.day + days, b.start + minutes) : list;
}
/** Allonge (ou raccourcit) un bloc par la fin. */
export function stretch(list: Block[], id: string, minutes: number): Block[] {
  const b = list.find(x => x.id === id);
  return b ? resize(list, id, b.end + minutes) : list;
}

/** Bloc suivant (`step` 1) ou précédent (-1) dans l'ordre de la semaine ; sans choix, le premier ou le dernier. */
export function neighbour(list: Block[], id: string | null, step: 1 | -1): string | null {
  const all = [...list].sort((a, b) => a.day - b.day || a.start - b.start || b.end - a.end);
  const at = all.findIndex(b => b.id === id);
  return (at < 0 ? all.at(step > 0 ? 0 : -1) : all[at + step] ?? all[at])?.id ?? null;
}

export const edit = (list: Block[], id: string, text: string): Block[] => list.map(b => (b.id === id ? { ...b, text: text.trim() } : b));

export const remove = (list: Block[], id: string): Block[] => list.filter(b => b.id !== id);

/**
 * Blocs d'un même jour qui se chevauchent : côte à côte. Pour chaque bloc, sa colonne et le nombre de colonnes de
 * son groupe (blocs reliés par des chevauchements), comme un agenda.
 */
export function lanes(list: Block[]): Map<string, { col: number; cols: number }> {
  const out = new Map<string, { col: number; cols: number }>();
  for (let day = 0; day < 7; day++) {
    const items = list.filter(b => b.day === day).sort((a, b) => a.start - b.start || b.end - a.end);
    let group: Block[] = [], ends: number[] = [], groupEnd = -1;
    const flush = () => { for (const b of group) out.get(b.id)!.cols = ends.length; group = []; ends = []; };
    for (const b of items) {
      if (b.start >= groupEnd) { flush(); groupEnd = -1; }
      let col = ends.findIndex(e => e <= b.start);
      if (col < 0) { col = ends.length; ends.push(b.end); } else ends[col] = b.end;
      out.set(b.id, { col, cols: 0 });
      group.push(b);
      groupEnd = Math.max(groupEnd, b.end);
    }
    flush();
  }
  return out;
}

/** Heures par tag (« ARCHI » : 12 h 30), ou par nom pour un bloc sans tag, du plus au moins chargé : la répartition de la semaine. */
export function totals(list: Block[]): { text: string; minutes: number }[] {
  const by = new Map<string, { text: string; minutes: number }>();
  for (const b of list) {
    const k = tagKey(b.text), t = by.get(k) ?? { text: splitTag(b.text).tag || b.text.trim() || "(sans nom)", minutes: 0 };
    t.minutes += b.end - b.start;
    by.set(k, t);
  }
  return [...by.values()].sort((a, b) => b.minutes - a.minutes || a.text.localeCompare(b.text));
}

/** Bloc où une tâche est placée : celui qui porte son nom, sinon un bloc nommé de son seul tag. */
export function placeOf(list: Block[], text: string): Block | undefined {
  const name = (s: string) => { const { tag, rest } = splitTag(s); return fold(`${tag} ${rest}`.trim()); };
  return list.find(b => name(b.text) === name(text)) ?? list.find(b => name(b.text) === tagKey(text));
}

export const duration = (min: number): string => (min % 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min / 60} h`);
/** « mar 14h – 15h30 ». */
export const when = (b: Block): string => `${DAYS[b.day]!.toLowerCase()} ${clock(b.start)} – ${clock(b.end)}`;
export const clock = (min: number): string => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;

/**
 * Teinte de chaque tag, blocs et tâches confondus : dans l'ordre où ils apparaissent, douze teintes espacées, pour
 * que deux tags différents ne se confondent pas.
 */
export function palette(list: { text: string }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { text } of list) {
    const k = tagKey(text);
    if (!out.has(k)) out.set(k, (((out.size * 5) % 12) * 30 + 200) % 360);
  }
  return out;
}

/* ---------- Placement automatique ---------- */

export interface ToPlace { text: string; mins?: number; due?: string }
/** Heures où l'on travaille d'habitude, d'après ses blocs ; 9h – 20h sans assez d'exemples. */
export function habit(plan: Plan): { from: number; to: number } {
  const all = [plan.type, ...Object.values(plan.weeks)].flat();
  if (all.length < 5) return { from: 9 * 60, to: 20 * 60 };
  // Le quart le plus tôt et le quart le plus tard : un seul matin d'examen ne fait pas une habitude.
  const at = (l: number[], q: number) => [...l].sort((a, b) => a - b)[Math.floor(q * (l.length - 1))]!;
  return { from: at(all.map(b => b.start), 0.25), to: at(all.map(b => b.end), 0.75) };
}

/**
 * Pose chaque tâche dans les premiers trous avant son échéance (sept jours sans date) : trois heures au plus par jour
 * et par tâche, en morceaux d'une demi-heure au moins, hors des blocs déjà là (`busy` : les cours). Renvoie les blocs à ajouter par semaine,
 * et les tâches qui n'ont pas toute leur place.
 */
export function fill(plan: Plan, tasks: ToPlace[], busy: (key: string) => Block[], now: Date, id: () => string): { add: Map<string, Block[]>; short: string[] } {
  const { from, to } = habit(plan), monday = mondayOf(now), today = (now.getDay() + 6) % 7, minute = now.getHours() * 60 + now.getMinutes();
  const add = new Map<string, Block[]>(), short: string[] = [];
  const taken = (key: string, day: number) => [...blocksOf(plan, key), ...busy(key), ...(add.get(key) ?? [])].filter(b => b.day === day).sort((a, b) => a.start - b.start);
  for (const t of [...tasks].sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"))) {
    let left = snap(t.mins ?? 60);
    const last = t.due ? Math.round((utc(t.due) - utc(monday)) / DAY_MS) : today + 7;
    // La veille au plus tard ; pour le jour même, ce jour-là.
    for (let d = today; d <= Math.max(today, t.due ? last - 1 : last) && left > 0; d++) {
      const key = shiftWeek(monday, Math.floor(d / 7)), day = d % 7;
      let quota = Math.min(left, 180);
      let at = Math.max(from, d === today ? Math.ceil((minute + 5) / 30) * 30 : 0);
      for (const b of [...taken(key, day), { start: to, end: to }]) {
        const room = Math.min(b.start, to) - at, piece = Math.min(quota, Math.floor(room / STEP) * STEP);
        if (quota > 0 && piece >= Math.min(30, quota)) {
          add.set(key, [...(add.get(key) ?? []), { id: id(), day, start: at, end: at + piece, text: t.text }]);
          left -= piece;
          quota -= piece;
        }
        at = Math.max(at, b.end);
      }
    }
    if (left > 0) short.push(t.text);
  }
  return { add, short };
}
