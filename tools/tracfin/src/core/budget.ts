/** Analyse des opérations bancaires : catégories, mois, dépenses récurrentes, objectif. Tout est calculé ici, en local. */

export interface Tx {
  id: string;
  account: string;
  date: string;
  /** Positif : argent reçu. */
  amount: number;
  label: string;
}
export interface Goal { label: string; target: number; saved: number; deadline: string }

export const CATEGORIES = ["Salaire", "Revenus", "Courses", "Restauration", "Transport", "Logement", "Abonnements", "Santé",
  "Achats", "Loisirs", "Retraits", "Frais bancaires", "Épargne", "Virements", "Virement interne", "Autre"] as const;
export type Category = typeof CATEGORIES[number];

/**
 * Mots entiers, séparés par des virgules ; `*` : début de mot. Sans cela LIME se trouve dans « alimentation », STATION
 * dans « prestation » et ACTION dans « transaction ». Un numéro collé ne gêne pas : « LIDL1234 ».
 */
const words = (list: string) => new RegExp(list.split(",").map(w => w.trim()).map(w =>
  "(?<![A-Z])" + w.replace(/\*$/, "").replace(/[.+]/g, "\\$&") + (/\w$/.test(w) ? "(?![A-Z])" : "")).join("|"));

/** La première règle qui convient l'emporte : les plus précises d'abord. */
const RULES: [Category, RegExp][] = [
  ["Retraits", words("RETRAIT*, DAB")],
  ["Santé", words("PHARMA*, DOCTEUR, DR, DOCTOLIB, DENTISTE, DENTAIRE, MEDECIN*, MEDICAL*, KINE*, LABORATOIRE, CLINIQUE, HOPITAL, MUTUELLE*, CPAM, AMELI, OPTIC*, OPTIQUE, LMDE, MGEN")],
  ["Frais bancaires", /\bCOTIS|^FRAIS\b|\bFRAIS (?:DE|TENUE|BANC|SUR|PAIEMENT|CARTE|CB|VIR|PRLV|REJET|IRREG)|\bCOMMISSIONS?\b|\bAGIOS\b|INTERETS DEBITEURS/],
  ["Épargne", words("LIVRET*, EPARGNE, LDDS, PEL, LEP")],
  ["Logement", words("LOYER*, LOGEMENT, EDF, ENGIE, VEOLIA, ASSURANCE HAB*, FONCIA, NEXITY, CITYA, CAF, (?<!CHATEAU D )EAU")],
  ["Abonnements", words("NETFLIX, SPOTIFY, DEEZER, DISNEY, DISNEYPLUS, CRUNCHYROLL, PRIME VIDEO, AMAZON PRIME, AUDIBLE, CANAL+, CANAL +, CANAL PLUS, YOUTUBE*, APPLE.COM, ICLOUD, GOOGLE*, MICROSOFT*, ADOBE, DROPBOX, GITHUB, OPENAI, CHATGPT, ANTHROPIC, CLAUDE.AI, FREE, ORANGE, SFR, BOUYGUES*, SOSH, PRIXTEL, LEBARA, LYCA*, BASIC FIT, BASICFIT, FITNESS*, NEONESS, KEEPCOOL")],
  ["Restauration", words("MCDO*, MC DO*, BURGER*, KFC, QUICK, SUBWAY, FIVE GUYS, POPEYES, UBER EATS, UBEREATS, DELIVEROO, JUST EAT, RESTAU*, RESTO*, BRASSERIE, BISTRO*, PIZZ*, DOMINO*, SUSHI*, RAMEN, WOK, TACOS, KEBAB*, GRILL, CREPERIE, SANDWICH*, SNACK*, TRAITEUR, BRIOCHE DOREE, POMME DE PAIN, STARBUCKS, CAFE*, COFFEE, CROUS, CROUSTY*, IZLY, SODEXO, SELECTA")],
  ["Courses", words("ALDI, LIDL, CARREFOUR*, LECLERC*, AUCHAN*, INTERMARCHE, MONOPRIX, MONOP, FRANPRIX, CASINO, SUPER U, HYPER U, U EXPRESS, CORA, NETTO, SPAR, VIVAL, COCCI*, LEADER PRICE, PICARD, GRAND FRAIS, NATURALIA, BIOCOOP, TANG FRERES, TOO GOOD TO GO, ALIMENTATION, SUPERMARCHE, SUPERETTE, EPICERIE, PRIMEUR*, BOUCHERIE, FROMAGERIE, BOULANG(?!ER\\b)*, PATISS*, FOURNIL")],
  ["Transport", words("NAVIGO, IMAGINE R, IDF MOBILITES, RATP, SNCF*, TRANSILIEN, OUIGO, UBER, BOLT, HEETCH, TAXI*, TOTAL ENERG*, TOTALENERG*, TOTAL, ESSO, SHELL, ESSENCE, STATION, STATIONNEMENT*, PEAGE, AUTOROUTE*, VELIB*, LIME, DOTT, BLABLACAR, FLIXBUS, PARKING*, EASYPARK, PAYBYPHONE, GETAROUND, AIR FRANCE, EASYJET, RYANAIR, TRANSAVIA")],
  ["Loisirs", words("CINEMA*, UGC, PATHE, GAUMONT, MK2, THEATRE, MUSEE, BOWLING, DISNEYLAND, TICKETMASTER, STEAM*, EPIC GAMES, PLAYSTATION, XBOX, NINTENDO, FNAC, LIBRAIRIE, DECATHLON")],
  ["Achats", words("AMAZON*, AMZN*, ZALANDO, SHEIN, TEMU, ALIEXPRESS, ZARA, H&M, PRIMARK, UNIQLO, KIABI, SEPHORA, IKEA, LEROY MERLIN, CASTORAMA, BRICO*, ACTION, GIFI, DARTY, BOULANGER, LDLC, BACK MARKET, CDISCOUNT, VINTED, PAYPAL*, LEBONCOIN, COIFF*, TABAC, LA POSTE, PRESSING")]
];

