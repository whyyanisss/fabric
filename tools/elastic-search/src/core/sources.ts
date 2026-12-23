/**
 * Récupération des annonces, texte compris, depuis les API publiques d'employeurs (sans compte ni clé). Lecture seule :
 * rien du profil ni des notes ne part dans les requêtes.
 */

import { today, type Offer } from "./offers.ts";
import { skillsOf } from "./sesi.ts";

/**
 * Annuaire des employeurs scannés, par plateforme. Pour en ajouter un sans toucher au code : l'onglet « Entreprises »,
 * avec l'adresse de sa page emploi (voir `platformOf`).
 */
export interface Directory {
  /** Identifiant tel qu'il apparaît dans jobs.smartrecruiters.com/<id>. */
  smartrecruiters: string[];
  lever: [id: string, name: string][];
  ashby: [id: string, name: string][];
  recruitee: [id: string, name: string][];
  /** <id>.teamtailor.com, lu par son flux RSS public. */
  teamtailor: [id: string, name: string][];
  /** boards.greenhouse.io/<id>. */
  greenhouse: [id: string, name: string][];
  /** Sites carrières Phenom (POST <hôte>/widgets). */
  phenom: [host: string, name: string][];
  /** Oracle Recruiting (hcmRestApi) : hôte, numéro de site, nom. */
  oracle: [host: string, site: string, name: string][];
  /** Workday (<hôte>/<site>, ex. ag.wd3.myworkdayjobs.com/Airbus) : hôte, locataire, site, nom. */
  workday: [host: string, tenant: string, site: string, name: string][];
  /** Eightfold (<hôte>/careers) : hôte, domaine de l'employeur chez Eightfold, nom. */
  eightfold: [host: string, domain: string, name: string][];
  /** Talentsoft, lu par ses pages publiques de liste d'offres : hôte, nom. */
  talentsoft: [host: string, name: string][];
}

export const DIRECTORY: Directory = {
  smartrecruiters: ["Alten", "Scalian", "Assystem", "BoschGroup", "Continental", "SopraSteria1", "Inetum2", "SegulaTechnologies", "LACROIX1", "somfygroup",
    "TechnicAtome", "Talan"],
  lever: [["alice-bob", "Alice & Bob"], ["scaleway", "Scaleway"], ["loftorbital", "Loft Orbital"]],
  ashby: [["ledger", "Ledger"], ["vsora", "VSORA"]],
  recruitee: [["quobly", "Quobly"], ["aubay", "Aubay"], ["verticalcompute", "Vertical Compute"]],
  teamtailor: [["prophesee", "Prophesee"], ["dolphindesign", "Dolphin Design"], ["pasqal", "Pasqal"], ["ateme", "Ateme"], ["sipearl", "SiPearl"],
    ["exotrail", "Exotrail"], ["iqm", "IQM"], ["hyprspace-1708613410", "HyPrSpace"]],
  greenhouse: [],
  phenom: [["careers.thalesgroup.com", "Thales"], ["careers.rtx.com", "RTX (Collins Aerospace)"]],
  oracle: [["edbz.fa.us2.oraclecloud.com", "CX", "Texas Instruments"]],
  workday: [["ag.wd3.myworkdayjobs.com", "ag", "Airbus", "Airbus"], ["nxp.myworkdayjobs.com", "nxp", "careers", "NXP"],
    ["analogdevices.wd1.myworkdayjobs.com", "analogdevices", "External", "Analog Devices"]],
  eightfold: [["stmicroelectronics.eightfold.ai", "stmicroelectronics.com", "STMicroelectronics"], ["jobs.infineon.com", "infineon.com", "Infineon"],
    ["careers.qualcomm.com", "qualcomm.com", "Qualcomm"]],
  talentsoft: [["www.emploi.cea.fr", "CEA"]]
};

export const employerCount = (d: Directory): number => Object.values(d).reduce((n: number, list: unknown[]) => n + list.length, 0);
export const EMPLOYER_COUNT = employerCount(DIRECTORY);

export type Platform = "SmartRecruiters" | "Lever" | "Ashby" | "Recruitee" | "Teamtailor" | "Greenhouse" | "Workday";

/** Plateforme et identifiant d'après l'adresse d'une page emploi, ou null si l'outil ne sait pas la lire. */
export function platformOf(url: string): { platform: Platform; id: string; host?: string; site?: string } | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase(), first = u.pathname.split("/").filter(Boolean)[0] ?? "";
  if (/^(careers|jobs)\.smartrecruiters\.com$/.test(host) && first) return { platform: "SmartRecruiters", id: first };
  if (host === "jobs.lever.co" && first) return { platform: "Lever", id: first };
  if (host === "jobs.ashbyhq.com" && first) return { platform: "Ashby", id: first };
  if (/^(job-)?boards(\.eu)?\.greenhouse\.io$/.test(host) && first) return { platform: "Greenhouse", id: first };
  const sub = /^([a-z0-9-]+)\.(recruitee|teamtailor)\.com$/.exec(host);
  if (sub) return { platform: sub[2] === "recruitee" ? "Recruitee" : "Teamtailor", id: sub[1]! };
  const wd = /^([a-z0-9-]+)\.(?:wd\d+\.)?myworkdayjobs\.com$/.exec(host);
  if (wd) {
    // « /en-US/External » ou « /External » : le site est le premier segment qui n'est pas une langue.
    const site = u.pathname.split("/").filter(Boolean).find(s => !/^[a-z]{2}-[A-Z]{2}$/.test(s));
    if (site) return { platform: "Workday", id: wd[1]!, host, site };
  }
  return null;
}

