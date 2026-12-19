/** Annonce copiée depuis une page web (tout le texte de la page) → offre. Heuristique : l'utilisateur corrige ensuite. */

import { safeUrl, today, type Offer } from "./offers.ts";

/** Lignes de l'interface du site, sans rapport avec l'annonce. */
const NOISE = /^(candidater|postuler|apply( now)?|ajouter à|utiliser l'ia|télécharger le cv|partager|share|enregistrer|sauvegarder|description du poste|job description|entreprise et avantages|id du poste|job id|retour|back)(?!\p{L})/iu;

const clean = (s: string) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[#*\s]+|[*\s]+$/g, "").trim();

export function parsePasted(text: string): Offer {
  const lines = text.replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean);
  const body = lines.filter(l => !NOISE.test(clean(l)) && !/^\d+$/.test(l));
  const title = clean(body[0] ?? "") || "Offre collée";
  // Lieu : deuxième ligne si elle est courte (« Paris, France »).
  const second = clean(body[1] ?? "");
  const hasPlace = second.length > 0 && second.length < 60 && !/[.:]$/.test(second);
  const location = hasPlace ? second.replace(/,?\s*France$/i, "") : "";
  const rest = body.slice(hasPlace ? 2 : 1);
  const whole = text;
  const urls = [...whole.matchAll(/https?:\/\/[^\s)\]>]+/g)].map(m => m[0]);
  const company = /\b[Cc]hez ([A-ZÀ-Ý][\wÀ-ÿ&.\- ]{1,40}?)\s*[,.:]/.exec(whole)?.[1]?.trim() ?? "";
  const kind = `${title}`.toLowerCase();
  const type = /stage|intern/.test(kind) ? "Internship" : /alternance|apprenti/.test(kind) ? "Alternance" : /\bcdd\b/.test(kind) ? "CDD"
    : /\bcdi\b|permanent/.test(kind) ? "Permanent" : "";
  return {
    id: `colle-${Date.now()}`, title, company, location, date: "", type, url: safeUrl(urls[0] ?? ""), source: "Annonce collée",
    description: rest.map(clean).join("\n").replace(/\n{3,}/g, "\n\n").trim(), status: "a-voir", notes: "", addedAt: today(), appliedOn: ""
  };
}
