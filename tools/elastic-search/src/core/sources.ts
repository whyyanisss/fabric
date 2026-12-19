/**
 * Récupération des annonces, texte compris, depuis les API publiques d'employeurs (sans compte ni clé). Lecture seule :
 * rien du profil ni des notes ne part dans les requêtes.
 */

import type { Offer } from "./offers.ts";
import { skillsOf } from "./sesi.ts";

/**
 * Annuaire des employeurs scannés, par plateforme. Pour en ajouter un : son identifiant tel qu'il apparaît dans
 * l'adresse de sa page emploi (jobs.smartrecruiters.com/<id>, jobs.lever.co/<id>, jobs.ashbyhq.com/<id>, <id>.recruitee.com).
 */
export const SMARTRECRUITERS = ["Alten", "Scalian", "Assystem", "BoschGroup", "Continental", "SopraSteria1", "Inetum2",
  "SegulaTechnologies", "LACROIX1", "somfygroup", "TechnicAtome"];
export const LEVER: [id: string, name: string][] = [["alice-bob", "Alice & Bob"], ["scaleway", "Scaleway"], ["loftorbital", "Loft Orbital"]];
export const ASHBY: [id: string, name: string][] = [["ledger", "Ledger"], ["vsora", "VSORA"]];
export const RECRUITEE: [id: string, name: string][] = [["quobly", "Quobly"], ["aubay", "Aubay"]];
export const EMPLOYER_COUNT = SMARTRECRUITERS.length + LEVER.length + ASHBY.length + RECRUITEE.length;

const RELEVANT = /fpga|vhdl|verilog|asic|\bsoc\b|\brtl\b|vlsi|embarqu|embedded|firmware|microcontr|[ée]lectroni|electroni|hardware|noyau|kernel|analogi|analog\b|\brf\b|signal(?!isation)|semiconduct|silicon|\bpuce|\bchip|digital design|conception num|\bhpc\b|\bgpu/i;
/** Compétences trop générales pour retenir seules une offre : sinon tout poste d'informatique passe. */
const GENERIC = new Set(["Python", "Scripts (TCL, shell, Makefile)", "Git / CI", "Réseaux (TCP/IP, Ethernet)", "Threads / programmation concurrente"]);
/** Postes de centre de cybersécurité (« SOC »), sans rapport avec les systèmes sur puce. */
const CYBER_TITLE = /(?=.*\bsoc\b)(?=.*(cyber|csirt|analyst|security operation))/i;
const IN_FRANCE = /france|paris|grenoble|sophia|toulouse|rennes|nantes|lyon|bordeaux|marseille|massy|saclay|valbonne|biot|crolles|meylan|lannion|lille|strasbourg|montpellier/i;

export type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "’", eacute: "é", egrave: "è", agrave: "à" };