/**
 * Annuaire augmenté des entreprises suivies dont la page emploi est sur une plateforme lisible. Un employeur déjà
 * présent (même identifiant) n'est pas ajouté deux fois.
 */
export function withWatched(base: Directory, watched: { name: string; url: string }[]): Directory {
  const d: Directory = structuredClone(base);
  const has = (list: string[], id: string) => list.some(x => x.toLowerCase() === id.toLowerCase());
  for (const w of watched) {
    const p = platformOf(w.url);
    if (!p) continue;
    if (p.platform === "SmartRecruiters" && !has(d.smartrecruiters, p.id)) d.smartrecruiters.push(p.id);
    const pairs: Partial<Record<Platform, [string, string][]>> = { Lever: d.lever, Ashby: d.ashby, Recruitee: d.recruitee, Teamtailor: d.teamtailor, Greenhouse: d.greenhouse };
    const list = pairs[p.platform];
    if (list && !has(list.map(([id]) => id), p.id)) list.push([p.id, w.name]);
    if (p.platform === "Workday" && !has(d.workday.map(([, tenant]) => tenant), p.id)) d.workday.push([p.host!, p.id, p.site!, w.name]);
  }
  return d;
}

/** Identifiant Workday du pays « France », le même chez tous les employeurs. */
const WORKDAY_FRANCE = "54c5b6971ffb4bf0b116fe7651ec789a";

/** Intitulés qui disent le métier : l'annonce est lue, et gardée si son texte cite une compétence SESI. */
const RELEVANT = /fpga|vhdl|verilog|systemverilog|\buvm\b|asic|\bsoc\b|\brtl\b|vlsi|\bdft\b|physical design|layout|\bic design|mixed.signal|embarqu|embedded|firmware|microcontr|stm32|yocto|[ée]lectroni|electroni|hardware|mat[ée]riel|noyau|kernel|analogi|analog\b|\brf\b|signal(?!isation)|semiconduct|silicon|\bpuce|\bchip|digital design|design digital|digital (front|back).?end|conception num|\bhpc\b|\bgpu|temps r[ée]el|real.time|\bdsp\b|\bsdr\b|radar|satellit|spatial|photoniq|quantique|quantum|capteur|sensor|robotiq|automatique|\bcuda\b|\bnpu\b|\brisc|\bsystem.?on.?chip|test (de )?(circuit|puce)|v[ée]rification|validation|\bpfe\b|hyperfr[ée]quen|micro.?ondes|mmwave|serdes|\bpll\b|\bpmic\b|power management|caract[ée]risation|characteri[sz]ation|bring.?up|post.?silicon|[ée]mulation|prototypage|prototyping|systemc|\bhls\b|vivado|xilinx|zynq|\bpcb\b|\brtos\b|autosar|\bbsp\b|bootloader|linux|drivers?\b|ivvq|optroni|avioni|m[ée]catroni|contr[ôo]le.commande|informatique industrielle|lidar|computer vision|vision (embarqu|par ordinateur|industrielle)|pr[ée]distorsion|pistage|traitement d.images?|image processing|calculateur|\bcpu\b|processeur|processor|\bc\+\+|langage c\b|interconnex|ing[ée]nieur cad\b|\bcad engineer|product engineer|design engineer|\bate\b|carte [àa] puce|smart card|secure element|\bddr\d?\b|pcie|\biot\b|objets? connect|guerre [ée]lectronique/i;
/**
 * Intitulés trop généraux pour dire le métier (« Ingénieur R&D », « Stage - Détection et pistage ») : l'annonce est lue
 * aussi, mais gardée seulement si son texte cite une compétence propre au parcours.
 */
const BROAD = /ing[ée]nieu|engineer|stage|stagiaire|intern\b|internship|alternan|apprenti|\bvie\b|r&d|recherche|research|th[èe]se|\bphd\b|doctora|post.?doc|architect|concepteur|conception|design|d[ée]velopp|developer|logiciel|software|syst[èe]me|system|\btest|int[ée]grat|scientifi/i;
/** Parmi ces intitulés généraux, les métiers sans rapport : rien à lire. */
const OFF_TOPIC = /m[ée]cani|g[ée]nie civil|civil engineer|b[âa]timent|\bbtp\b|data (engineer|scien|analy)|big data|\bcloud\b|devops|full.?stack|front.?end|back.?end|\bweb\b|\bjava\b|\.net\b|\bphp\b|\bsap\b|salesforce|\berp\b|\bcrm\b|marketing|commercial|business|\bsales\b|vente|achat|acheteu|buyer|procurement|financ|comptab|contr[ôo]le de gestion|\brh\b|ressources humaines|recrut|juridique|\blegal\b|charg[ée]\(?e?\)? de communication|communication (interne|externe|digitale|institutionnelle|corporate|groupe)|qualit[ée]|\bhse\b|logisti|supply|maintenance|m[ée]thodes|\bprocess\b|proc[ée]d[ée]s?\b|chimi|chemist|g[ée]nie [ée]lectrique|[ée]lectrotech|\bcvc\b|thermique|fluide|a[ée]rodynami|consultant|chef de projet|project manager|\bpmo\b|product owner|scrum|cybers[ée]curit[ée]|pentest|helpdesk|nucl[ée]aire|documentaire|formation|formateur|graphis|juriste/i;
/** Compétences trop générales pour retenir seules une offre : sinon tout poste d'informatique passe. */
const GENERIC = new Set(["Python", "Scripts (TCL, shell, Makefile)", "Git / CI", "Réseaux (TCP/IP, Ethernet)", "Threads / programmation concurrente"]);
/** Une annonce à l'intitulé général doit citer plus que le C : un développeur C++ d'applications n'est pas la cible. */
const BROAD_WEAK = new Set([...GENERIC, "C / C++"]);

