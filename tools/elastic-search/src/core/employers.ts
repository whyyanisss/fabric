/** Type d'employeur, et conditions lues dans l'annonce (durée et début de stage, gratification, salaire, télétravail). */

import { perText } from "./memo.ts";
import { fold, type Offer } from "./offers.ts";

export const EMPLOYER_TYPES = ["Client final / industriel", "Labo / recherche", "ESN / conseil", "Start-up"] as const;
export type EmployerType = (typeof EMPLOYER_TYPES)[number];

/** ESN et sociétés de conseil en ingénierie : le poste est souvent une mission chez un client. */
const ESN = /\b(alten|scalian|sopra ?steria|assystem|segula|inetum|aubay|talan|akkodis|expleo|capgemini|altran|cgi|atos|eviden|elsys design|ingeliance|coexya|amaris|apside|davidson|modis|akka|ausy|randstad|crit|force interim|adecco|manpower|v energy consulting|dlsi|cose|sii|altia|astek|extia|hardis|ekium|abylsen|mpdata|ntt data|onepoint|sogeti|smile|ingeniance|sequoia|aldaran|consult(ing|ants?)?)\b/;
/** Laboratoires, organismes de recherche, universités. */
const LAB = /\b(cea|cnrs|inria|lip6|onera|cnes|ens|universite|university|sorbonne|inserm|ifremer|irt|lirmm|cerema|ecole|institut|labo|laboratoire|alphanov|technicatome)\b/;
/** Jeunes entreprises de l'électronique, du quantique et du spatial. */
const STARTUP = /\b(vsora|quobly|pasqal|alice ?& ?bob|alice and bob|prophesee|loft orbital|menta|secure.?ic|ryme music|aerodiode|dolphin design|ateme|ledger|scaleway|arteris|sbg systems|kalray|siliconaxle|exotrail|unseenlabs|hummingbirds)\b/;

export const employerType = perText((company: string): EmployerType => {
  const c = fold(company);
  if (ESN.test(c)) return "ESN / conseil";
  if (LAB.test(c)) return "Labo / recherche";
  if (STARTUP.test(c)) return "Start-up";
  return "Client final / industriel";
});

export interface Facts {
  /** Durée du stage (« 6 mois »). */
  duration?: string;
  /** Début souhaité (« mars 2027 »). */
  start?: string;
  /** Gratification ou salaire annoncés. */
  pay?: string;
  /** Embauche possible à la fin du stage. */
  preHire?: boolean;
  /** Télétravail (« 2 jours / semaine », « hybride »). */
  remote?: string;
}

const MONTHS = "janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december";

/** Conditions lues dans le texte de l'annonce ; un champ absent n'est pas mentionné. Texte sans accents ni casse. */
export function factsOf(o: Offer): Facts {
  const t = fold(o.description).replace(/’/g, "'");
  const f: Facts = {};
  const duration = /(?:duree|duration|stage de|internship of|periode de)\s*(?:du stage|of the internship)?\s*:?\s*(\d{1,2})\s*(?:(?:a|-|to)\s*(\d{1,2})\s*)?(mois|months?|semaines|weeks)/.exec(t)
    ?? /(\d{1,2})\s*(?:(?:a|-|to)\s*(\d{1,2})\s*)?(mois|months?)\s*(?:de stage|d'internship|internship|minimum)/.exec(t);
  if (duration) f.duration = `${duration[1]}${duration[2] ? `-${duration[2]}` : ""} ${/^(mois|months?)$/.test(duration[3]!) ? "mois" : "semaines"}`;
  const start = new RegExp(`(?:debut|demarrage|a partir de|des|start(?:ing)?(?: date)?|from)\\s*(?:du stage|souhaite|prevu|envisage)?\\s*:?\\s*(?:(?:en|le|in|courant|fin|mi|debut)\\s*)?((?:${MONTHS})(?:\\s+20\\d\\d)?|\\d{1,2}/20\\d\\d|\\d{1,2}/\\d{1,2}/20\\d\\d)`).exec(t);
  if (start) f.start = start[1];
  const pay = /(?:gratification|remuneration|salaire|salary|compensation)[^.\n]{0,40}?(\d[\d\s.,]*\s*(?:k\s*)?(?:€|eur|euros)(?:\s*(?:brut|bruts)?\s*(?:\/|par)\s*(?:mois|an|month|year))?(?:\s*(?:-|a|to)\s*\d[\d\s.,]*\s*(?:k\s*)?(?:€|eur|euros)?)?)/.exec(t)
    ?? /(\d{2,3}\s*k\s*€?\s*(?:-|a|to)\s*\d{2,3}\s*k\s*€?)/.exec(t);
  if (pay) f.pay = pay[1]!.replace(/\s+/g, " ").trim();
  if (/pre.?embauche|embauche a l'issue|perspectives? d'embauche|possibilite de cdi|debouche(r)? sur un cdi|suivi d'une embauche|conversion to (a )?(full.?time|permanent)|return offer/.test(t)) f.preHire = true;
  const remote = /(\d)\s*(?:jours?|days?)\s*(?:de |of )?(?:teletravail|remote|tt)\b/.exec(t);
  if (remote) f.remote = `${remote[1]} j / semaine`;
  else if (/full.?remote|100 ?% (?:teletravail|remote)|fully remote/.test(t)) f.remote = "complet";
  else if (/hybrid|hybride|teletravail (partiel|possible|autorise)|remote (friendly|possible)|flexible working/.test(t)) f.remote = "partiel";
  return f;
}
