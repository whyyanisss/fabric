/** Offres d'emploi : format du fichier `.jobs.json`, classement (contrat, domaine, région, niveau) et import. */

import { perObject, perText } from "./memo.ts";

export const STATUSES = ["a-voir", "interesse", "postule", "entretien", "accepte", "refuse", "masque"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  "a-voir": "À voir", interesse: "Intéressé", postule: "Postulé", entretien: "Entretien", accepte: "Accepté", refuse: "Refusé", masque: "Masqué"
};

/** Étapes d'entretien, dans l'ordre du recrutement. */
export const STEPS = ["rh", "test", "technique", "manager", "offre"] as const;
export type Step = (typeof STEPS)[number];
export const STEP_LABEL: Record<Step, string> = { rh: "Appel RH", test: "Test technique", technique: "Entretien technique", manager: "Entretien manager", offre: "Proposition" };

/** Points à vérifier avant d'envoyer une candidature. */
export const CHECKLIST = ["CV adapté", "Message personnalisé", "Lien vérifié"] as const;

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
  history?: { on: string; status: Status; step?: Step }[];
  /** Étape d'entretien en cours (statut « Entretien »). */
  step?: Step;
  /** Avant l'envoi : points vérifiés (CV adapté, message personnalisé, lien vérifié). */
  checklist?: string[];
  /** Conditions notées ou lues dans l'annonce : rémunération, télétravail, début et durée (stage), préavis. */
  salary?: string;
  remote?: string;
  start?: string;
  duration?: string;
  notice?: string;
  /** Jour où un scan complet de sa source ne l'a plus trouvée : l'annonce a sans doute expiré. */
  gone?: string;
}

/**
 * Minuscules sans accents. Les ligatures sont écrites en deux lettres : sans quoi « du cœur » se lit « du c » suivi d'un
 * caractère hors mot, et passe pour le langage C.
 */
export const fold = (s: string): string => /^[\x00-\x7f]*$/.test(s) ? s.toLowerCase()
  : s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae");

export type Contract = "Stage" | "Alternance" | "VIE" | "Thèse" | "CDI" | "CDD / intérim" | "Contrat à vérifier";
export const CONTRACTS: Contract[] = ["Stage", "Alternance", "VIE", "Thèse", "CDI", "CDD / intérim"];

/** Contrat écrit dans l'intitulé (« STAGE - … », « VIE – Italie »), ou null. */
function contractInTitle(raw: string): Contract | null {
  const t = fold(raw);
  if (/post.?doc/.test(t)) return "CDD / intérim";
  // « VIE » en majuscules seulement : « vie » est un mot courant (« qualité de vie »).
  if (/\bV\.?I\.?E\b/.test(raw) || /volontariat international/.test(t)) return "VIE";
  if (/\b(these|cifre|phd|doctorat|doctoral|doctorant)\b/.test(t)) return "Thèse";
  if (/\b(stage|stagiaire|intern|internship|pfe)\b/.test(t)) return "Stage";
  if (/\b(alternance|alternant|apprenti|apprentissage|work.?study)\b/.test(t)) return "Alternance";
  if (/\bcdi\b/.test(t)) return "CDI";
  if (/\bcdd\b|\binterim\b/.test(t)) return "CDD / intérim";
  return null;
}