/** 1 : intitulé du métier ; 2 : intitulé général, à confirmer par le texte ; 0 : sans rapport. */
export type Tier = 0 | 1 | 2;
export const tierOf = (title: string): Tier => RELEVANT.test(title) ? 1 : BROAD.test(title) && !OFF_TOPIC.test(title) ? 2 : 0;

/**
 * Version des règles de tri ci-dessus. Les annonces lues puis écartées sont retenues pour ne pas les relire à chaque
 * actualisation ; quand les règles changent, la liste repart de zéro et tout est relu une fois.
 */
export const FILTER_VERSION = 2;
/** Postes de centre de cybersécurité (« SOC »), sans rapport avec les systèmes sur puce. */
const CYBER_TITLE = /(?=.*\bsoc\b)(?=.*(cyber|csirt|analyst|security operation))/i;
const IN_FRANCE = /france|paris|grenoble|sophia|toulouse|rennes|nantes|lyon|bordeaux|marseille|massy|saclay|valbonne|biot|crolles|meylan|lannion|lille|strasbourg|montpellier|palaiseau|gif.sur.yvette|bruy[eè]res|cannes|aix.en|toulon|clermont|dijon|besan[cç]on|nancy|metz|angers|brest|vannes|tours|orl[eé]ans|le haillan|m[eé]rignac|[ée]lancourt|issy|nanterre|boulogne|courbevoie|v[eé]lizy|guyancourt|rousset|gardanne|villeneuve.loubet|gennevilliers|bagneux|ch[aâ]tillon|meudon|blagnac|colomiers|cergy|[ée]vry|caen|limours|cholet|rueil|mougins|antibes/i;

export type Fetch = (url: string, init?: { method: "POST"; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text?: () => Promise<string> }>;

/** Jour local `AAAA-MM-JJ` d'un instant (horodatage en millisecondes ou date lisible). */
const dayOf = (when: number | string): string => {
  const t = typeof when === "number" ? when : Date.parse(when);
  return Number.isNaN(t) ? "" : today(new Date(t));
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "’", eacute: "é", egrave: "è", agrave: "à" };

/** HTML d'annonce → texte, listes en puces. Le résultat n'est jamais réinterprété comme du HTML. */
export function htmlToText(html: string): string {
  return html.normalize("NFC").replace(/\r/g, "")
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
    date: p.createdAt ? dayOf(p.createdAt) : "",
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

interface TeamtailorItem { title: string; link: string; guid: string; date: string; description: string; city: string; country: string }

const tag = (xml: string, name: string): string => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml)?.[1] ?? "";
  return m.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1").trim();
};

/** Flux RSS Teamtailor → annonces. Le texte est du HTML échappé : il passe par htmlToText, jamais réinjecté tel quel. */
export function parseTeamtailor(xml: string): TeamtailorItem[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => ({
    title: htmlToText(tag(it!, "title")), link: tag(it!, "link"), guid: tag(it!, "guid"),
    date: dayOf(tag(it!, "pubDate")),
    description: htmlToText(htmlToText(tag(it!, "description"))), city: htmlToText(tag(it!, "tt:city")), country: htmlToText(tag(it!, "tt:country"))
  }));
}

export function fromTeamtailor(p: TeamtailorItem, company: string): Offer {
  return {
    ...base(`tt-${p.guid}`),
    title: p.title, company, location: p.city, date: p.date, type: "", url: p.link, source: "Teamtailor", description: p.description
  };
}

interface GreenhouseJob { id: number; title: string; location?: { name?: string }; absolute_url?: string; first_published?: string; updated_at?: string; content?: string }

export function fromGreenhouse(p: GreenhouseJob, company: string): Offer {
  return {
    ...base(`gh-${p.id}`),
    title: p.title.trim(), company, location: (p.location?.name ?? "").replace(/,?\s*France$/i, ""), date: dayOf(p.first_published ?? p.updated_at ?? ""),
    type: /\b(stage|intern|internship)\b/i.test(p.title) ? "Internship" : "", url: p.absolute_url ?? "", source: "Greenhouse",
    // Le contenu est du HTML échappé (« &lt;p&gt; ») : deux passes, et jamais réinjecté tel quel.
    description: htmlToText(htmlToText(p.content ?? ""))
  };
}

interface PhenomJob {
  jobId: string; title: string; applyUrl?: string; postedDate?: string; type?: string; descriptionTeaser?: string; description?: string;
  city?: string; state?: string; country?: string; cityStateCountry?: string; location?: string;
}
interface OracleReq {
  Id: string; Title: string; PostedDate?: string; PrimaryLocation?: string; PrimaryLocationCountry?: string; ContractType?: string;
  WorkerType?: string; StudyLevel?: string; ShortDescriptionStr?: string; ExternalResponsibilitiesStr?: string; ExternalQualificationsStr?: string;
}