/** HTML d'annonce → texte, listes en puces. Le résultat n'est jamais réinterprété comme du HTML. */
export function htmlToText(html: string): string {
  return html
    .replace(/<li[^>]*>/gi, "\n• ").replace(/<(br|\/p|\/div|\/ul|\/ol|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}(?=• )/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

interface AshbyPosting {
  id: string; title: string; location?: string; publishedAt?: string; employmentType?: string; jobUrl?: string; descriptionPlain?: string;
}
interface RecruiteeOffer {
  id: number; title: string; city?: string; postal_code?: string; country_code?: string; careers_url?: string;
  published_at?: string; employment_type_code?: string; description?: string; requirements?: string;
}
interface SrPosting {
  id: string; name: string; releasedDate?: string; postingUrl?: string;
  company?: { name?: string };
  location?: { city?: string; postalCode?: string };
  typeOfEmployment?: { id?: string };
  jobAd?: { sections?: Record<string, { title?: string; text?: string } | undefined> };
}
interface LeverPosting {
  id: string; text: string; createdAt?: number; hostedUrl?: string; descriptionPlain?: string; additionalPlain?: string;
  lists?: { text: string; content: string }[];
  categories?: { location?: string; commitment?: string };
}

const SR_TYPE: Record<string, string> = { permanent: "Permanent", intern: "Internship", contract: "Contract", temporary: "Temporary" };

const base = (id: string): Offer =>
  ({ id, title: "", company: "", location: "", date: "", type: "", url: "", source: "", description: "", status: "a-voir", notes: "", addedAt: "", appliedOn: "" });

export function fromSmartRecruiters(p: SrPosting): Offer {
  const dept = p.location?.postalCode?.slice(0, 2);
  // La présentation de l'entreprise est écartée : elle fausse les compétences et l'expérience demandées.
  const sections = ["jobDescription", "qualifications", "additionalInformation"]
    .map(k => p.jobAd?.sections?.[k]).filter(s => s?.text).map(s => `${s!.title ?? ""}\n${htmlToText(s!.text!)}`);
  return {
    ...base(`sr-${p.id}`),
    title: p.name.trim(), company: p.company?.name ?? "",
    location: `${p.location?.city ?? ""}${dept ? ` (${dept})` : ""}`,
    date: p.releasedDate?.slice(0, 10) ?? "",
    type: SR_TYPE[p.typeOfEmployment?.id ?? ""] ?? "",
    url: p.postingUrl ?? "", source: "SmartRecruiters", description: sections.join("\n\n").trim()
  };
}

export function fromLever(p: LeverPosting, company: string): Offer {
  const lists = (p.lists ?? []).map(l => `${l.text}\n${htmlToText(l.content)}`);
  return {
    ...base(`lever-${p.id}`),
    title: p.text.trim(), company, location: p.categories?.location ?? "",
    date: p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : "",
    type: p.categories?.commitment === "CDI" ? "Permanent" : p.categories?.commitment ?? "",
    url: p.hostedUrl ?? "", source: "Lever",
    description: [p.descriptionPlain ?? "", ...lists, p.additionalPlain ?? ""].join("\n\n").trim()
  };
}

export function fromAshby(p: AshbyPosting, company: string): Offer {
  return {
    ...base(`ashby-${p.id}`),
    title: p.title.trim(), company, location: p.location ?? "", date: p.publishedAt?.slice(0, 10) ?? "",
    type: p.employmentType === "Intern" ? "Internship" : p.employmentType === "FullTime" ? "Full-time" : p.employmentType ?? "",
    url: p.jobUrl ?? "", source: "Ashby", description: (p.descriptionPlain ?? "").trim()
  };
}

export function fromRecruitee(p: RecruiteeOffer, company: string): Offer {
  const code = p.employment_type_code ?? "", dept = p.postal_code?.slice(0, 2);
  return {
    ...base(`recruitee-${p.id}`),
    title: p.title.trim(), company, location: `${p.city ?? ""}${dept ? ` (${dept})` : ""}`,
    date: p.published_at?.slice(0, 10) ?? "",
    type: /intern/.test(code) ? "Internship" : /permanent|fulltime/.test(code) ? "Permanent" : code,
    url: p.careers_url ?? "", source: "Recruitee",
    description: [p.description, p.requirements].filter(Boolean).map(h => htmlToText(h!)).join("\n\n")
  };
}

async function getJson(fetchFn: Fetch, url: string): Promise<unknown> {
  const r = await fetchFn(url);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

/**
 * Offres pertinentes pas encore connues. Un employeur injoignable est signalé dans `errors` sans arrêter les autres.
 */
export async function fetchOffers(fetchFn: Fetch, known: Set<string>, progress: (message: string) => void = () => {}): Promise<{ offers: Offer[]; errors: string[] }> {
  const offers: Offer[] = [], errors: string[] = [];
  const keep = (o: Offer) => { if (!CYBER_TITLE.test(o.title) && skillsOf(o).some(s => !GENERIC.has(s.label))) offers.push(o); };

  for (const company of SMARTRECRUITERS) {
    const api = `https://api.smartrecruiters.com/v1/companies/${company}/postings`;
    try {
      const wanted: string[] = [];
      for (let offset = 0; offset < 2000; offset += 100) {
        progress(`${company} : liste (${offset})…`);
        const page = await getJson(fetchFn, `${api}?country=fr&limit=100&offset=${offset}`) as { totalFound: number; content: SrPosting[] };
        wanted.push(...page.content.filter(p => RELEVANT.test(p.name) && !known.has(`sr-${p.id}`)).map(p => p.id));
        if (!page.content.length || offset + 100 >= page.totalFound) break;
      }
      let failed = 0;
      // Six annonces à la fois : assez rapide, sans marteler le serveur.
      for (let i = 0; i < wanted.length; i += 6) {
        progress(`${company} : annonces ${i}/${wanted.length}…`);
        await Promise.all(wanted.slice(i, i + 6).map(async id => {
          try { keep(fromSmartRecruiters(await getJson(fetchFn, `${api}/${id}`) as SrPosting)); }
          catch { failed++; }
        }));
      }
      if (failed) errors.push(`${company} : ${failed} annonce(s) illisible(s)`);
    } catch (e) { errors.push(`${company} : ${(e as Error).message}`); }
  }
  for (const [id, name] of LEVER) {
    try {
      progress(`${name}…`);
      const list = await getJson(fetchFn, `https://api.lever.co/v0/postings/${id}?mode=json`) as LeverPosting[];
      for (const p of list) if (IN_FRANCE.test(p.categories?.location ?? "") && RELEVANT.test(p.text) && !known.has(`lever-${p.id}`)) keep(fromLever(p, name));
    } catch (e) { errors.push(`${name} : ${(e as Error).message}`); }
  }
  for (const [id, name] of ASHBY) {
    try {
      progress(`${name}…`);
      const { jobs } = await getJson(fetchFn, `https://api.ashbyhq.com/posting-api/job-board/${id}`) as { jobs: AshbyPosting[] };
      for (const p of jobs) if (IN_FRANCE.test(p.location ?? "") && RELEVANT.test(p.title) && !known.has(`ashby-${p.id}`)) keep(fromAshby(p, name));
    } catch (e) { errors.push(`${name} : ${(e as Error).message}`); }
  }
  for (const [id, name] of RECRUITEE) {
    try {
      progress(`${name}…`);
      const { offers: list } = await getJson(fetchFn, `https://${id}.recruitee.com/api/offers/`) as { offers: RecruiteeOffer[] };
      for (const p of list) if (p.country_code === "FR" && RELEVANT.test(p.title) && !known.has(`recruitee-${p.id}`)) keep(fromRecruitee(p, name));
    } catch (e) { errors.push(`${name} : ${(e as Error).message}`); }
  }
  return { offers, errors };
}