/** Où l'argent rendu est un remboursement, pas un revenu. */
const SPENDING = new Set<Category>(["Courses", "Restauration", "Transport", "Logement", "Abonnements", "Santé", "Achats", "Loisirs", "Frais bancaires"]);

/** Chez ces commerçants, de l'argent qui revient par carte est un remboursement. Vinted ou Leboncoin : une vente. */
const REFUNDS = new Set<Category>(["Courses", "Restauration", "Transport", "Abonnements", "Achats", "Loisirs"]);
const SALES = words("VINTED, LEBONCOIN, PAYPAL*");

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/** Le nom du commerçant, sans les mots de la banque, les dates ni les numéros : il sert de clé. */
export function merchant(label: string): string {
  const s = plain(label)
    .replace(/\b(PAIEMENT|ACHAT|CARTE|CB|PRLV|PRELEVEMENT|SEPA|VIR|VIREMENT|INST|FACTURE|REF|MANDAT)\b/g, " ")
    .replace(/\S*\d\S*/g, " ").replace(/[^A-Z&+. ]/g, " ").replace(/\s+/g, " ").trim();
  return s.split(" ").slice(0, 3).join(" ") || plain(label).trim();
}

/** Le libellé pour les règles : « BASIC-FIT » et « UBER   *EATS » s'y lisent comme deux mots. */
const readable = (label: string) => plain(label).replace(/[^A-Z0-9&+.]+/g, " ").trim();

/** Virements entre ses propres comptes : même montant, sens opposés, deux comptes, à trois jours près. */
export function internalTransfers(txs: Tx[]): Set<string> {
  const found = new Set<string>();
  const ins = txs.filter(t => t.amount > 0);
  for (const out of txs.filter(t => t.amount < 0)) {
    const pair = ins.find(i => !found.has(i.id) && i.account !== out.account && Math.abs(i.amount + out.amount) < 0.005
      && Math.abs(Date.parse(i.date) - Date.parse(out.date)) <= 3 * 864e5);
    if (pair) { found.add(out.id); found.add(pair.id); }
  }
  return found;
}

const rule = (text: string) => RULES.find(([, re]) => re.test(text))?.[0];