export function fromPhenom(p: PhenomJob, company: string, host: string): Offer {
  const dept = /\b(\d{2})\d{3}\b/.exec(p.location ?? "")?.[1];
  return {
    ...base(`phenom-${host}-${p.jobId}`),
    title: p.title.trim(), company, location: `${p.city ?? ""}${dept ? ` (${dept})` : ""}`,
    date: p.postedDate?.slice(0, 10) ?? "", type: /intern|stage|apprenti|alternan/i.test(p.title) ? "Internship" : /full/i.test(p.type ?? "") ? "Permanent" : "",
    url: (p.applyUrl ?? "").replace(/\/apply$/, ""), source: "Phenom",
    // Le texte contient la présentation du groupe : le HTML est réduit en texte, comme pour les autres sources.
    description: htmlToText(p.description ?? p.descriptionTeaser ?? "")
  };
}

export function fromOracle(p: OracleReq, company: string, host: string, site: string): Offer {
  const where = (p.PrimaryLocation ?? "").split(",")[0]!.trim();
  return {
    ...base(`oracle-${host}-${p.Id}`),
    title: p.Title.trim(), company, location: where, date: p.PostedDate?.slice(0, 10) ?? "",
    type: /intern|co-?op|student/i.test(`${p.Title} ${p.WorkerType ?? ""}`) ? "Internship" : /regular|permanent/i.test(p.WorkerType ?? "") ? "Permanent" : "",
    url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${p.Id}`, source: "Oracle",
    description: [p.ShortDescriptionStr, p.ExternalResponsibilitiesStr, p.ExternalQualificationsStr].filter(Boolean).map(h => htmlToText(h!)).join("\n\n")
  };
}

interface WorkdayInfo { title: string; jobDescription?: string; location?: string; startDate?: string; timeType?: string; externalUrl?: string; jobReqId?: string }
interface EightfoldPosition { id: number; name: string; locations?: string[]; postedTs?: number; positionUrl?: string; jobDescription?: string }
export interface TalentsoftCard { path: string; title: string; ref: string; contract: string; dept: string; city: string }

const titleCase = (s: string): string => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep, c) => sep + c.toUpperCase());

export function fromWorkday(p: WorkdayInfo, path: string, company: string, host: string, tenant: string): Offer {
  return {
    ...base(`wd-${tenant}-${path.split("_").at(-1)}`),
    title: p.title.trim(), company, location: (p.location ?? "").replace(/\s*Area$/, ""), date: p.startDate?.slice(0, 10) ?? "",
    type: /\b(stage|intern|internship|stagiaire)\b/i.test(p.title) ? "Internship" : /full/i.test(p.timeType ?? "") ? "Full-time" : p.timeType ?? "",
    url: p.externalUrl ?? `https://${host}${path}`, source: "Workday", description: htmlToText(p.jobDescription ?? "")
  };
}

export function fromEightfold(p: EightfoldPosition, company: string, host: string): Offer {
  const where = (p.locations ?? []).find(l => /france/i.test(l)) ?? p.locations?.[0] ?? "";
  return {
    ...base(`ef-${host}-${p.id}`),
    title: p.name.trim(), company, location: where.replace(/,?\s*France$/i, "").trim(),
    date: p.postedTs ? dayOf(p.postedTs * 1000) : "",
    type: /\b(stage|intern|internship)\b/i.test(p.name) ? "Internship" : /\bcdi\b/i.test(p.name) ? "Permanent" : "",
    url: `https://${host}${p.positionUrl ?? `/careers/job/${p.id}`}`, source: "Eightfold", description: htmlToText(p.jobDescription ?? "")
  };
}

/** Cartes d'offre d'une page de liste Talentsoft. */
export function parseTalentsoftList(html: string): TalentsoftCard[] {
  return html.split(/<div class="ts-offer-card Layer"/).slice(1).map(card => {
    const link = /<a\s+class="ts-offer-card__title-link[^"]*"\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(card);
    const items = [...card.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(m => htmlToText(m[1]!));
    const dept = items.map(i => /\((\d{2}|2A|2B)\)\s*$/.exec(i)?.[1]).find(Boolean) ?? "";
    return {
      path: link?.[1] ?? "", title: htmlToText(link?.[2] ?? ""), ref: (items.find(i => /^R[ée]f/i.test(i)) ?? "").replace(/^R[ée]f\.?\s*:\s*/i, ""),
      contract: items[1] ?? "", dept, city: items.at(-1) && !/\(\d/.test(items.at(-1)!) ? items.at(-1)! : ""
    };
  }).filter(c => c.path && c.title);
}

/** Texte d'une page d'offre Talentsoft, sans la présentation de l'organisme. */
export function talentsoftText(html: string): string {
  const start = html.indexOf('id="contenu-ficheoffre"');
  if (start < 0) return "";
  const end = html.indexOf("ts-offer-page__cta is-bottom", start);
  const body = html.slice(html.indexOf(">", start) + 1, end > 0 ? end : undefined)
    .replace(/<div[^>]*divEntityDesc[\s\S]*?<\/div>/, "").replace(/<div[^>]*divLogo[\s\S]*?<\/div>/, "");
  return htmlToText(body.replace(/<\/h\d>/g, "\n")).replace(/^Informations générales\n?/, "").trim();
}

export function fromTalentsoft(c: TalentsoftCard, description: string, company: string, host: string): Offer {
  return {
    ...base(`ts-${host}-${c.ref || c.path}`),
    title: c.title, company, location: `${titleCase(c.city)}${c.dept ? ` (${c.dept})` : ""}`, date: "",
    type: /stage/i.test(c.contract) ? "Internship" : /\bcdi\b/i.test(c.contract) ? "Permanent" : c.contract,
    url: `https://${host}${c.path}`, source: "Talentsoft", description
  };
}

/** Attente, écourtée par une annulation. */
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>(done => {
  if (signal?.aborted) return done();
  const t = setTimeout(done, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); done(); }, { once: true });
});
/** Signal d'annulation de la fonction de requête d'un scan : les pauses entre deux essais s'arrêtent avec lui. */
const signals = new WeakMap<Fetch, AbortSignal>();

