/**
 * Paramétrage du parcours SESI (master informatique, Sorbonne Université) : UE, compétences cherchées dans les annonces,
 * profil de l'étudiant et note d'adéquation expliquée. Source : page officielle du parcours (mise à jour 17/11/2024).
 */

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
  skill("Vivado / Quartus", /vivado|quartus|vitis/, "FPGA PBD-HLS", "S"),
  skill("Vérification (simulation, UVM)", /\buvm\b|vunit|modelsim|questa|verification (fonctionnelle|fpga|materiel|numerique)|testbench/, "VLSI MASSOC", "SC"),
  skill("SystemC / modélisation", /systemc/, "MASSOC", "AS"),
  skill("HLS", /\bhls\b|high.level synthesis|synthese de haut niveau/, "PBD-HLS", "S"),
  skill("SoC", /\bsoc\b|\bsopc\b|system.on.(a.)?chip|systemes? sur puce/, "MASSOC PBD-HLS", "AS"),
  skill("ASIC / VLSI", /\basic\b|\bvlsi\b|microelectronique|circuits? integres?/, "VLSI MOCCA", "C"),
  skill("Outils Cadence / EDA", /cadence (virtuoso|innovus|genus)|virtuoso|\beda\b|\bcao\b|placement.routage|synopsys/, "MOCCA COCAA", "C"),
  skill("AXI / bus sur puce", /\baxi\b|avalon|\bamba\b|network.on.chip|\bnoc\b/, "FPGA MULTI SMC", "AS"),
  skill("RISC-V / MIPS / ARM", /risc.?v|\bmips\b|\barm\b|cortex/, "ARCHI MULTI", "AS"),
  skill("Architecture processeur", /architectures? (de |des )?processeurs?|microarchitecture|pipeline processeur|\bcaches?\b/, "ARCHI MULTI SMC", "A"),
  skill("Assembleur", /assembleur|assembly language/, "ARCHI", "A"),
  skill("C / C++", /c\s*\/\s*c\+\+|c\+\+|langage c\b(?!\+)|\ben c\b(?!\+)|\bc embarque/, "MOBJ PSCR NOYAU", "A"),
  skill("Python", /\bpython\b/, "", ""),
  skill("Scripts (TCL, shell, Makefile)", /\btcl\b|\bbash\b|makefile|script shell/, "", ""),
  skill("Linux embarqué", /linux|yocto|buildroot|petalinux/, "IOC NOYAU PNL", "AS"),
  skill("Noyau Linux / drivers", /(noyau|kernel) linux|linux (noyau|kernel)|\bdrivers?\b|\bbsp\b|device.?tree|modules? noyau/, "PNL IOC NOYAU", "A"),
  skill("Temps réel / RTOS", /temps.reel|real.time|\brtos\b|freertos|zephyr|vxworks/, "PSCR NOYAU", "A"),
  skill("Bare metal / microcontrôleur", /bare.?metal|microcontroleur|stm32|\bmcu\b|esp32|firmware/, "IOC ARCHI", "AS"),
  skill("Protocoles série (SPI, I2C, UART, CAN)", /\bspi\b|\bi2c\b|\buart\b|\bcan(open| fd)?\b(?=.{0,20}(bus|spi|i2c|lin\b|uart))|\bbus can\b/, "IOC FPGA", "S"),
  skill("Threads / programmation concurrente", /multi.?thread|\bthreads?\b|\bposix\b|programmation concurrente/, "PSCR", "A"),
  skill("Parallélisme, GPU, SIMD", /parallel|\bgpu|\bsimd\b|cuda|opencl|openmp|\bmpi\b|\bhpc\b|\bnpu\b/, "PPSE PACC", "A"),
  skill("IA embarquée", /ia embarquee|edge ai|tensorflow|reseaux? de neurones|inference/, "PPSE PACC", "A"),
  skill("Réseaux (TCP/IP, Ethernet)", /tcp.?ip|\bethernet\b|reseaux? ip/, "ARES", "A"),
  skill("Traitement du signal", /traitement (du |de |des )?(signal|signaux|image)|signal processing|\bdsp\b|matlab|simulink/, "SIGNAL DSP", "SC"),
  skill("Radio / communications numériques", /radiofrequence|hyperfrequence|\brf\b|\bsdr\b|communications? numeriques?|telecom/, "COMNUM DSP COCAA", "C"),
  skill("Électronique analogique", /analogique|\banalog\b|\bpll\b|\badc\b|\bdac\b|spice|amplificateur/, "ESA ECFA COCAA", "C"),
  skill("Carte, PCB, CEM", /\bpcb\b|kicad|altium|orcad|routage de carte|conception de cartes?|\bcem\b|integrite du signal/, "IMSE", "SC"),
  skill("Électronique de puissance", /electronique de puissance|convertisseurs? dc|alimentations? a decoupage/, "ECFA", "C"),
  skill("Cybersécurité matérielle", /cybersecurite|secure boot|cryptograph|trustzone|root of trust/, "DSP PNL", "A"),
  skill("Git / CI", /\bgit\b|gitlab|jenkins|integration continue/, "MOBJ PSESI", "")
];

