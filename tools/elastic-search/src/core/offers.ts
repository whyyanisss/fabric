/** Offres d'emploi : format du fichier `.jobs.json`, classement (contrat, domaine, région, niveau) et import. */

export const STATUSES = ["a-voir", "interesse", "postule", "entretien", "accepte", "refuse", "masque"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  "a-voir": "À voir", interesse: "Intéressé", postule: "Postulé", entretien: "Entretien", accepte: "Accepté", refuse: "Refusé", masque: "Masqué"
};

export interface Offer {
  id: string;
  title: string;
  company: string;
  location: string;
  /** Date de publication `AAAA-MM-JJ`, ou "". */
  date: string;
  /** Type de contrat tel qu'annoncé par la source (« Internship », « Permanent »…). */
  type: string;
  url: string;
  source: string;
  description: string;
  status: Status;
  notes: string;
  /** Jour où l'offre est entrée dans la liste, et jour de la candidature (`AAAA-MM-JJ` ou ""). */
  addedAt: string;
  appliedOn: string;
  /** Suivi de candidature : CV envoyé (chemin), contact, date de relance, étapes passées. */
  cv?: string;
  contact?: string;
  nextOn?: string;
  history?: { on: string; status: Status }[];
}

/** Minuscules sans accents. */
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export type Contract = "Stage" | "Alternance" | "CDI" | "CDD / intérim" | "Contrat à vérifier";

/** Le titre prime : les sources annoncent souvent un stage en « Full-time ». */
export function contractOf(o: Offer): Contract {
  const title = fold(o.title), type = fold(o.type);
  if (/\b(stage|stagiaire|intern|internship)\b/.test(title) || type === "internship") return "Stage";
  if (/\b(alternance|apprenti|apprentissage)\b/.test(title)) return "Alternance";
  if (type === "permanent" || /\bcdi\b/.test(`${title} ${type}`)) return "CDI";
  if (/interim|courte duree|\bcdd\b|temporary|contract/.test(type)) return "CDD / intérim";
  return "Contrat à vérifier";
}

const DOMAINS: [string, RegExp][] = [
  ["FPGA", /\bfpga\b|\bvhdl\b|verilog/],
  ["ASIC / microélectronique", /\basic\b|\bsoc\b|\bvlsi\b|microelectronique|semiconducteur|risc-?v|\buvm\b|verification materiel|hardware verification/],
  ["Embarqué", /embarque|embedded|firmware|microcontroleur|\brtos\b|\bdriver\b|aiot|\bnpu\b/],
  ["Électronique", /electronique|hardware|\bpcb\b|radiofrequence|\brf\b/],
  ["Signal / télécom", /signal(?!isation)|radio|radar|telecom|satellite|imagerie|kalman|navigation/],
  ["IA / calcul", /\bia\b|\bai\b|neurone|transformer|\bgpu|\bhpc\b|aiot|\bnpu\b/]
];

export function domainsOf(o: Offer): string[] {
  const text = fold(`${o.title} ${o.description}`);
  const found = DOMAINS.filter(([, re]) => re.test(text)).map(([d]) => d);
  return found.length ? found : ["Autre"];
}

const REGIONS: [string, string][] = [
  ["Île-de-France", "75 77 78 91 92 93 94 95"],
  ["Auvergne-Rhône-Alpes", "01 03 07 15 26 38 42 43 63 69 73 74"],
  ["Bourgogne-Franche-Comté", "21 25 39 58 70 71 89 90"],
  ["Bretagne", "22 29 35 56"],
  ["Centre-Val de Loire", "18 28 36 37 41 45"],
  ["Corse", "20"],
  ["Grand Est", "08 10 51 52 54 55 57 67 68 88"],
  ["Hauts-de-France", "02 59 60 62 80"],
  ["Normandie", "14 27 50 61 76"],
  ["Nouvelle-Aquitaine", "16 17 19 23 24 33 40 47 64 79 86 87"],
  ["Occitanie", "09 11 12 30 31 32 34 46 48 65 66 81 82"],
  ["Pays de la Loire", "44 49 53 72 85"],
  ["PACA", "04 05 06 13 83 84"],
  ["Outre-mer", "97"]
];
export const REGION_NAMES: string[] = [...REGIONS.map(([name]) => name), "Télétravail"];