/** Indices des premières lignes de l'annonce : « Type de contrat : CDI », « Durée du stage : 6 mois ». */
function contractInText(description: string): Contract | null {
  const head = fold(description.slice(0, 1500));
  const said = /(?:type de contrat|contrat|contract type|type of contract|employment type)\s*:?\s*(stage|internship|cdi|cdd|alternance|apprentissage|vie|these|cifre|permanent|interim|post.?doc)/.exec(head)?.[1];
  if (said) return contractInTitle(said.toUpperCase() === "VIE" ? "VIE" : said) ?? (said === "permanent" ? "CDI" : null);
  if (/duree du stage|stage de fin d'etudes|\bpfe\b|sujet de stage|internship duration/.test(head)) return "Stage";
  if (/sujet de these|doctoral (position|student)|\bcifre\b/.test(head)) return "Thèse";
  return null;
}

/** Le titre prime : les sources annoncent souvent un stage en « Full-time ». Puis le type annoncé, puis le texte. */
export const contractOf = perObject<Offer, Contract>(["title", "type", "description"], o => {
  const inTitle = contractInTitle(o.title);
  if (inTitle) return inTitle;
  const type = fold(o.type);
  if (type === "internship" || /^stage/.test(type)) return "Stage";
  if (/alternance|apprenti/.test(type)) return "Alternance";
  if (/post.?doc/.test(type)) return "CDD / intérim";
  if (/these|doctora/.test(type)) return "Thèse";
  if (type === "permanent" || /\bcdi\b/.test(type)) return "CDI";
  if (/interim|courte duree|\bcdd\b|temporary|fixed.term|contract/.test(type)) return "CDD / intérim";
  // « Full-time » dit le temps de travail, pas le contrat : le texte prime, sinon c'est en pratique un CDI.
  return contractInText(o.description) ?? (/full.?time|regular|temps plein/.test(type) ? "CDI" : "Contrat à vérifier");
});

const DOMAINS: [string, RegExp][] = [
  ["FPGA", /\bfpga\b|\bvhdl\b|verilog/],
  ["ASIC / microélectronique", /\basic\b|\bsoc\b|\bvlsi\b|microelectronique|semiconducteur|risc-?v|\buvm\b|verification materiel|hardware verification/],
  ["Embarqué", /embarque|embedded|firmware|microcontroleur|\brtos\b|\bdriver\b|aiot|\bnpu\b/],
  ["Électronique", /electronique|hardware|\bpcb\b|radiofrequence|\brf\b/],
  ["Signal / télécom", /signal(?!isation)|radio|radar|telecom|satellite|imagerie|kalman|navigation/],
  ["IA / calcul", /\bia\b|\bai\b|neurone|transformer|\bgpu|\bhpc\b|aiot|\bnpu\b/]
];

export const DOMAIN_NAMES = DOMAINS.map(([d]) => d);

export const domainsOf = perObject<Offer, string[]>(["title", "description"], o => {
  const text = fold(`${o.title} ${o.description}`);
  const found = DOMAINS.filter(([, re]) => re.test(text)).map(([d]) => d);
  return found.length ? found : ["Autre"];
});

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
  [/paris|boulogne.billancourt|sevres|maisons.laffitte|aubervilliers|plessis|courbevoie|la defense|colombes|massy|saclay|velizy|guyancourt|gennevilliers|bagneux|chatillon|meudon|cergy|evry|palaiseau|gif.sur.yvette|bruyeres.le.chatel|elancourt|issy|nanterre|rueil|limours|les ulis|orsay|courtaboeuf|saint.quentin.en.yvelines|montigny.le.bretonneux|trappes|vincennes|ivry|rungis|clamart|suresnes|puteaux|montrouge|saint.denis|noisy|marne.la.vallee|creteil/, "75"],
  [/toulouse|montpellier|labege|blagnac|colomiers|cugnaux|balma|ramonville/, "31"],
  [/grenoble|lyon|villeurbanne|valence|meylan|crolles|bernin|montbonnot|saint.egreve|sassenage|voiron|annecy|chambery|clermont/, "38"],
  [/rennes|brest|cesson|lannion|vannes|lorient|quimper/, "35"],
  [/nantes|angers|le mans|cholet|saint.nazaire|la roche.sur.yon/, "44"], [/bordeaux|la teste|merignac|pessac|le haillan|limoges|poitiers|pau|bayonne|la rochelle/, "33"],
  [/sophia|valbonne|nice|biot|villeneuve.loubet|cannes|antibes|mougins|marseille|aix.en.provence|toulon|vitrolles|rousset|gardanne|le puy.s(ain)?te.reparade|la ciotat|avignon|saint.paul.lez.durance|cadarache|manosque/, "06"],
  [/lille|amiens|valenciennes|villeneuve.d.ascq/, "59"],
  [/strasbourg|mulhouse|nancy|metz|reims|colmar/, "67"], [/rouen|caen|le havre|cherbourg|vernon/, "76"],
  [/orleans|tours|bourges|chartres|le ripault|monts/, "45"], [/dijon|besancon|belfort|valduc/, "21"]
];

