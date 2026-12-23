/**
 * Paramétrage du parcours SESI (master informatique, Sorbonne Université) : UE, compétences cherchées dans les annonces,
 * profil de l'étudiant et note d'adéquation expliquée. Source : page officielle du parcours (mise à jour 17/11/2024).
 */

import { perObject } from "./memo.ts";
import { contractOf, fold, isSenior, regionOf, type Offer } from "./offers.ts";

export type Track = "A" | "S" | "C";
export const TRACKS: Record<Track, string> = {
  A: "A · multi-cœurs, OS, applications",
  S: "S · systèmes électroniques, FPGA",
  C: "C · circuits hétérogènes"
};

export interface Ue { code: string; name: string; semester: "S1" | "S2" | "S3"; tracks: string }

const ue = (code: string, semester: Ue["semester"], tracks: string, name: string): Ue => ({ code, name, semester, tracks });

export const UES: Ue[] = [
  ue("ARCHI", "S1", "ASC", "Architecture des processeurs RISC"),
  ue("VLSI", "S1", "ASC", "Conception de circuits numériques"),
  ue("ESA", "S1", "SC", "Électronique des systèmes analogiques"),
  ue("MOBJ", "S1", "ASC", "Modélisation objet (C++) pour la conception de circuits"),
  ue("SIGNAL", "S1", "SC", "Traitement du signal"),
  ue("ARES", "S1", "A", "Architecture des réseaux"),
  ue("NOYAU", "S1", "A", "Noyaux des systèmes d'exploitation"),
  ue("PSCR", "S1", "A", "Programmation système concurrente et répartie"),
  ue("PPSE", "S2", "ASC", "Programmation parallèle des systèmes embarqués"),
  ue("MULTI", "S2", "AS", "Architecture des systèmes multiprocesseurs"),
  ue("FPGA", "S2", "ASC", "Systèmes programmables"),
  ue("IOC", "S2", "ASC", "Interface pour objets communicants"),
  ue("PSESI", "S2", "ASC", "Projet SESI"),
  ue("ECFA", "S2", "SC", "Circuits et fonctions analogiques"),
  ue("AR", "S2", "A", "Algorithmique répartie"),
  ue("COMNUM", "S2", "SC", "Communications numériques"),
  ue("PNL", "S2", "A", "Programmation noyau Linux"),
  ue("MASSOC", "S3", "ASC", "Modélisation et simulation des systèmes sur puce"),
  ue("COCAA", "S3", "C", "Circuits analogiques avancés"),
  ue("DSP", "S3", "ASC", "Communications sans fil, SDR"),
  ue("IMSE", "S3", "SC", "Interface matérielle : consommation, bruit, intégrité du signal"),
  ue("PACC", "S3", "ASC", "Parallélisme et accélérateurs"),
  ue("MOCCA", "S3", "SC", "Outils de conception de circuits numériques avancés"),
  ue("PBD-HLS", "S3", "AS", "Conception sur plateforme, synthèse de haut niveau"),
  ue("SMC", "S3", "AS", "Systèmes many-cores")
];

export interface Skill {
  label: string;
  /** Appliqué au texte sans accents ni majuscules. */
  re: RegExp;
  /** UE qui l'enseignent ; vide : hors programme. */
  ues: string[];
  /** Profils SESI que cette compétence caractérise. */
  tracks: string;
}

const skill = (label: string, re: RegExp, ues: string, tracks: string): Skill =>
  ({ label, re, ues: ues ? ues.split(" ") : [], tracks });

