/**
 * Salaire estimé : les heures d'un mois civil sont payées avec la fiche du mois suivant, qui porte aussi la base
 * mensualisée. Heures complémentaires comptées à la semaine (du lundi au dimanche, rattachée au mois de son dimanche).
 */
import type { Day } from "./kelio.ts";

export interface Contract {
  /** Taux horaire brut ; 0 : pas encore saisi. */
  rate: number;
  /** Heures du contrat par semaine, pause payée comprise. */
  weeklyHours: number;
  /** Pause payée, en % du temps travaillé. */
  paidBreak: number;
  /** Majoration des heures complémentaires : jusqu'à 1/10 du contrat, puis au-delà. */
  extra1: number;
  extra2: number;
  /** Taux horaire sur lequel portent ces majorations ; 0 : le taux de base. */
  extraRate: number;
  sunday: number;
  night: number;
  nightFrom: number;
  nightTo: number;
  /** Prime par heure travaillée. */
  perHour: number;
  /** Prime d'ancienneté, en % du brut (hors prime horaire). */
  seniority: number;
  /** Prime brute fixe par mois. */
  bonus: number;
  /** Cotisations salariales, en % du brut, et réduction sur les heures complémentaires. */
  contributions: number;
  extraRelief: number;
  /** Part du salarié par titre-restaurant (un par jour travaillé). */
  mealShare: number;
  /** Montant net fixe ajouté chaque mois (blanchissage…). */
  netExtra: number;
}

export const DEFAULT_CONTRACT: Contract = {
  rate: 0, weeklyHours: 10, paidBreak: 5, extra1: 10, extra2: 25, extraRate: 0, sunday: 0, night: 0, nightFrom: 21, nightTo: 6,
  perHour: 0, seniority: 0, bonus: 0, contributions: 21.5, extraRelief: 11.31, mealShare: 0, netExtra: 0
};

export interface Pay {
  worked: number;
  workedDays: number;
  extraHours: number;
  sundayHours: number;
  nightHours: number;
  lines: [label: string, amount: number][];
  gross: number;
  net: number;
  warnings: string[];
}

const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(date).getUTCDay();
/** Dimanche qui termine la semaine de ce jour. */
const sundayOf = (date: string) => addDays(date, (7 - weekday(date)) % 7);
export const nextMonth = (month: string) => addDays(`${month}-28`, 7).slice(0, 7);

const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));

/** Minutes de nuit d'un jour : présences avant `nightTo` ou après `nightFrom`. */
const nightMinutes = (day: Day, c: Contract) => day.spans.reduce((s, [a, b]) => s + overlap(a, b, 0, c.nightTo * 60) + overlap(a, b, c.nightFrom * 60, 1440), 0);

/** `month` : le mois des heures (AAAA-MM). `all` : tous les jours connus, pour la semaine commencée le mois d'avant. */
export function pay(all: Day[], month: string, c: Contract): Pay {
  const inside = all.filter(d => d.date.startsWith(month));
  const weeks = new Map<string, number>();
  for (const d of all) {
    const end = sundayOf(d.date);
    if (end.startsWith(month)) weeks.set(end, (weeks.get(end) ?? 0) + d.worked);
  }
  const warnings: string[] = [];
  const known = new Set(all.map(d => d.date));
  const first = `${month}-01`, length = Number(addDays(`${nextMonth(month)}-01`, -1).slice(8));
  const needed = [...Array.from({ length }, (_, i) => addDays(first, i)), addDays(sundayOf(first), -6)];
  const missing = needed.filter(d => !known.has(d)).sort();
  if (missing.length) {
    const fr = (d: string) => d.split("-").reverse().join("/");
    warnings.push(`Jours absents des bilans importés, entre le ${fr(missing[0]!)} et le ${fr(missing.at(-1)!)} : le montant est incomplet.`);
  }

  const paid = c.paidBreak / 100;
  // Le contrat compte la pause payée : on travaille un peu moins que les heures du contrat.
  const threshold = c.weeklyHours * 60 / (1 + paid), tenth = c.weeklyHours * 6;
  let low = 0, high = 0;
  for (const worked of weeks.values()) {
    const extra = Math.max(0, worked - threshold);
    low += Math.min(extra, tenth);
    high += Math.max(0, extra - tenth);
  }
  const worked = inside.reduce((s, d) => s + d.worked, 0);
  const workedDays = inside.filter(d => d.worked).length;
  const sundayHours = inside.filter(d => weekday(d.date) === 0).reduce((s, d) => s + d.worked, 0) / 60;
  const nightHours = inside.reduce((s, d) => s + nightMinutes(d, c), 0) / 60;
  const baseHours = c.weeklyHours * 52 / 12 / (1 + paid);
  const extraHours = (low + high) / 60;
  const extraPay = (low / 60 * (1 + c.extra1 / 100) + high / 60 * (1 + c.extra2 / 100)) * (c.extraRate || c.rate);

  const basic: [string, number][] = [
    ["Base mensualisée", baseHours * c.rate],
    ["Heures complémentaires", extraPay],
    ["Pause payée", (baseHours + extraHours) * paid * c.rate],
    ["Majoration dimanche", sundayHours * c.rate * c.sunday / 100],
    ["Majoration de nuit", nightHours * c.rate * c.night / 100],
    ["Primes fixes", c.bonus]
  ];
  const seniority = basic.reduce((s, [, v]) => s + v, 0) * c.seniority / 100;
  const lines = ([...basic, ["Prime horaire", worked / 60 * c.perHour], ["Prime d'ancienneté", seniority]] as [string, number][]).filter(([, v]) => v > 0.004);
  const gross = lines.reduce((s, [, v]) => s + v, 0);
  const net = gross * (1 - c.contributions / 100) + extraPay * c.extraRelief / 100 - workedDays * c.mealShare + c.netExtra;
  return { worked, workedDays, extraHours, sundayHours, nightHours, lines, gross, net: gross ? net : 0, warnings };
}