/** Région d'après le département « Cachan (94) », sinon d'après la ville. */
export const regionOf = perText((location: string): string => {
  const text = fold(location);
  // « Cachan (94) », puis un code postal n'importe où (« 75005 Paris », « Crolles 38920 »), puis la ville.
  const dept = /\((\d{2}|2[AB])\d?\)/i.exec(location)?.[1] ?? /(?:^|\D)(\d{2})\d{3}(?:\D|$)/.exec(location)?.[1] ?? CITIES.find(([re]) => re.test(text))?.[1];
  // Corse : 2A et 2B, rangés sous « 20 ».
  const code = dept && /^2[AB]$/i.test(dept) ? "20" : dept;
  const region = code && REGIONS.find(([, list]) => list.split(" ").includes(code))?.[0];
  if (region) return region;
  if (/ile.de.france/.test(text)) return "Île-de-France";
  return /remote|teletravail/.test(text) ? "Télétravail" : "Autre";
});

/** Intitulé qui demande de l'expérience : hors de portée en sortie de master. */
export const isSenior = perObject<Offer, boolean>(["title"], o =>
  /\b(senior|principal|lead|staff|expert|architecte|confirmee?|experimentee?|manager|directeur)\b/.test(fold(o.title)));

/**
 * Même poste chez le même employeur, quel que soit le lieu : les ESN publient une annonce par ville. Les mentions
 * « H/F », « F/H » et la ponctuation ne comptent pas.
 */
export const similarKey = perObject<Pick<Offer, "title" | "company">, string>(["title", "company"], o =>
  `${fold(o.title).replace(/\(?\b[hf]\s*[/.-]\s*[hf]\b\)?|\bx\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim()}|${fold(o.company).replace(/[^a-z0-9]+/g, " ").trim()}`);

/** Intitulé sans ce que la fiche dit déjà ou qui ne dit rien : « [STAGE] », « STAGE – » en tête, « H/F ». */
export function shortTitle(title: string): string {
  const short = title
    .replace(/\s*[([]?\b[HFM]\s*\/\s*[HFM](?:\s*\/\s*[XDN])?\b[)\]]?/gi, "")
    .replace(/^\s*(?:[[(]\s*(?:stage|cdi|alternance|vie|internship)\s*[\])]\s*[-–—:]?|(?:stage|cdi|alternance|vie|internship)\s*(?:[–—:]|\s-\s))\s*/i, "")
    .replace(/^[\s–—:-]+|[\s–—:-]+$/g, "").replace(/\s{2,}/g, " ");
  return short || title.trim();
}

/** Fraîcheur d'une annonce d'après sa date de publication. */
export const FRESHNESS = ["Moins de 7 jours", "Moins de 30 jours", "Moins de 90 jours", "Plus de 90 jours", "Date inconnue"] as const;
export function freshnessOf(date: string, on = today()): (typeof FRESHNESS)[number] {
  const d = daysBetween(date, on);
  if (Number.isNaN(d)) return "Date inconnue";
  return d < 7 ? FRESHNESS[0] : d < 30 ? FRESHNESS[1] : d < 90 ? FRESHNESS[2] : FRESHNESS[3];
}
/** Publiée il y a plus de deux mois : sans doute pourvue, ou une annonce « vivier ». */
export const isOld = (o: Offer, on = today()): boolean => daysBetween(o.date, on) > 60;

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
    url: safeUrl(str(r.url)), source: str(r.source), description: str(r.description).normalize("NFC"), notes: str(r.notes), addedAt: str(r.addedAt), appliedOn: str(r.appliedOn),
    status: STATUSES.includes(r.status as Status) ? (r.status as Status) : "a-voir"
  };
  const extra: Partial<Offer> = {};
  for (const k of ["cv", "contact", "nextOn", "gone", "salary", "remote", "start", "duration", "notice"] as const) if (str(r[k])) extra[k] = str(r[k]);
  if (STEPS.includes(r.step as Step)) extra.step = r.step as Step;
  if (Array.isArray(r.checklist)) extra.checklist = r.checklist.filter((c): c is string => typeof c === "string");
  if (Array.isArray(r.history) && r.history.length) extra.history = (r.history as { on?: unknown; status?: unknown; step?: unknown }[])
    .filter(h => STATUSES.includes(h?.status as Status))
    .map(h => ({ on: str(h.on), status: h.status as Status, ...STEPS.includes(h.step as Step) ? { step: h.step as Step } : {} }));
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

