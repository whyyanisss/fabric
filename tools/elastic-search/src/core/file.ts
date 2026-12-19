/** Fichier `.jobs.json` : offres, profil SESI et recherches enregistrées. La version 1 (offres seules) s'ouvre aussi. */

import { parseOffers, type Offer } from "./offers.ts";
import { defaultProfile, type Profile } from "./sesi.ts";

export interface Search { name: string; query: string }
export interface JobFile { profile: Profile; searches: Search[]; offers: Offer[] }

const strings = (v: unknown, fallback: string[]): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : fallback);

export function parseFile(text: string): JobFile {
  const offers = parseOffers(text);
  const data = (text.trim() ? JSON.parse(text) : {}) as { profile?: Partial<Profile>; searches?: unknown };
  const d = defaultProfile(), p = data.profile ?? {};
  const searches = Array.isArray(data.searches) ? data.searches as Partial<Search>[] : [];
  return {
    offers,
    profile: { focus: p.focus === "embarque" || p.focus === "tout" ? p.focus : d.focus, ues: strings(p.ues, d.ues), skills: strings(p.skills, d.skills), regions: strings(p.regions, d.regions), contracts: strings(p.contracts, d.contracts) },
    searches: searches.filter((s): s is Search => typeof s?.name === "string" && typeof s.query === "string")
  };
}

export const writeFile = (f: JobFile): string => `${JSON.stringify({ version: 2, profile: f.profile, searches: f.searches, offers: f.offers }, null, 2)}\n`;