/** Cœur de cible : ce que l'on cherche d'abord. */
export type Focus = "circuits" | "embarque" | "tout";
export const FOCUS_LABEL: Record<Focus, string> = { circuits: "Circuits, FPGA, SoC", embarque: "Logiciel embarqué", tout: "Les deux à égalité" };

/** Compétences propres à la conception de circuits : elles définissent l'axe d'une offre et pèsent le plus. */
const CHIP = new Set(["VHDL", "Verilog / SystemVerilog", "RTL / conception numérique", "FPGA", "Vivado / Quartus", "Vérification (simulation, UVM)",
  "SystemC / modélisation", "HLS", "SoC", "ASIC / VLSI", "Outils Cadence / EDA", "AXI / bus sur puce", "Architecture processeur", "Électronique analogique"]);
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
}

/** Sortant du master, côté matériel : UE des profils S et C, plus NOYAU. */
export const defaultProfile = (): Profile => ({
  focus: "circuits",
  ues: UES.filter(u => /[SC]/.test(u.tracks) || u.code === "NOYAU").map(u => u.code),
  skills: [], regions: [], contracts: ["Stage", "CDI"]
});

export const uesOfTrack = (t: Track): string[] => UES.filter(u => u.tracks.includes(t)).map(u => u.code);

export function mySkills(p: Profile): Set<string> {
  return new Set([...p.skills, ...SKILLS.filter(s => s.ues.some(u => p.ues.includes(u))).map(s => s.label)]);
}

const textOf = (o: Offer): string => fold(`${o.title}\n${o.description}`).replace(/’/g, "'");

export const CYBER_SOC = /\bsiem\b|splunk|qradar|analystes? (cyber.?)?soc\b|\bsoc analyst|security operations|\bsoc (n|niveau )[123]\b/;
export const skillsOf = (o: Offer): Skill[] => {
  const text = textOf(o);
  // « SOC » désigne aussi un centre de cybersécurité : là, seul « system on chip » écrit en toutes lettres compte.
  const cyber = CYBER_SOC.test(text) && !/system.on.(a.)?chip|systemes? sur puce/.test(text);
  return SKILLS.filter(s => s.re.test(text) && !(cyber && s.label === "SoC"));
};

/** Profils SESI auxquels l'offre correspond : au moins deux compétences caractéristiques, ou une sans texte d'annonce. */
export function tracksOf(o: Offer, skills = skillsOf(o)): Track[] {
  const need = o.description ? 2 : 1;
  return (["A", "S", "C"] as Track[]).filter(t => skills.filter(s => s.tracks.includes(t)).length >= need);
}