/** Argent reçu. L'employeur peut aussi être un magasin où l'on fait ses courses : par carte, c'est un remboursement. */
function credit(text: string, boss: RegExp | null): Category {
  const card = /\b(?:CARTE|CB)\b/.test(text);
  if (/SALAIRE|\bPAIE\b/.test(text) || (!card && boss?.test(text))) return "Salaire";
  const c = /\bVIR/.test(text) || SALES.test(text) ? undefined : rule(text);
  return c && REFUNDS.has(c) ? c : "Revenus";
}

export function categorize(txs: Tx[], overrides: Record<string, Category>, employer: string): Map<string, Category> {
  const internal = internalTransfers(txs);
  const name = readable(employer), boss = name ? words(name) : null;
  return new Map(txs.map(t => {
    const text = readable(t.label), own = overrides[merchant(t.label)];
    let c: Category;
    if (own) c = own;
    else if (internal.has(t.id)) c = "Virement interne";
    else if (t.amount > 0) c = credit(text, boss);
    else c = rule(text) ?? (/\bVIR/.test(text) ? "Virements" : "Autre");
    return [t.id, c];
  }));
}

export interface Month { month: string; income: number; expense: number; byCategory: Map<Category, number> }

/** Ce qu'une opération change au mois. L'épargne et les virements internes ne sont ni un revenu ni une dépense. */
function flow(t: Tx, c: Category): "in" | "out" | null {
  if (c === "Virement interne" || c === "Épargne") return null;
  return t.amount > 0 && !SPENDING.has(c) ? "in" : "out";
}

/** Dépenses cumulées jour après jour : la case 0 est le 1er du mois. */
export function cumulative(txs: Tx[], cats: Map<string, Category>, month: string): number[] {
  const days = new Array<number>(lengthOf(month)).fill(0);
  for (const t of txs) if (t.date.startsWith(month) && flow(t, cats.get(t.id)!) === "out") days[+t.date.slice(8, 10) - 1]! -= t.amount;
  let sum = 0;
  return days.map(d => sum += d);
}

/**
 * Mois complets auxquels comparer `month` : les trois précédents, sans le plus ancien de l'historique, que la banque a
 * sans doute tronqué. Moins de deux : pas d'habitude, donc rien à comparer.
 */
export function usualMonths(history: Month[], month: string): Month[] {
  const before = history.slice(0, -1).filter(m => m.month < month).slice(0, 3);
  return before.length < 2 ? [] : before;
}

/** Les mois, du plus récent au plus ancien. */
export function months(txs: Tx[], cats: Map<string, Category>): Month[] {
  const all = new Map<string, Month>();
  for (const t of txs) {
    const c = cats.get(t.id)!, way = flow(t, c);
    if (!way) continue;
    const key = t.date.slice(0, 7);
    const m = all.get(key) ?? { month: key, income: 0, expense: 0, byCategory: new Map() };
    all.set(key, m);
    if (way === "in") m.income += t.amount;
    else { m.expense -= t.amount; m.byCategory.set(c, (m.byCategory.get(c) ?? 0) - t.amount); }
  }
  return [...all.values()].sort((a, b) => b.month.localeCompare(a.month));
}

export interface Recurring {
  name: string; amount: number; last: string; count: number;
  /** Date prévue du prochain passage. */
  next: string;
}

const monthIndex = (ym: string) => +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1;
const monthName = (n: number) => `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, "0")}`;
const lengthOf = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();

/**
 * Prochain passage d'après les derniers. Un week-end ou un jour férié retarde un prélèvement, jamais l'inverse : le jour
 * prévu est le plus tôt des trois. Un loyer du 31 passé le 2 reste celui du mois d'avant.
 */
function nextDate(dates: string[]): string {
  const recent = dates.slice(-3), late = recent.some(d => +d.slice(8, 10) > 20);
  const seen = recent.map(d => {
    const n = +d.slice(8, 10), month = monthIndex(d);
    return late && n < 10 ? { month: month - 1, day: n + lengthOf(monthName(month - 1)) } : { month, day: n };
  });
  const month = monthName(seen.at(-1)!.month + 1);
  return `${month}-${String(Math.min(lengthOf(month), ...seen.map(s => s.day))).padStart(2, "0")}`;
}

