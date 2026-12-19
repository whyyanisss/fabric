/** Suivi : entreprises à surveiller par profil SESI, et date de publication lisible. */

import { fold, safeUrl, type Offer } from "./offers.ts";
import type { Track } from "./sesi.ts";

/** `tracks` : lettres des profils concernés (« AS », « C »…). */
export interface Watched { name: string; url: string; tracks: string }

const w = (name: string, tracks: string, url: string): Watched => ({ name, tracks, url });

/** Liste de départ ; l'utilisateur en retire et en ajoute. */
export const DEFAULT_WATCHED: Watched[] = [
  w("Thales", "AS", "https://careers.thalesgroup.com/"),
  w("CEA", "ASC", "https://www.emploi.cea.fr/"),
  w("Safran", "S", "https://www.safran-group.com/fr/offres"),
  w("Airbus", "AS", "https://www.airbus.com/en/careers"),
  w("STMicroelectronics", "SC", "https://www.st.com/content/st_com/en/about/careers.html"),
  w("NXP", "SC", "https://nxp.wd3.myworkdayjobs.com/careers"),
  w("Infineon", "SC", "https://www.infineon.com/careers"),
  w("Renesas", "S", "https://www.renesas.com/en/about/careers"),
  w("Texas Instruments", "S", "https://careers.ti.com/"),
  w("Analog Devices", "SC", "https://analogdevices.wd1.myworkdayjobs.com/External"),
  w("Microchip", "S", "https://careers.microchip.com/"),
  w("Nvidia", "AC", "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite"),
  w("Synopsys", "C", "https://careers.synopsys.com/"),
  w("Cadence", "C", "https://cadence.wd1.myworkdayjobs.com/External_Careers"),
  w("VSORA", "AC", "https://jobs.ashbyhq.com/vsora"),
  w("Quobly", "C", "https://quobly.recruitee.com/"),
  w("Bosch", "A", "https://careers.smartrecruiters.com/BoschGroup"),
  w("Continental", "A", "https://careers.smartrecruiters.com/Continental"),
  w("Scaleway", "A", "https://jobs.lever.co/scaleway"),
  w("LIP6", "ASC", "https://largo.lip6.fr/offres-demploi/")
];

/** Liste lue du fichier ; absente (ancien fichier) : celle de départ. */
export function parseWatched(v: unknown): Watched[] {
  if (!Array.isArray(v)) return DEFAULT_WATCHED.map(x => ({ ...x }));
  return (v as Partial<Watched>[]).filter(x => typeof x?.name === "string" && x.name.trim())
    .map(x => ({ name: x.name!.trim(), url: safeUrl(String(x.url ?? "")), tracks: String(x.tracks ?? "").replace(/[^ASC]/g, "") || "ASC" }));
}

export const watchedFor = (list: Watched[], track: Track | ""): Watched[] => list.filter(x => !track || x.tracks.includes(track));

/** Offres de la liste publiées par cette entreprise (nom entier, sans accents ni casse). */
export function offersOf(company: string, offers: Offer[]): Offer[] {
  const name = fold(company).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^a-z0-9])${name}($|[^a-z0-9])`);
  return offers.filter(o => re.test(fold(o.company)));
}

/** « aujourd'hui », « il y a 3 j », puis « 12 nov. » ; vide si la source ne donne pas de date. */
export function published(date: string, today: string): string {
  const then = Date.parse(date), days = Math.round((Date.parse(today) - then) / 86_400_000);
  if (Number.isNaN(days)) return "";
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return "hier";
  if (days < 30) return `il y a ${days} j`;
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }), timeZone: "UTC" }).format(then);
}