/** Années d'expérience demandées (la plus petite borne annoncée), ou null. */
export function experienceYears(o: Offer): number | null {
  const text = textOf(o);
  const patterns = [
    /(\d{1,2})\s*(?:\+|(?:a|-|à)\s*\d{1,2})?\s*(?:ans|annees|years)\s*(?:ou plus\s*)?(?:minimum\s*)?(?:d'|de |of )?(?:\w+ )?experience/,
    /experience\s*(?:\w+\s*){0,4}?(?:de |d'|of )?(?:au moins |minimum |at least )?(\d{1,2})\s*(?:\+|(?:a|-)\s*\d{1,2})?\s*(?:ans|annees|years)/
  ];
  for (const re of patterns) {
    const n = Number(re.exec(text)?.[1] ?? NaN);
    // Au-delà de 10 : c'est l'âge de l'entreprise, pas une exigence.
    if (n <= 10) return n;
  }
  return null;
}

export const juniorOk = (o: Offer): boolean =>
  contractOf(o) === "Stage" || (!isSenior(o) && (experienceYears(o) ?? 0) < 3);

export interface Match {
  score: number;
  have: Skill[];
  missing: Skill[];
  tracks: Track[];
  axis: Axis;
  years: number | null;
  junior: boolean;
}

/**
 * Note sur 100 : part des compétences demandées que j'ai (50), poids des compétences communes (30), contrat cherché (10),
 * région (10 ; aucune cochée : mobile partout, toutes se valent). Les compétences de l'axe visé pèsent 1, les autres moins. Hors axe ou hors de portée d'un
 * junior : note réduite.
 */
export function matchOffer(o: Offer, p: Profile, mine = mySkills(p)): Match {
  const wanted = skillsOf(o);
  const have = wanted.filter(s => mine.has(s.label)), missing = wanted.filter(s => !mine.has(s.label));
  const junior = juniorOk(o);
  const weight = (s: Skill): number => p.focus === "tout" ? 1
    : CHIP.has(s.label) ? (p.focus === "circuits" ? 1 : 0.35)
    : SOFTWARE.has(s.label) ? (p.focus === "embarque" ? 1 : 0.35) : 0.6;
  const sum = (list: Skill[]) => list.reduce((n, s) => n + weight(s), 0);
  const axis = axisOf(o, wanted);
  let score = (wanted.length ? 50 * sum(have) / sum(wanted) : 0) + 30 * Math.min(sum(have), 4) / 4
    + (p.contracts.includes(contractOf(o)) ? 10 : 0) + (!p.regions.length || p.regions.includes(regionOf(o.location)) ? 10 : 0);
  const aimed = p.focus === "circuits" ? "Circuits · FPGA · SoC" : p.focus === "embarque" ? "Logiciel embarqué" : axis;
  if (axis !== aimed) score *= 0.55;
  if (!junior) score *= 0.4;
  return { score: Math.round(score), have, missing, tracks: tracksOf(o, wanted), axis, years: experienceYears(o), junior };
}

/** Brouillon de message à copier puis compléter : rien n'est envoyé. */
export function draftMessage(o: Offer, m: Match, p: Profile): string {
  const ues = UES.filter(u => p.ues.includes(u.code) && m.have.some(s => s.ues.includes(u.code))).slice(0, 4);
  const stage = contractOf(o) === "Stage";
  return [
    "Bonjour,",
    "",
    `Je vous propose ma candidature ${stage ? "au stage" : "au poste"} « ${o.title} »${o.company ? ` chez ${o.company}` : ""}.`,
    `${stage ? "Étudiant(e) en" : "Diplômé(e) du"} master informatique, parcours SESI (Systèmes Électroniques et Systèmes Informatiques) à Sorbonne Université,`
      + (ues.length ? ` j'ai notamment suivi : ${ues.map(u => u.name.toLowerCase()).join(", ")}.` : " je souhaite mettre ma formation au service de ce sujet."),
    m.have.length ? `Cela correspond à ce que vous demandez : ${m.have.slice(0, 5).map(s => s.label).join(", ")}.` : "",
    "[Un projet concret en deux phrases, en lien avec l'annonce.]",
    `${stage ? "Je suis disponible pour un stage à partir de [mois]." : "Je suis disponible à partir de [date]."} Je joins mon CV et serais ravi(e) d'en échanger.`,
    "",
    "Cordialement,",
    "[Prénom Nom]"
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}