/** Villes courantes, pour les annonces qui ne donnent pas le département. */
const CITIES: [RegExp, string][] = [
  [/paris|boulogne.billancourt|sevres|maisons.laffitte|aubervilliers|plessis|courbevoie|la defense|colombes|massy|saclay|velizy|guyancourt/, "75"], [/toulouse|montpellier|labege/, "31"],
  [/grenoble|lyon|villeurbanne|valence|meylan|crolles/, "38"], [/rennes|brest|cesson|lannion/, "35"],
  [/nantes|angers|le mans/, "44"], [/bordeaux|la teste|merignac|pessac|limoges|poitiers/, "33"],
  [/sophia|valbonne|nice|biot|marseille|aix.en.provence|toulon|vitrolles/, "06"], [/lille|amiens/, "59"],
  [/strasbourg|mulhouse|nancy|metz|reims/, "67"], [/rouen|caen|le havre|cherbourg/, "76"],
  [/orleans|tours|bourges/, "45"], [/dijon|besancon|belfort/, "21"]
];

/** Région d'après le département « Cachan (94) », sinon d'après la ville. */
export function regionOf(location: string): string {
  const text = fold(location);
  const dept = /\((\d{2})\d?\)/.exec(location)?.[1] ?? /^(\d{2})\d{3}$/.exec(location.trim())?.[1] ?? CITIES.find(([re]) => re.test(text))?.[1];
  const region = dept && REGIONS.find(([, list]) => list.split(" ").includes(dept))?.[0];
  if (region) return region;
  if (/ile.de.france/.test(text)) return "Île-de-France";
  return /remote|teletravail/.test(text) ? "Télétravail" : "Autre";
}

/** Intitulé qui demande de l'expérience : hors de portée en sortie de master. */
export const isSenior = (o: Offer): boolean =>
  /\b(senior|principal|lead|staff|expert|architecte|confirmee?|experimentee?|manager|directeur)\b/.test(fold(o.title));

/** Deux offres identiques publiées sous des liens différents ont la même clé. */
export const offerKey = (o: Pick<Offer, "title" | "company" | "location">): string =>
  fold(`${o.title}|${o.company}|${o.location}`).replace(/\s+/g, " ").trim();

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Seuls les liens web sont gardés : un fichier importé ne doit pas pouvoir glisser un `javascript:`. */
export const safeUrl = (url: string): string => (/^https?:\/\//i.test(url) ? url : "");

export function toOffer(raw: unknown): Offer | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const title = str(r.title);
  if (!title && !("id" in r)) return null;
  const o = {
    title, company: str(r.company), location: str(r.location), date: str(r.date), type: str(r.type),
    url: safeUrl(str(r.url)), source: str(r.source), description: str(r.description), notes: str(r.notes), addedAt: str(r.addedAt), appliedOn: str(r.appliedOn),
    status: STATUSES.includes(r.status as Status) ? (r.status as Status) : "a-voir"
  };
  const extra: Partial<Offer> = {};
  for (const k of ["cv", "contact", "nextOn"] as const) if (str(r[k])) extra[k] = str(r[k]);
  if (Array.isArray(r.history) && r.history.length) extra.history = (r.history as { on?: unknown; status?: unknown }[])
    .filter(h => STATUSES.includes(h?.status as Status)).map(h => ({ on: str(h.on), status: h.status as Status }));
  return { id: str(r.id) || offerKey(o), ...o, ...extra };
}

/** Lit un fichier `{ "offers": [...] }` ou une simple liste. Lève une erreur si le JSON est illisible. */
export function parseOffers(text: string): Offer[] {
  if (!text.trim()) return [];
  const data = JSON.parse(text) as unknown;
  const list = Array.isArray(data) ? data : (data as { offers?: unknown }).offers;
  if (!Array.isArray(list)) throw new Error("Format attendu : { \"offers\": [ … ] }");
  return list.map(toOffer).filter((o): o is Offer => o !== null);
}

export const today = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** Relance due : à la date choisie, sinon après dix jours sans nouvelle. */
export const toFollowUp = (o: Offer, on = today()): boolean => {
  if (o.status !== "postule" && o.status !== "entretien") return false;
  if (o.nextOn) return o.nextOn <= on;
  return o.status === "postule" && !!o.appliedOn && Date.parse(on) - Date.parse(o.appliedOn) >= 10 * 86_400_000;
};

/** Ajoute les offres nouvelles ; celles déjà connues gardent leur statut et leurs notes. */
export function merge(current: Offer[], incoming: Offer[]): { offers: Offer[]; added: number } {
  const keys = new Set(current.map(offerKey)), ids = new Set(current.map(o => o.id));
  const fresh: Offer[] = [];
  for (const o of incoming) {
    const k = offerKey(o);
    if (keys.has(k)) continue;
    let id = o.id;
    for (let n = 2; ids.has(id); n++) id = `${o.id}#${n}`;
    keys.add(k);
    ids.add(id);
    fresh.push({ ...o, id });
  }
  return { offers: [...current, ...fresh], added: fresh.length };
}