/**
 * Un refus passager arrive en cours de scan : nouvelles tentatives, de plus en plus espacées. Une limitation de débit
 * (429, fréquente chez Workday) est respectée : le serveur a jusqu'à une minute et demie avant le dernier essai ; une
 * panne (5xx), deux essais de plus.
 */
const WAIT_429 = [3000, 10000, 30000, 60000], WAIT_5XX = [1500, 6000];
async function request(fetchFn: Fetch, url: string, init?: Parameters<Fetch>[1]): ReturnType<Fetch> {
  const signal = signals.get(fetchFn);
  let r = await fetchFn(url, init);
  for (let i = 0; !r.ok && !signal?.aborted; i++) {
    const wait = r.status === 429 ? WAIT_429[i] : r.status >= 500 ? WAIT_5XX[i] : undefined;
    if (wait === undefined) break;
    await pause(wait, signal);
    r = await fetchFn(url, init);
  }
  return r;
}

/** Erreur lisible : un 429 dit que le site limite le débit, pas qu'il est en panne. */
const reason = (e: unknown): string => {
  const m = (e as Error).message;
  return m === "429" ? "le site limite le nombre de requêtes (429), à réessayer plus tard" : m;
};

async function getText(fetchFn: Fetch, url: string): Promise<string> {
  const r = await request(fetchFn, url);
  if (!r.ok || !r.text) throw new Error(`${r.status}`);
  return r.text();
}