/** Opérations d'un même commerçant rangées par montant proche : deux abonnements au même endroit restent deux. */
function byAmount(list: Tx[]): Tx[][] {
  const near: Tx[][] = [];
  for (const t of list) {
    const g = near.find(g => Math.abs(g.at(-1)!.amount - t.amount) <= Math.abs(t.amount) * 0.15);
    if (g) g.push(t); else near.push([t]);
  }
  // Beaucoup de montants : des achats, où un rythme mensuel serait un hasard.
  return near.length <= 3 ? near : [list];
}

/**
 * Dépenses qui reviennent tous les mois : au moins trois fois, à 25–35 jours d'écart, montants proches.
 * `savings` : avec les virements vers un livret, qui ne sont pas une dépense mais quittent le compte.
 */
export function recurring(txs: Tx[], cats: Map<string, Category>, today: string, savings = false): Recurring[] {
  const groups = new Map<string, Tx[]>();
  for (const t of txs) {
    if (t.amount >= 0 || ["Virement interne", "Retraits", ...savings ? [] : ["Épargne"]].includes(cats.get(t.id)!)) continue;
    const k = merchant(t.label);
    groups.set(k, [...groups.get(k) ?? [], t]);
  }
  const out: Recurring[] = [];
  for (const [name, all] of groups) for (const list of byAmount(all.sort((a, b) => a.date.localeCompare(b.date)))) {
    const last = list.at(-1)!;
    let count = 1;
    for (let i = list.length - 1; i > 0; i--) {
      const gap = (Date.parse(list[i]!.date) - Date.parse(list[i - 1]!.date)) / 864e5;
      if (gap < 25 || gap > 35 || Math.abs(list[i - 1]!.amount - last.amount) > Math.abs(last.amount) * 0.15) break;
      count++;
    }
    if (count >= 3 && Date.parse(today) - Date.parse(last.date) <= 45 * 864e5) out.push({ name, amount: -last.amount, last: last.date, count, next: nextDate(list.slice(-count).map(t => t.date)) });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

export interface Due { name: string; amount: number; date: string }

/**
 * Dépenses récurrentes encore à venir ce mois-ci, vues du jour où la banque a été lue. En retard de moins d'une semaine
 * (jours fériés, week-end), elles sont toujours attendues ; au-delà, l'abonnement est sans doute arrêté.
 */
export function due(fixed: Recurring[], read: string): Due[] {
  return fixed.map(({ name, amount, next }) => ({ name, amount, date: next }))
    .filter(d => d.date.slice(0, 7) <= read.slice(0, 7) && Date.parse(read) - Date.parse(d.date) < 7 * 864e5)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface Plan {
  remaining: number;
  /** La date voulue est passée sans que l'objectif soit atteint. */
  overdue: boolean;
  /** 0 sans date, ou si elle est passée. */
  monthsLeft: number;
  perMonth: number;
  /** Épargne moyenne des derniers mois complets ; null sans historique. */
  average: number | null;
  /** Mois d'arrivée à ce rythme ; null s'il n'y arrive pas. */
  reachedOn: string | null;
}

export function plan(goal: Goal, history: Month[], today: string): Plan {
  const now = today.slice(0, 7);
  const remaining = Math.max(0, goal.target - goal.saved);
  const overdue = !!goal.deadline && goal.deadline < today && remaining > 0;
  const monthsLeft = goal.deadline && !overdue ? Math.max(1, monthIndex(goal.deadline.slice(0, 7)) - monthIndex(now)) : 0;
  // Le mois en cours et le plus ancien (sans doute tronqué par la banque) ne comptent pas.
  const full = history.slice(0, -1).filter(m => m.month < now).slice(0, 3);
  const average = full.length ? full.reduce((s, m) => s + m.income - m.expense, 0) / full.length : null;
  const reachedOn = !remaining ? now : average !== null && average > 0 ? monthName(monthIndex(now) + Math.ceil(remaining / average)) : null;
  return { remaining, overdue, monthsLeft, perMonth: monthsLeft ? remaining / monthsLeft : 0, average, reachedOn };
}