export const SKILLS: Skill[] = [
  skill("VHDL", /\bvhdl\b/, "VLSI FPGA MOCCA", "SC"),
  skill("Verilog / SystemVerilog", /verilog/, "", "SC"),
  skill("RTL / conception numérique", /\brtl\b|conception numerique|electronique numerique|digital design|logique programmable/, "VLSI FPGA MOCCA", "SC"),
  skill("FPGA", /\bfpga\b/, "FPGA PBD-HLS", "S"),
  skill("Vivado / Quartus", /vivado|quartus|vitis|xilinx|altera|\blattice\b|\blibero\b|microsemi|intel fpga|petalinux/, "FPGA PBD-HLS", "S"),
  skill("Vérification (simulation, UVM)", /\buvm\b|vunit|modelsim|questa|verification (fonctionnelle|fpga|materiel|numerique)|testbench/, "VLSI MASSOC", "SC"),
  skill("SystemC / modélisation", /systemc/, "MASSOC", "AS"),
  skill("HLS", /\bhls\b|high.level synthesis|synthese de haut niveau/, "PBD-HLS", "S"),
  skill("SoC", /\bsoc\b|\bsopc\b|system.on.(a.)?chip|systemes? sur puce/, "MASSOC PBD-HLS", "AS"),
  skill("ASIC / VLSI", /\basic\b|\bvlsi\b|microelectronique|circuits? integres?/, "VLSI MOCCA", "C"),
  // « cadence » est aussi un mot courant (« cadence de production ») ; « calibre » aussi. La CAO seule est souvent
  // mécanique (CATIA) : il faut la CAO électronique.
  skill("Outils Cadence / EDA", /\bcadence\b(?! (de |des |d'|elevee|soutenue|rapide|production))|virtuoso|innovus|genus|xcelium|\bincisive\b|mentor graphics|siemens eda|calibre (drc|lvs|pex)|\b(drc|lvs) calibre|design compiler|primetime|\bicc2\b|fusion compiler|\beda\b|\bcao (electronique|microelectronique|analogique|numerique|de circuits?)|placement.routage|synopsys/, "MOCCA COCAA", "C"),
  skill("AXI / bus sur puce", /\baxi\b|avalon|\bamba\b|network.on.chip|\bnoc\b/, "FPGA MULTI SMC", "AS"),
  skill("RISC-V / MIPS / ARM", /risc.?v|\bmips\b|\barm\b|cortex/, "ARCHI MULTI", "AS"),
  skill("Architecture processeur", /architectures? (de |des )?processeurs?|microarchitecture|pipeline processeur|memoires? caches?|\bcaches? (l1|l2|l3|coheren|memoire)|coherence de(s)? caches?|cache coherenc|hierarchie memoire|memory hierarchy/, "ARCHI MULTI SMC", "A"),
  skill("Assembleur", /assembleur|assembly language/, "ARCHI", "A"),
  skill("C / C++", /c\s*\/\s*c\+\+|c\+\+|(?:langages?|programming|programmation|en|du|embedded)\s+c\b(?![+#])|\bc\s*(?:,|\/|et|and|ou|or)\s*(?:python|c\+\+|rust|java|assembl|matlab)|(?:python|rust|assembleur|assembly)\s*(?:,|\/|et|and|ou|or)\s*c\b(?![+#])|\bc embarque|\bansi c\b/, "MOBJ PSCR NOYAU", "A"),
  skill("Python", /\bpython\b/, "", ""),
  skill("Scripts (TCL, shell, Makefile)", /\btcl\b|\bbash\b|makefile|script shell/, "", ""),
  // « environnement Linux » d'un poste EDA n'est pas du Linux embarqué : il faut un contexte embarqué.
  skill("Linux embarqué", /yocto|buildroot|petalinux|linux embarque|embedded linux|linux (embarque|embedded)|\blinux\b(?=.{0,60}(embarque|embedded|cible|carte|\barm\b|\bbsp\b))/, "IOC NOYAU PNL", "AS"),
  skill("Noyau Linux / drivers", /(noyau|kernel) linux|linux (noyau|kernel)|\bdrivers? (linux|noyau|kernel|de peripherique|peripherique|bas niveau)|(device|linux|kernel|peripheral|low.level|bas niveau) drivers?|\bpilotes? (de peripherique|linux|materiel|bas niveau|noyau)|developpement de pilotes|\bbsp\b|device.?tree|modules? noyau/, "PNL IOC NOYAU", "A"),
  skill("Temps réel / RTOS", /temps.reel|real.time|\brtos\b|freertos|zephyr|vxworks/, "PSCR NOYAU", "A"),
  skill("Bare metal / microcontrôleur", /bare.?metal|microcontroleur|stm32|\bmcu\b|esp32|firmware/, "IOC ARCHI", "AS"),
  skill("Protocoles série (SPI, I2C, UART, CAN)", /\bspi\b|\bi2c\b|\buart\b|\bcan(open| fd)?\b(?=.{0,20}(bus|spi|i2c|lin\b|uart))|\bbus can\b/, "IOC FPGA", "S"),
  skill("Interfaces matérielles (PCIe, USB, DMA, JTAG)", /\bpcie\b|pci express|\busb\b|\bdma\b|\bjtag\b|\bddr[2-5]?\b|\bmipi\b|\bserdes\b/, "IOC FPGA IMSE", "S"),
  skill("Threads / programmation concurrente", /multi.?thread|\bthreads?\b|\bposix\b|programmation concurrente/, "PSCR", "A"),
  skill("Parallélisme, GPU, SIMD", /programmation parallele|calcul parallele|architectures? paralleles?|parallelisme|parallelism|parallel (computing|programming)|\bgpu|\bsimd\b|cuda|opencl|openmp|\bmpi\b|\bhpc\b|\bnpu\b/, "PPSE PACC", "A"),
  skill("IA embarquée", /ia embarquee|edge ai|tensorflow|reseaux? de neurones|inference/, "PPSE PACC", "A"),
  skill("Réseaux (TCP/IP, Ethernet)", /tcp.?ip|\bethernet\b|reseaux? ip/, "ARES", "A"),
  skill("Traitement du signal", /traitement (du |de |des )?(signal|signaux|image)|signal processing|\bdsp\b|matlab|simulink/, "SIGNAL DSP", "SC"),
  // « Telecom » seul est un secteur client (« Telecom, Médias & Énergie ») : il faut la radio ou la couche physique.
  skill("Radio / communications numériques", /radiofrequence|hyperfrequence|micro.?ondes|\brf\b|\bsdr\b|communications? numeriques?|telecommunications? (spatiales?|radio|numeriques?|par satellite)|\bmodem\b|couche physique|physical layer/, "COMNUM DSP COCAA", "C"),
  skill("Électronique analogique", /analogique|\banalog\b|\bpll\b|\badc\b|\bdac\b|spice|amplificateur/, "ESA ECFA COCAA", "C"),
  skill("Carte, PCB, CEM", /\bpcb\b|kicad|altium|orcad|routage de carte|conception de cartes?|\bcem\b|integrite du signal/, "IMSE", "SC"),
  skill("Électronique de puissance", /electronique de puissance|convertisseurs? dc|alimentations? a decoupage/, "ECFA", "C"),
  skill("Cybersécurité matérielle", /securite materielle|hardware security|secure boot|cryptograph|trustzone|root of trust|side.channel|canaux? (auxiliaires|caches)|\bhsm\b|secure element|element securise/, "DSP PNL", "A"),
  skill("Git / CI", /\bgit\b|gitlab|jenkins|integration continue/, "MOBJ PSESI", "")
];

/** Cœur de cible : ce que l'on cherche d'abord. */
export type Focus = "circuits" | "embarque" | "tout";
export const FOCUS_LABEL: Record<Focus, string> = { circuits: "Circuits, FPGA, SoC", embarque: "Logiciel embarqué", tout: "Les deux à égalité" };

/** Compétences propres à la conception de circuits : elles définissent l'axe d'une offre et pèsent le plus. */
const CHIP = new Set(["VHDL", "Verilog / SystemVerilog", "RTL / conception numérique", "FPGA", "Vivado / Quartus", "Vérification (simulation, UVM)",
  "SystemC / modélisation", "HLS", "SoC", "ASIC / VLSI", "Outils Cadence / EDA", "AXI / bus sur puce", "Architecture processeur", "Électronique analogique"]);
/** Électronique hors conception numérique : proche des circuits, moins pénalisée qu'une offre logicielle. */
const ELECTRONICS = new Set(["Électronique analogique", "Radio / communications numériques", "Carte, PCB, CEM", "Traitement du signal",
  "Électronique de puissance", "Interfaces matérielles (PCIe, USB, DMA, JTAG)", "Protocoles série (SPI, I2C, UART, CAN)"]);
const SOFTWARE = new Set(["C / C++", "Python", "Scripts (TCL, shell, Makefile)", "Linux embarqué", "Noyau Linux / drivers", "Temps réel / RTOS",
  "Threads / programmation concurrente", "Réseaux (TCP/IP, Ethernet)", "Git / CI"]);

export type Axis = "Circuits · FPGA · SoC" | "Logiciel embarqué" | "Électronique, signal, autre";

/** Axe d'une offre : une compétence circuits dans l'intitulé, ou au moins deux dans le texte, sans que le logiciel domine. */
export function axisOf(o: Offer, skills = skillsOf(o)): Axis {
  const title = fold(o.title);
  const chip = skills.filter(s => CHIP.has(s.label)), soft = skills.filter(s => SOFTWARE.has(s.label));
  if (chip.some(s => s.re.test(title)) || (chip.length >= 2 && chip.length >= soft.length - 1)) return "Circuits · FPGA · SoC";
  if (soft.length || /logiciel|software|firmware/.test(title)) return "Logiciel embarqué";
  return "Électronique, signal, autre";
}

export interface Profile {
  focus: Focus;
  ues: string[];
  /** Compétences acquises hors UE (libellés de SKILLS). */
  skills: string[];
  regions: string[];
  /** Contrats cherchés. */
  contracts: string[];
  /** Pour signer les brouillons de candidature : « Prénom Nom », disponibilité (« mars 2027 · 6 mois »). */
  name: string;
  available: string;
  /** Liens ajoutés sous la signature (GitHub, LinkedIn, portfolio). */
  links: string;
  /** Projet phare cité dans les messages, selon l'axe de l'offre. */
  projects: { circuits: string; embarque: string };
}

/**
 * Compétences transverses qu'aucune UE n'enseigne en titre mais qu'un sortant de SESI pratique : sans elles, presque
 * toutes les offres FPGA ou ASIC les affichent « manquantes ».
 */
export const BASE_SKILLS = ["Python", "Git / CI", "Verilog / SystemVerilog", "Scripts (TCL, shell, Makefile)"];

/** Sortant du master, côté matériel : UE des profils S et C, plus NOYAU. */
export const defaultProfile = (): Profile => ({
  focus: "circuits",
  ues: UES.filter(u => /[SC]/.test(u.tracks) || u.code === "NOYAU").map(u => u.code),
  skills: [...BASE_SKILLS], regions: [], contracts: ["Stage", "CDI"], name: "", available: "", links: "", projects: { circuits: "", embarque: "" }
});

/** Niveau d'expérience accepté par le filtre de la liste. */
export const LEVELS = [["0", "Jeune diplômé (0-1 an)"], ["2", "Jusqu'à 2 ans"], ["3", "Jusqu'à 3 ans"], ["tout", "Tout niveau"]] as const;
export type Level = (typeof LEVELS)[number][0];

/**
 * Offre à la portée du niveau choisi. Un stage l'est toujours ; un intitulé senior ne l'est jamais (sauf « tout ») ;
 * une annonce qui accepte les débutants l'est quel que soit le nombre d'années cité ; sans nombre : oui.
 */
export function levelOk(o: Offer, years: number | null, level: Level): boolean {
  if (level === "tout" || contractOf(o) === "Stage") return true;
  if (isSenior(o)) return false;
  if (openToJuniors(o)) return true;
  return (years ?? 0) <= (level === "0" ? 1 : Number(level));
}

export const uesOfTrack = (t: Track): string[] => UES.filter(u => u.tracks.includes(t)).map(u => u.code);

export function mySkills(p: Profile): Set<string> {
  return new Set([...p.skills, ...SKILLS.filter(s => s.ues.some(u => p.ues.includes(u))).map(s => s.label)]);
}

/** Titre de section qui ouvre la présentation de l'entreprise (« About Thales », « Qui sommes-nous ? »…). */
const ABOUT = /^(a propos|about( us| the company| [a-z0-9&.' -]{1,40})?|who we are|qui sommes.nous|notre (groupe|entreprise|societe)|l'entreprise|nous sommes|our company|company (description|overview)|entite de rattachement|presentation (de l'entreprise|du groupe|de la societe))\s*[:?!.]?$/;
/** Titre de section qui revient au poste. */
const JOB = /^(missions?|vos missions|your mission|le poste|description (du poste|de l'offre)|job description|the role|your role|role|responsabilit|responsibilit|tasks|profil|your profile|profile|qualifications|requirements|what you|ce que (vous|tu)|competences|skills|sujet|description de l'unite|intitule|domaine|contrat|we are looking|nous recherchons)/;

/**
 * Texte de l'annonce sans la présentation de l'entreprise, qui fausse compétences et expérience (« 30 ans
 * d'expertise », « leader de la cybersécurité »). Une section commence à un titre court ; la présentation va jusqu'au
 * titre suivant qui parle du poste.
 */
export function jobText(description: string): string {
  const lines = description.replace(/\r/g, "").split("\n"), kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const head = fold(line).replace(/’/g, "'").replace(/^[#*•\s]+|[*\s]+$/g, "");
    if (head.length < 70 && ABOUT.test(head)) { skipping = true; continue; }
    if (skipping && head.length < 70 && JOB.test(head)) skipping = false;
    if (!skipping) kept.push(line);
  }
  // Rien ne reste (titre « About » mal reconnu) : on garde tout plutôt que rien.
  return kept.join("\n").trim() ? kept.join("\n") : description;
}

const READ = ["title", "description"] as const;
const textOf = perObject<Offer, string>(READ, o => fold(`${o.title}\n${jobText(o.description)}`).replace(/’/g, "'"));

/** Ligne qui présente une compétence comme un bonus, pas une exigence. */
const BONUS = /apprecie|souhaite|un plus|serait un (plus|atout)|est un (plus|atout)|atout|ideal(ement)?|idealement|nice to have|is a plus|would be a plus|bonus|optional|optionnel|preferred|preferably|de preference|appreciated/;

/** Compétences citées seulement comme « un plus » : elles pèsent moitié moins et ne manquent pas vraiment. */
export const bonusSkills = perObject<Offer, Set<string>>(READ, o => {
  const lines = textOf(o).split("\n");
  return new Set(skillsOf(o).filter(s => {
    const where = lines.filter(l => s.re.test(l));
    return where.length > 0 && where.every(l => BONUS.test(l));
  }).map(s => s.label));
});

export const CYBER_SOC = /\bsiem\b|splunk|qradar|analystes? (cyber.?)?soc\b|\bsoc analyst|security operations|\bsoc (n|niveau )[123]\b/;
export const skillsOf = perObject<Offer, Skill[]>(READ, o => {
  const text = textOf(o);
  // « SOC » désigne aussi un centre de cybersécurité : là, seul « system on chip » écrit en toutes lettres compte.
  const cyber = CYBER_SOC.test(text) && !/system.on.(a.)?chip|systemes? sur puce/.test(text);
  return SKILLS.filter(s => s.re.test(text) && !(cyber && s.label === "SoC"));
});

/** Profils SESI auxquels l'offre correspond : au moins deux compétences caractéristiques, ou une sans texte d'annonce. */
export function tracksOf(o: Offer, skills = skillsOf(o)): Track[] {
  const need = o.description ? 2 : 1;
  return (["A", "S", "C"] as Track[]).filter(t => skills.filter(s => s.tracks.includes(t)).length >= need);
}

/** L'annonce dit elle-même qu'un débutant convient. */
const OPEN_TO_JUNIORS = /jeunes? diplome|debutants? (accepte|bienvenu|acceptee)|premiere experience|sortie? d'ecole|new grad|recent graduate|graduate program|entry.level|\bjunior\b|0 a 2 ans|0.2 ans|0.2 years/;

export const openToJuniors = perObject<Offer, boolean>(READ, o => OPEN_TO_JUNIORS.test(textOf(o)));

/**
 * Années d'expérience demandées (la plus petite borne annoncée), ou null. Toutes les mentions sont lues : « 20 ans
 * d'expertise du groupe… 2 ans d'expérience requis » donne 2. Au-delà de 10 : l'âge de l'entreprise, pas une exigence.
 */
export const experienceYears = perObject<Offer, number | null>(READ, o => {
  const text = textOf(o);
  const patterns = [
    /(\d{1,2})\s*(?:\+|(?:a|-|à|to)\s*\d{1,2})?\s*(?:ans|annees|years?)\s*(?:ou plus\s*|or more\s*)?(?:minimum\s*)?(?:d'|de |of )?(?:\w+ )?(?:experience|exp\b)/g,
    /(?:experience|exp\.)\s*(?:\w+\s*){0,4}?(?:de |d'|of )?(?:au moins |minimum |at least |min\.? )?(\d{1,2})\s*(?:\+|(?:a|-|to)\s*\d{1,2})?\s*(?:ans|annees|years?)/g,
    /(?:au moins|minimum|at least|min\.?)\s*(\d{1,2})\s*(?:ans|annees|years?)/g
  ];
  const found = patterns.flatMap(re => [...text.matchAll(re)].map(m => Number(m[1]))).filter(n => n <= 10);
  return found.length ? Math.min(...found) : null;
});

export const juniorOk = (o: Offer): boolean =>
  contractOf(o) === "Stage" || openToJuniors(o) || (!isSenior(o) && (experienceYears(o) ?? 0) < 3);

export interface Match {
  score: number;
  have: Skill[];
  missing: Skill[];
  /** Libellés des compétences citées seulement comme « un plus ». */
  bonus: Set<string>;
  /** Pas de texte d'annonce : la note ne repose que sur le titre. */
  guess: boolean;
  tracks: Track[];
  axis: Axis;
  years: number | null;
  junior: boolean;
}

/** Note maximale d'une offre sans texte : quelques mots du titre ne suffisent pas à la placer en tête. */
const GUESS_CAP = 60;
/** Poids « a priori » de la part des compétences : peu de compétences reconnues, part tirée vers 1/2. */
const PRIOR = 1.5;

/**
 * Note sur 100 : part des compétences demandées que j'ai (50, lissée quand l'annonce en cite peu), poids des
 * compétences communes (30), contrat cherché (10), région (10 ; aucune cochée : mobile partout, toutes se valent). Les
 * compétences de l'axe visé pèsent 1, les autres moins, celles « un plus » moitié moins. Hors axe ou hors de portée
 * d'un junior : note réduite. Sans texte d'annonce : plafonnée.
 */
export function matchOffer(o: Offer, p: Profile, mine = mySkills(p)): Match {
  const wanted = skillsOf(o);
  const bonus = bonusSkills(o);
  const have = wanted.filter(s => mine.has(s.label)), missing = wanted.filter(s => !mine.has(s.label));
  const junior = juniorOk(o);
  const weight = (s: Skill): number => (bonus.has(s.label) ? 0.5 : 1) * (p.focus === "tout" ? 1
    : CHIP.has(s.label) ? (p.focus === "circuits" ? 1 : 0.35)
    : SOFTWARE.has(s.label) ? (p.focus === "embarque" ? 1 : 0.35)
    : ELECTRONICS.has(s.label) ? (p.focus === "circuits" ? 0.8 : 0.5) : 0.6);
  const sum = (list: Skill[]) => list.reduce((n, s) => n + weight(s), 0);
  const axis = axisOf(o, wanted);
  const share = wanted.length ? (sum(have) + PRIOR / 2) / (sum(wanted) + PRIOR) : 0;
  let score = 50 * share + 30 * Math.min(sum(have), 4) / 4
    + (p.contracts.includes(contractOf(o)) ? 10 : 0) + (!p.regions.length || p.regions.includes(regionOf(o.location)) ? 10 : 0);
  // L'électronique (analogique, RF, carte, signal) est voisine des circuits : pénalité légère seulement.
  const near = axis === "Électronique, signal, autre";
  if (p.focus === "circuits" && axis !== "Circuits · FPGA · SoC") score *= near ? 0.85 : 0.55;
  if (p.focus === "embarque" && axis !== "Logiciel embarqué") score *= near ? 0.7 : 0.55;
  if (!junior) score *= 0.4;
  const guess = !o.description.trim();
  if (guess) {
    // Sans texte, on ne sait pas ce qui manque : part neutre (25), plus 5 par compétence du titre que j'ai, plus
    // contrat et région. Un stage sans mot technique dans son titre n'est plus relégué derrière les CDI.
    const fit = (p.contracts.includes(contractOf(o)) ? 10 : 0) + (!p.regions.length || p.regions.includes(regionOf(o.location)) ? 10 : 0);
    score = 25 + Math.min(sum(have), 3) * 5 + fit;
    if (!junior) score *= 0.4;
    score = Math.min(score, GUESS_CAP);
  }
  return { score: Math.round(score), have, missing, bonus, guess, tracks: tracksOf(o, wanted), axis, years: experienceYears(o), junior };
}

export type Lang = "fr" | "en";

/** Langue de l'annonce : comptage de mots outils anglais et français. */
export function langOf(o: Offer): Lang {
  const words = fold(`${o.title} ${o.description}`).split(/[^a-z']+/);
  const count = (list: Set<string>) => words.filter(w => list.has(w)).length;
  return count(new Set(["the", "and", "you", "with", "our", "will", "your", "for", "are", "we"]))
    > count(new Set(["le", "la", "les", "et", "vous", "avec", "nous", "des", "pour", "une"])) ? "en" : "fr";
}

/** Noms anglais des UE, pour le brouillon en anglais. */
const UE_EN: Record<string, string> = {
  ARCHI: "RISC processor architecture", VLSI: "digital circuit design", ESA: "analog electronics", MOBJ: "C++ modelling for circuit design",
  SIGNAL: "signal processing", ARES: "computer networks", NOYAU: "operating system kernels", PSCR: "concurrent and distributed programming",
  PPSE: "parallel programming for embedded systems", MULTI: "multiprocessor architectures", FPGA: "programmable systems (FPGA)",
  IOC: "interfaces for connected objects", PSESI: "SESI project", ECFA: "analog circuits", AR: "distributed algorithms", COMNUM: "digital communications",
  PNL: "Linux kernel programming", MASSOC: "SoC modelling and simulation", COCAA: "advanced analog circuits", DSP: "wireless communications, SDR",
  IMSE: "hardware interfaces: power, noise, signal integrity", PACC: "parallelism and accelerators", MOCCA: "advanced digital design tools",
  "PBD-HLS": "platform-based design, high-level synthesis", SMC: "many-core systems"
};

/** Brouillon de message à copier puis compléter, en français ou en anglais : rien n'est envoyé. */
export function draftMessage(o: Offer, m: Match, p: Profile, lang: Lang = langOf(o)): string {
  const ues = UES.filter(u => p.ues.includes(u.code) && m.have.some(s => s.ues.includes(u.code))).slice(0, 4);
  const stage = contractOf(o) === "Stage";
  const skills = m.have.filter(s => !m.bonus.has(s.label)).concat(m.have.filter(s => m.bonus.has(s.label))).slice(0, 5).map(s => s.label);
  const name = p.name.trim() || (lang === "en" ? "[First name Last name]" : "[Prénom Nom]");
  const when = p.available.trim();
  const project = projectFor(m, p);
  const lines = lang === "en" ? [
    "Dear Hiring Team,",
    "",
    `I am applying for the ${stage ? "internship" : "position"} "${o.title}"${o.company ? ` at ${o.company}` : ""}.`,
    `${stage ? "I am a student in" : "I hold"} the Computer Science master's degree, SESI track (Electronic and Computer Systems), at Sorbonne University,`
      + (ues.length ? ` where I took courses in ${ues.map(u => UE_EN[u.code] ?? u.name).join(", ")}.` : " and I would like to put my training to work on this topic."),
    skills.length ? `This matches what you are looking for: ${skills.join(", ")}.` : "",
    project || "[A concrete project in two sentences, related to the position.]",
    `I am available ${when ? `from ${when}` : stage ? "for an internship starting [month]" : "from [date]"}. Please find my resume attached; I would be glad to discuss it with you.`,
    "",
    "Best regards,",
    name,
    ...p.links.trim() ? [p.links.trim()] : []
  ] : [
    "Bonjour,",
    "",
    `Je vous propose ma candidature ${stage ? "au stage" : "au poste"} « ${o.title} »${o.company ? ` chez ${o.company}` : ""}.`,
    `${stage ? "Étudiant(e) en" : "Diplômé(e) du"} master informatique, parcours SESI (Systèmes Électroniques et Systèmes Informatiques) à Sorbonne Université,`
      + (ues.length ? ` j'ai notamment suivi : ${ues.map(u => u.name.toLowerCase()).join(", ")}.` : " je souhaite mettre ma formation au service de ce sujet."),
    skills.length ? `Cela correspond à ce que vous demandez : ${skills.join(", ")}.` : "",
    project || "[Un projet concret en deux phrases, en lien avec l'annonce.]",
    `Je suis disponible ${when ? `à partir de ${when}` : stage ? "pour un stage à partir de [mois]" : "à partir de [date]"}. Je joins mon CV et serais ravi(e) d'en échanger.`,
    "",
    "Cordialement,",
    name,
    ...p.links.trim() ? [p.links.trim()] : []
  ];
  return lines.filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}

/** Projet phare à citer : celui de l'axe de l'offre, sinon l'autre. */
function projectFor(m: Match, p: Profile): string {
  const chip = m.axis === "Circuits · FPGA · SoC" || (m.axis !== "Logiciel embarqué" && p.focus !== "embarque");
  const [first, second] = chip ? [p.projects.circuits, p.projects.embarque] : [p.projects.embarque, p.projects.circuits];
  return (first.trim() || second.trim());
}

/** Message de relance courtois, rappelant le poste et la date d'envoi. Rien n'est envoyé. */
export function followUpMessage(o: Offer, p: Profile, lang: Lang = langOf(o)): string {
  const name = p.name.trim() || (lang === "en" ? "[First name Last name]" : "[Prénom Nom]");
  const sent = o.appliedOn ? new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(o.appliedOn)) : "";
  const stage = contractOf(o) === "Stage";
  const lines = lang === "en" ? [
    "Dear Hiring Team,",
    "",
    `I applied${sent ? ` on ${sent}` : ""} for the ${stage ? "internship" : "position"} "${o.title}"${o.company ? ` at ${o.company}` : ""}, and I would like to know where my application stands.`,
    "I am still very interested in this opportunity and remain available for an interview at your convenience.",
    "",
    "Best regards,",
    name
  ] : [
    "Bonjour,",
    "",
    `Je me permets de revenir vers vous au sujet de ma candidature ${stage ? "au stage" : "au poste"} « ${o.title} »${o.company ? ` chez ${o.company}` : ""}${sent ? `, envoyée le ${sent}` : ""}.`,
    "Ce poste m'intéresse toujours beaucoup et je reste disponible pour un entretien à votre convenance.",
    "",
    "Cordialement,",
    name
  ];
  return lines.join("\n");
}