/** Jour local `AAAA-MM-JJ` (pas `toISOString`, qui donne le jour UTC : la veille après minuit). */
export const today = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** Jours entre deux dates `AAAA-MM-JJ`, comptés en jours civils (sans fuseau ni heure d'été). NaN si illisible. */
export function daysBetween(from: string, to: string): number {
  const day = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) / 86_400_000 : NaN; };
  return day(to) - day(from);
}

/** Relance due : à la date choisie, sinon après dix jours sans nouvelle. */
export const toFollowUp = (o: Offer, on = today()): boolean => {
  if (o.status !== "postule" && o.status !== "entretien") return false;
  if (o.nextOn) return o.nextOn <= on;
  return o.status === "postule" && !!o.appliedOn && daysBetween(o.appliedOn, on) >= 10;
};

/** Champs qu'une source plus complète peut remplir sur une offre déjà connue. */
const FILLABLE = ["description", "url", "date", "type", "location", "company"] as const;

/**
 * Ajoute les offres nouvelles ; celles déjà connues gardent leur statut et leurs notes, mais leurs champs vides sont
 * complétés (une offre Indeed sans texte qui réapparaît par l'API de l'employeur reçoit son texte et son lien direct).
 */
export function merge(current: Offer[], incoming: Offer[]): { offers: Offer[]; added: number; enriched: number } {
  const byKey = new Map(current.map(o => [offerKey(o), o])), ids = new Set(current.map(o => o.id));
  const fresh: Offer[] = [];
  let enriched = 0;
  // Une offre inchangée reste le même objet : ce qui a déjà été calculé sur elle (memo.ts) sert encore.
  const out = [...current], place = new Map(out.map((o, i) => [o, i]));
  const outByKey = new Map(out.map(o => [offerKey(o), o]));
  for (const o of incoming) {
    const k = offerKey(o);
    if (byKey.has(k) || outByKey.has(k)) {
      let known = outByKey.get(k);
      if (known) {
        const empty = known, missing = FILLABLE.filter(f => !empty[f].trim() && o[f].trim());
        if (!missing.length) continue;
        const at = place.get(known);
        if (at !== undefined) { // jamais l'original, que l'appelant garde peut-être
          place.delete(known);
          known = { ...known };
          out[at] = known;
          place.set(known, at);
          outByKey.set(k, known);
        }
        for (const f of missing) known[f] = o[f];
        enriched++;
      }
      continue;
    }
    let id = o.id;
    for (let n = 2; ids.has(id); n++) id = `${o.id}#${n}`;
    ids.add(id);
    const added = { ...o, id };
    outByKey.set(k, added);
    fresh.push(added);
  }
  return { offers: [...out, ...fresh], added: fresh.length, enriched };
}

/**
 * Après un scan : une offre de source scannée en entier mais absente du scan est marquée « plus en ligne » ;
 * une offre revue redevient normale. `complete` : préfixes d'identifiant des sources scannées sans erreur.
 */
export function markGone(offers: Offer[], seen: Set<string>, complete: string[], on = today()): number {
  let gone = 0;
  for (const o of offers) {
    if (!complete.some(p => o.id.startsWith(p))) continue;
    if (seen.has(o.id)) delete o.gone;
    else if (!o.gone) { o.gone = on; gone++; }
  }
  return gone;
}
