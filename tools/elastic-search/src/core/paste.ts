/** Annonce copiée depuis une page web (tout le texte de la page) → offre. Heuristique : l'utilisateur corrige ensuite. */

import { contractOf, safeUrl, today, type Offer } from "./offers.ts";

/** Lignes de l'interface du site, sans rapport avec l'annonce. */
const NOISE = /^(candidater|postuler|apply( now)?|ajouter à|utiliser l'ia|télécharger le cv|partager|share|enregistrer|sauvegarder|description du poste|job description|entreprise et avantages|id du poste|job id|retour|back)(?!\p{L})/iu;

const clean = (s: string) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[#*\s]+|[*\s]+$/g, "").trim();

/** Liens sans rapport avec l'annonce : cookies, réseaux sociaux, ressources de la page. */
const JUNK_URL = /cookie|privacy|confidentialit|consent|onetrust|didomi|facebook\.com|twitter\.com|\/\/x\.com|instagram\.com|youtube\.com|tiktok\.com|linkedin\.com\/(company|in|feed|school)|google\.|gstatic|doubleclick|\/cdn[.-]|\.(png|jpe?g|gif|svg|webp|css|js|woff2?)(\?|$)/i;
/** Lien qui ressemble à celui d'une annonce : préféré aux autres. */
const JOB_URL = /job|emploi|offre|offer|career|carriere|position|posting|apply|postuler|recrut/i;

/** Sites d'annonces : leur nom n'est pas celui de l'employeur. */
const BOARDS = /indeed|linkedin|welcometothejungle|apec|hellowork|jobteaser|monster|glassdoor|francetravail|pole-emploi|meteojob|cadremploi|regionsjob|google/;

/** Employeur d'après l'adresse : identifiant sur une plateforme (jobs.lever.co/<id>…), sinon le nom de domaine. */
export function companyFromUrl(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return ""; }
  const host = u.hostname.toLowerCase().replace(/^www\./, ""), first = u.pathname.split("/").filter(Boolean)[0] ?? "";
  const nice = (s: string) => s.replace(/[-_]+/g, " ").replace(/\d+$/, "").trim().replace(/\b\p{L}/gu, c => c.toUpperCase());
  if (/^(jobs\.lever\.co|jobs\.ashbyhq\.com|(careers|jobs)\.smartrecruiters\.com|(job-)?boards(\.eu)?\.greenhouse\.io|apply\.workable\.com)$/.test(host)) return first ? nice(first) : "";
  const sub = /^([a-z0-9-]+)\.(recruitee|teamtailor|eightfold|myworkdayjobs|wd\d+\.myworkdayjobs|bamboohr|personio)\./.exec(host);
  if (sub) return nice(sub[1]!);
  if (BOARDS.test(host)) return "";
  // careers.thalesgroup.com → thalesgroup ; jobs.example.co.uk → example.
  const parts = host.split(".").filter(p => !/^(careers?|jobs?|emploi|recrutement|recruiting|talent|apply|join|www\d?)$/.test(p));
  const name = parts.length >= 2 ? parts[parts.length - (/^(co|com|gouv)$/.test(parts.at(-2)!) ? 3 : 2)] : parts[0];
  return name ? nice(name) : "";
}

export function parsePasted(text: string): Offer {
  const lines = text.replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean);
  const body = lines.filter(l => !NOISE.test(clean(l)) && !/^\d+$/.test(l));
  const title = clean(body[0] ?? "") || "Offre collée";
  // Lieu : deuxième ligne si elle est courte (« Paris, France »).
  const second = clean(body[1] ?? "");
  const hasPlace = second.length > 0 && second.length < 60 && !/[.:]$/.test(second);
  const location = hasPlace ? second.replace(/,?\s*France$/i, "") : "";
  const rest = body.slice(hasPlace ? 2 : 1);
  const urls = [...text.matchAll(/https?:\/\/[^\s)\]>"']+/g)].map(m => m[0]).filter(u => !JUNK_URL.test(u));
  const url = safeUrl(urls.find(u => JOB_URL.test(u)) ?? urls[0] ?? "");
  const company = /\b[Cc]hez ([A-ZÀ-Ý][\wÀ-ÿ&.\- ]{1,40}?)\s*[,.:]/.exec(text)?.[1]?.trim() || companyFromUrl(url);
  const description = rest.map(clean).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const offer: Offer = {
    id: `colle-${Date.now()}`, title, company, location, date: "", type: "", url, source: "Annonce collée",
    description, status: "a-voir", notes: "", addedAt: today(), appliedOn: ""
  };
  // Contrat : l'intitulé, sinon les premières lignes (« Type de contrat : CDI », « Durée du stage »).
  const contract = contractOf(offer);
  offer.type = { Stage: "Internship", Alternance: "Alternance", VIE: "VIE", "Thèse": "Thèse", CDI: "Permanent", "CDD / intérim": "CDD", "Contrat à vérifier": "" }[contract];
  return offer;
}