async function getJson(fetchFn: Fetch, url: string, init?: Parameters<Fetch>[1]): Promise<unknown> {
  const r = await request(fetchFn, url, init);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

export interface Scan {
  /** Offres pertinentes pas encore connues. */
  offers: Offer[];
  /** Un employeur injoignable, sans arrêter les autres. */
  errors: string[];
  /** Identifiants de toutes les annonces listées, pertinentes ou non : une offre connue absente a sans doute expiré. */
  seen: Set<string>;
  /** Préfixes d'identifiant des sources listées en entier, sans erreur (voir `markGone`). */
  complete: string[];
  /** Annonces lues puis écartées : à ne pas relire (voir `ScanOptions.skip`). */
  rejected: string[];
  /** Par employeur : annonces listées et offres gardées, pour voir d'où vient le volume et repérer une source muette. */
  report: { name: string; listed: number; kept: number }[];
}

export interface ScanOptions {
  progress?: (message: string) => void;
  /** Annulation : le scan s'arrête à la requête suivante et rend ce qu'il a déjà trouvé. */
  signal?: AbortSignal;
  /** Annuaire ; par défaut DIRECTORY. */
  directory?: Directory;
  /** Annonces déjà lues et écartées par les mêmes règles (`FILTER_VERSION`) : elles ne sont pas relues. */
  skip?: Set<string>;
}

/** Workday limite vite le débit : au plus ce nombre d'annonces à l'intitulé général lues par employeur et par scan. */
const WORKDAY_BROAD_MAX = 60;

/**
 * Scan de l'annuaire. Les plateformes sont lues en parallèle (serveurs différents), chaque plateforme une requête à
 * la fois ou presque (six annonces à la fois ; Workday, qui limite vite le débit, une toutes les secondes et demie).
 * Les intitulés du métier sont lus d'abord, les intitulés généraux ensuite.
 */
export async function fetchOffers(fetchFn: Fetch, known: Set<string>, progress: (message: string) => void = () => {}, options: ScanOptions = {}): Promise<Scan> {
  const say = options.progress ?? progress, signal = options.signal, dir = options.directory ?? DIRECTORY, skip = options.skip ?? new Set<string>();
  const offers: Offer[] = [], errors: string[] = [], seen = new Set<string>(), complete: string[] = [], rejected: string[] = [];
  /** Bilan d'un employeur, rempli pendant son scan. */
  type Line = Scan["report"][number];
  const report: Line[] = [];
  const line = (name: string): Line => { const l = { name, listed: 0, kept: 0 }; report.push(l); return l; };
  /** Déjà dans la liste, ou déjà lue et écartée : rien à demander. */
  const done = (id: string) => known.has(id) || skip.has(id);
  /** Gardée si le texte cite une compétence propre ; un intitulé général demande plus que le C. */
  const keep = (o: Offer, tier: Tier, l: Line): boolean => {
    const ok = tier > 0 && !CYBER_TITLE.test(o.title) && skillsOf(o).some(s => !(tier === 2 ? BROAD_WEAK : GENERIC).has(s.label));
    if (ok) { offers.push(o); l.kept++; }
    return ok;
  };
  /** Intitulés du métier d'abord, puis les généraux (lus si le scan n'est pas arrêté avant) ; les autres, jamais. */
  const byTier = <T>(items: [T, Tier][]): [T, Tier][] => items.filter(([, t]) => t > 0).sort((a, b) => a[1] - b[1]);
  const cancelled = () => signal?.aborted === true;
  const aborted = () => Object.assign(new Error("annulé"), { name: "AbortError" });
  // Une requête en cours n'est pas attendue après l'annulation : le scan rend la main tout de suite.
  const stopped = new Promise<never>((_, fail) => signal?.addEventListener("abort", () => fail(aborted()), { once: true }));
  stopped.catch(() => {});
  const f: Fetch = (url, init) => cancelled() ? Promise.reject(aborted()) : Promise.race([fetchFn(url, init), stopped]);
  if (signal) signals.set(f, signal);
  const fail = (name: string, e: unknown) => { if (!cancelled()) errors.push(`${name} : ${reason(e)}`); };
  const post = (body: unknown) => ({ method: "POST" as const, headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
  /**
   * Annonces lues six à la fois ; une annonce illisible est comptée, pas bloquante ; une annonce écartée est retenue
   * (`rejected`). Workday limite vite le débit : `one` les lit une par une, espacées, et s'arrête au premier refus pour
   * débit ; les suivantes attendent le prochain scan.
   */
  const details = async <T>(l: Line, list: [T, Tier][], read: (item: T) => Promise<Offer>, one = false) => {
    let failed = 0, throttled = false;
    const step = one ? 1 : 6;
    for (let i = 0; i < list.length && !cancelled() && !throttled; i += step) {
      say(`${l.name} : annonces ${i}/${list.length}…`);
      await Promise.all(list.slice(i, i + step).map(async ([item, tier]) => {
        try {
          const o = await read(item);
          if (!keep(o, tier, l)) rejected.push(o.id);
        } catch (e) {
          if (cancelled()) return;
          if (one && (e as Error).message === "429") throttled = true; else failed++;
        }
      }));
      if (one) await pause(1500, signal);
    }
    if (failed) errors.push(`${l.name} : ${failed} annonce(s) illisible(s)`);
    if (throttled) errors.push(`${l.name} : le site limite le nombre de requêtes (429) ; la suite sera lue à la prochaine actualisation`);
  };
  /** Une source par employeur : listée sans erreur, son préfixe va dans `complete`. */
  const employer = async (prefix: string, name: string, run: () => Promise<boolean | void>) => {
    try { if ((await run()) !== false) complete.push(prefix); }
    catch (e) { fail(name, e); }
  };
  /** Plateforme dont les identifiants ne disent pas l'employeur : complète seulement si tous ses employeurs le sont. */
  const platform = async (prefix: string, runs: [name: string, run: () => Promise<void>][]) => {
    let ok = true;
    for (const [name, run] of runs) {
      if (cancelled()) return;
      try { await run(); } catch (e) { ok = false; fail(name, e); }
    }
    if (ok && runs.length) complete.push(prefix);
  };

  const smartRecruiters = () => platform("sr-", dir.smartrecruiters.map(company => [company, async () => {
    const l = line(company), api = `https://api.smartrecruiters.com/v1/companies/${company}/postings`, wanted: [string, Tier][] = [];
    for (let offset = 0; offset < 2000; offset += 100) {
      say(`${l.name} : liste (${offset})…`);
      const page = await getJson(f, `${api}?country=fr&limit=100&offset=${offset}`) as { totalFound: number; content: (SrPosting & { company?: { name?: string } })[] };
      l.name = page.content[0]?.company?.name || l.name;
      l.listed += page.content.length;
      for (const p of page.content) seen.add(`sr-${p.id}`);
      wanted.push(...page.content.filter(p => !done(`sr-${p.id}`)).map(p => [p.id, tierOf(p.name)] as [string, Tier]));
      if (!page.content.length || offset + 100 >= page.totalFound) break;
    }
    await details(l, byTier(wanted), async id => fromSmartRecruiters(await getJson(f, `${api}/${id}`) as SrPosting));
  }]));
  // Plateformes dont la liste donne déjà le texte : chaque annonce est jugée sans requête de plus.
  const lever = () => platform("lever-", dir.lever.map(([id, name]) => [name, async () => {
    const l = line(name);
    say(`${name}…`);
    const list = await getJson(f, `https://api.lever.co/v0/postings/${id}?mode=json`) as LeverPosting[];
    l.listed = list.length;
    for (const p of list) {
      seen.add(`lever-${p.id}`);
      if (IN_FRANCE.test(p.categories?.location ?? "") && !done(`lever-${p.id}`)) keep(fromLever(p, name), tierOf(p.text), l);
    }
  }]));
  const ashby = () => platform("ashby-", dir.ashby.map(([id, name]) => [name, async () => {
    const l = line(name);
    say(`${name}…`);
    const { jobs } = await getJson(f, `https://api.ashbyhq.com/posting-api/job-board/${id}`) as { jobs: AshbyPosting[] };
    l.listed = jobs.length;
    for (const p of jobs) {
      seen.add(`ashby-${p.id}`);
      if (IN_FRANCE.test(p.location ?? "") && !done(`ashby-${p.id}`)) keep(fromAshby(p, name), tierOf(p.title), l);
    }
  }]));
  const recruitee = () => platform("recruitee-", dir.recruitee.map(([id, name]) => [name, async () => {
    const l = line(name);
    say(`${name}…`);
    const { offers: list } = await getJson(f, `https://${id}.recruitee.com/api/offers/`) as { offers: RecruiteeOffer[] };
    l.listed = list.length;
    for (const p of list) {
      seen.add(`recruitee-${p.id}`);
      if (p.country_code === "FR" && !done(`recruitee-${p.id}`)) keep(fromRecruitee(p, name), tierOf(p.title), l);
    }
  }]));
  const teamtailor = () => platform("tt-", dir.teamtailor.map(([id, name]) => [name, async () => {
    const l = line(name);
    say(`${name}…`);
    const list = parseTeamtailor(await getText(f, `https://${id}.teamtailor.com/jobs.rss`));
    l.listed = list.length;
    for (const p of list) {
      seen.add(`tt-${p.guid}`);
      if (/^(france)?$/i.test(p.country) && !done(`tt-${p.guid}`)) keep(fromTeamtailor(p, name), tierOf(p.title), l);
    }
  }]));
  const greenhouse = () => platform("gh-", dir.greenhouse.map(([id, name]) => [name, async () => {
    const l = line(name);
    say(`${name}…`);
    const { jobs } = await getJson(f, `https://boards-api.greenhouse.io/v1/boards/${id}/jobs?content=true`) as { jobs: GreenhouseJob[] };
    l.listed = jobs.length;
    for (const p of jobs) {
      seen.add(`gh-${p.id}`);
      if (IN_FRANCE.test(p.location?.name ?? "") && !done(`gh-${p.id}`)) keep(fromGreenhouse(p, name), tierOf(p.title), l);
    }
  }]));
  const phenom = async () => {
    for (const [host, name] of dir.phenom) await employer(`phenom-${host}-`, name, async () => {
      const l = line(name), url = `https://${host}/widgets`, wanted: [PhenomJob, Tier][] = [];
      for (let from = 0; from < 5000; from += 100) {
        say(`${name} : liste (${from})…`);
        const page = await getJson(f, url, post({
          lang: "en_global", deviceType: "desktop", country: "global", pageName: "search-results", ddoKey: "refineSearch", sortBy: "", subsearch: "",
          from, jobs: true, counts: true, all_fields: ["country"], size: 100, clearAll: false, jdsource: "facets", isSliderEnable: false, pageId: "page11",
          siteType: "external", location: "", keywords: "", global: true, selected_fields: { country: ["France"] },
          sort: { order: "desc", field: "postedDate" }, locationData: {}
        })) as { refineSearch: { totalHits: number; data: { jobs: PhenomJob[] } } };
        const { jobs } = page.refineSearch.data;
        l.listed += jobs.length;
        for (const p of jobs) seen.add(`phenom-${host}-${p.jobId}`);
        wanted.push(...jobs.filter(p => !done(`phenom-${host}-${p.jobId}`)).map(p => [p, tierOf(p.title)] as [PhenomJob, Tier]));
        if (!jobs.length || from + 100 >= page.refineSearch.totalHits) break;
      }
      await details(l, byTier(wanted), async p => {
        const d = await getJson(f, url, post({
          lang: "en_global", deviceType: "desktop", country: "global", pageName: "job-detail", ddoKey: "jobDetail",
          jobSeqNo: (p as { jobSeqNo?: string }).jobSeqNo, jobId: p.jobId, siteType: "external", global: true
        })) as { jobDetail: { data: { job: PhenomJob } } };
        return fromPhenom({ ...p, ...d.jobDetail.data.job }, name, host);
      });
    });
  };
  const oracle = async () => {
    for (const [host, site, name] of dir.oracle) await employer(`oracle-${host}-`, name, async () => {
      const l = line(name);
      for (let offset = 0; offset < 4000; offset += 200) {
        say(`${name} : liste (${offset})…`);
        const page = await getJson(f, `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${site},limit=200,offset=${offset},sortBy=POSTING_DATES_DESC`) as
          { items: { TotalJobsCount: number; requisitionList: OracleReq[] }[] };
        const { TotalJobsCount, requisitionList } = page.items[0] ?? { TotalJobsCount: 0, requisitionList: [] };
        l.listed += requisitionList.length;
        for (const p of requisitionList) {
          seen.add(`oracle-${host}-${p.Id}`);
          if (p.PrimaryLocationCountry === "FR" && !done(`oracle-${host}-${p.Id}`)) keep(fromOracle(p, name, host, site), tierOf(p.Title), l);
        }
        if (!requisitionList.length || offset + 200 >= TotalJobsCount) break;
      }
    });
  };
  const workday = async () => {
    for (const [host, tenant, site, name] of dir.workday) await employer(`wd-${tenant}-`, name, async () => {
      const l = line(name), api = `https://${host}/wday/cxs/${tenant}/${site}`;
      const idOf = (path: string) => `wd-${tenant}-${path.split("_").at(-1)}`;
      type Facet = { facetParameter?: string; id?: string; values?: Facet[] };
      type Page = { total: number; jobPostings?: { title: string; externalPath: string }[]; facets?: Facet[] };
      const list = (offset: number, appliedFacets: Record<string, string[]>) =>
        getJson(f, `${api}/jobs`, post({ appliedFacets, limit: 20, offset, searchText: "" })) as Promise<Page>;
      // Le nom du filtre de pays varie d'un employeur à l'autre (locationCountry, Location_Country…) : on le cherche.
      const find = (facets: Facet[] = [], param = ""): string | undefined => {
        for (const x of facets) {
          if (x.id === WORKDAY_FRANCE) return param;
          const inner = find(x.values, x.facetParameter ?? param);
          if (inner !== undefined) return inner;
        }
        return undefined;
      };
      say(`${name} : liste…`);
      const param = find((await list(0, {})).facets);
      // Aucune offre en France : rien à lire, et rien d'expiré à en déduire.
      if (param === undefined) return;
      const facets = { [param]: [WORKDAY_FRANCE] }, wanted: [string, Tier][] = [];
      let total = Infinity, cut = false;
      try {
        for (let offset = 0; offset < Math.min(total, 3000); offset += 20) {
          say(`${name} : liste (${offset})…`);
          const page = await list(offset, facets);
          if (offset === 0) total = page.total;
          const jobs = page.jobPostings ?? [];
          l.listed += jobs.length;
          for (const j of jobs) seen.add(idOf(j.externalPath));
          wanted.push(...jobs.filter(j => !done(idOf(j.externalPath))).map(j => [j.externalPath, tierOf(j.title)] as [string, Tier]));
          if (!jobs.length) break;
          await pause(1500, signal);
        }
      } catch (e) {
        // Liste interrompue (souvent un 429) : ce qui est déjà listé est lu quand même, et rien n'est déclaré expiré.
        if (cancelled()) throw e;
        errors.push(`${name} : liste interrompue après ${l.listed} annonces (${reason(e)})`);
        cut = true;
      }
      // Un intitulé général coûte une requête de plus pour peu de chances : un nombre limité par scan, la suite au suivant.
      const sorted = byTier(wanted);
      const capped = [...sorted.filter(([, t]) => t === 1), ...sorted.filter(([, t]) => t === 2).slice(0, WORKDAY_BROAD_MAX)];
      await details(l, capped, async path => {
        const { jobPostingInfo } = await getJson(f, `${api}${path}`) as { jobPostingInfo: WorkdayInfo };
        return fromWorkday(jobPostingInfo, path, name, host, tenant);
      }, true);
      return !cut && total <= 3000;
    });
  };
  const eightfold = async () => {
    for (const [host, domain, name] of dir.eightfold) await employer(`ef-${host}-`, name, async () => {
      const l = line(name), wanted: [EightfoldPosition, Tier][] = [];
      for (let start = 0; start < 3000; start += 10) {
        say(`${name} : liste (${start})…`);
        const { data } = await getJson(f, `https://${host}/api/pcsx/search?domain=${domain}&query=&location=France&start=${start}&sort_by=timestamp`) as
          { data: { count: number; positions: EightfoldPosition[] } };
        l.listed += data.positions.length;
        for (const p of data.positions) seen.add(`ef-${host}-${p.id}`);
        wanted.push(...data.positions.filter(p => !done(`ef-${host}-${p.id}`)).map(p => [p, tierOf(p.name)] as [EightfoldPosition, Tier]));
        if (!data.positions.length || start + 10 >= data.count) break;
      }
      await details(l, byTier(wanted), async p => {
        const { data } = await getJson(f, `https://${host}/api/pcsx/position_details?position_id=${p.id}&domain=${domain}&hl=fr`) as { data: EightfoldPosition };
        return fromEightfold({ ...p, ...data }, name, host);
      });
    });
  };
  const talentsoft = async () => {
    for (const [host, name] of dir.talentsoft) await employer(`ts-${host}-`, name, async () => {
      const l = line(name), wanted: [TalentsoftCard, Tier][] = [];
      for (let page = 1; page <= 150; page++) {
        say(`${name} : liste (page ${page})…`);
        const cards = parseTalentsoftList(await getText(f, `https://${host}/offre-de-emploi/liste-offres.aspx?page=${page}`));
        l.listed += cards.length;
        for (const c of cards) seen.add(`ts-${host}-${c.ref || c.path}`);
        wanted.push(...cards.filter(c => !done(`ts-${host}-${c.ref || c.path}`)).map(c => [c, tierOf(c.title)] as [TalentsoftCard, Tier]));
        if (cards.length < 10) break;
      }
      await details(l, byTier(wanted), async c => fromTalentsoft(c, talentsoftText(await getText(f, `https://${host}${c.path}`)), name, host));
    });
  };

  await Promise.all([smartRecruiters(), lever(), ashby(), recruitee(), teamtailor(), greenhouse(), phenom(), oracle(), workday(), eightfold(), talentsoft()]);
  // Scan interrompu : ce qui manque n'a pas expiré pour autant.
  if (cancelled()) return { offers, errors: ["Actualisation annulée : les offres déjà lues sont gardées."], seen, complete: [], rejected, report };
  return { offers, errors, seen, complete, rejected, report };
}
