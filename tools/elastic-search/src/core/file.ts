/** Fichier `.jobs.json` : offres, profil SESI et recherches enregistrées. La version 1 (offres seules) s'ouvre aussi. */

import { parseOffers, type Offer } from "./offers.ts";
import { defaultProfile, type Profile } from "./sesi.ts";
import { parseWatched, type Watched } from "./tracking.ts";

export interface Search { name: string; query: string }
export interface JobFile {
  profile: Profile; searches: Search[]; offers: Offer[]; watched: Watched[];
  /** Entreprises écartées : leurs nouvelles offres arrivent masquées. */
  blocked: string[];
  /** Étiquettes des CV (« CV FPGA FR »), par chemin de fichier. */
  cvLabels: Record<string, string>;
  /**
   * Annonces lues par « Actualiser » puis écartées, avec la version des règles de tri qui les a écartées : elles ne
   * sont pas relues tant que ces règles ne changent pas.
   */
  checked: { filter: number; ids: string[] };
}

const strings = (v: unknown, fallback: string[]): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : fallback);

export function parseFile(text: string): JobFile {
  const offers = parseOffers(text);
  const data = (text.trim() ? JSON.parse(text) : {}) as { profile?: Partial<Profile>; searches?: unknown; watched?: unknown; blocked?: unknown; cvLabels?: unknown; checked?: { filter?: unknown; ids?: unknown } };
  const d = defaultProfile(), p = data.profile ?? {};
  const searches = Array.isArray(data.searches) ? data.searches as Partial<Search>[] : [];
  return {
    offers,
    watched: parseWatched(data.watched),
    profile: { focus: p.focus === "embarque" || p.focus === "tout" ? p.focus : d.focus, ues: strings(p.ues, d.ues), skills: strings(p.skills, d.skills), regions: strings(p.regions, d.regions), contracts: strings(p.contracts, d.contracts),
      name: typeof p.name === "string" ? p.name : "", available: typeof p.available === "string" ? p.available : "",
      links: typeof p.links === "string" ? p.links : "",
      projects: { circuits: typeof p.projects?.circuits === "string" ? p.projects.circuits : "", embarque: typeof p.projects?.embarque === "string" ? p.projects.embarque : "" } },
    blocked: strings(data.blocked, []),
    cvLabels: Object.fromEntries(Object.entries(data.cvLabels && typeof data.cvLabels === "object" ? data.cvLabels : {}).filter((e): e is [string, string] => typeof e[1] === "string")),
    searches: searches.filter((s): s is Search => typeof s?.name === "string" && typeof s.query === "string"),
    checked: { filter: typeof data.checked?.filter === "number" ? data.checked.filter : 0, ids: typeof data.checked?.ids === "string" ? data.checked.ids.split(" ").filter(Boolean) : [] }
  };
}

/** Les identifiants écartés tiennent sur une ligne : ils sont des milliers, et sans intérêt à lire. */
export const writeFile = (f: JobFile): string => `${JSON.stringify({ version: 2, profile: f.profile, searches: f.searches, watched: f.watched, blocked: f.blocked, cvLabels: f.cvLabels,
  checked: { filter: f.checked.filter, ids: f.checked.ids.join(" ") }, offers: f.offers }, null, 2)}\n`;
