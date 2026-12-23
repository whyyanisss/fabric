/** Correctifs de l'audit : recherche, note SESI, contrats et lieux, fusion, sources et collage. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { contractOf, daysBetween, markGone, merge, parseOffers, regionOf, toFollowUp, type Offer } from "../src/core/offers.ts";
import { highlights, Index, parseQuery, tokenize } from "../src/core/search.ts";
import { axisOf, bonusSkills, defaultProfile, draftMessage, experienceYears, jobText, juniorOk, langOf, matchOffer, skillsOf } from "../src/core/sesi.ts";
import { companyFromUrl, parsePasted } from "../src/core/paste.ts";
import { DIRECTORY, fetchOffers, platformOf, withWatched, type Directory } from "../src/core/sources.ts";

const offer = (title: string, extra: Partial<Offer> = {}): Offer => ({ ...parseOffers(JSON.stringify([{ title }]))[0]!, ...extra });
const labels = (o: Offer) => skillsOf(o).map(s => s.label);

test("recherche : exclusion et expression en mots entiers", () => {
  const list = [
    offer("Ingénieur ARM", { description: "Cortex-M" }),
    offer("Pharmacie", { description: "Interface utilisateur, matériaux" }),
    offer("Stage noyau", { description: "Le noyau linux embarqué" })
  ];
  const idx = new Index(list);
  const titles = (q: string) => idx.search(q).map(h => h.offer.title);
  assert.deepEqual(titles("-arm"), ["Pharmacie", "Stage noyau"]);
  assert.deepEqual(titles("-rf"), list.map(o => o.title));
  assert.deepEqual(titles("-ia"), list.map(o => o.title));
  assert.deepEqual(titles("\"linux embarqué\""), ["Stage noyau"]);
  assert.deepEqual(titles("\"linux emb\""), []);
  assert.deepEqual(titles("-\"noyau linux\""), ["Ingénieur ARM", "Pharmacie"]);
});

test("recherche : mots vides, racines techniques, OU et nouveaux champs", () => {
  assert.deepEqual(tokenize("C'est n'est qu'un test"), ["test"]);
  assert.deepEqual(tokenize("RTOS CMOS Linux Paris réseaux systèmes"), ["rtos", "cmos", "linux", "paris", "reseau", "system"]);
  assert.deepEqual(parseQuery("(vhdl OR verilog) stage").groups, [["vhdl", "verilog"], ["stag"]]);
  assert.deepEqual(parseQuery("ue:fpga|vlsi").fields, [{ name: "ue", values: ["fpga", "vlsi"], negated: false }]);
  const list = [
    offer("Design VHDL", { status: "postule", source: "Lever" }),
    offer("Design Verilog", { source: "Ashby" }),
    offer("Comptable")
  ];
  const titles = (q: string) => new Index(list).search(q).map(h => h.offer.title);
  assert.deepEqual(titles("vhdl OR verilog"), ["Design VHDL", "Design Verilog"]);
  assert.deepEqual(titles("vhdl|comptable"), ["Design VHDL", "Design Verilog", "Comptable"]);
  assert.deepEqual(titles("statut:postule"), ["Design VHDL"]);
  assert.deepEqual(titles("source:ashby"), ["Design Verilog"]);
  assert.deepEqual(titles("domaine:fpga"), ["Design VHDL", "Design Verilog"]);
});

test("surlignage : synonymes, emoji et accents décomposés gardent leurs positions", () => {
  const text = "🚀 Embedded Linux — FPGA embarqué";
  assert.deepEqual(highlights(text, "embarque", []).map(([a, b]) => text.slice(a, b)), ["Embedded", "embarqué"]);
  const nfd = "Cafe\u0301 FPGA";
  assert.deepEqual(highlights(nfd, "fpga", []).map(([a, b]) => nfd.slice(a, b)), ["FPGA"]);
});

test("compétences : faux positifs et faux négatifs de l'audit", () => {
  assert.ok(!labels(offer("Ingénieur EDA", { description: "Travail sous environnement Linux, outils Synopsys." })).includes("Linux embarqué"));
  assert.ok(labels(offer("x", { description: "Linux embarqué sur carte ARM" })).includes("Linux embarqué"));
  assert.ok(!labels(offer("x", { description: "Stage en parallèle des études. Informations cachées. Business drivers." })).some(l => /Parallélisme|Architecture|Noyau/.test(l)));
  assert.ok(!labels(offer("x", { description: "Leader de la cybersécurité en Europe." })).includes("Cybersécurité matérielle"));
  for (const d of ["Langages : C, Python", "Maîtrise du C", "Embedded C developer"]) assert.ok(labels(offer("x", { description: d })).includes("C / C++"), d);
  assert.ok(labels(offer("x", { description: "Outils Xilinx et Lattice" })).includes("Vivado / Quartus"));
  assert.ok(labels(offer("x", { description: "Flot Cadence, Xcelium, Design Compiler" })).includes("Outils Cadence / EDA"));
  assert.ok(!labels(offer("x", { description: "Production à cadence élevée" })).includes("Outils Cadence / EDA"));
  assert.ok(labels(offer("x", { description: "Développement de pilotes Linux" })).includes("Noyau Linux / drivers"));
  assert.ok(labels(offer("x", { description: "Interfaces PCIe, DMA et JTAG" })).includes("Interfaces matérielles (PCIe, USB, DMA, JTAG)"));
});

test("présentation de l'entreprise écartée, compétences « un plus » allégées", () => {
  const d = "About Thales\nLeader de la cybersécurité depuis 30 ans d'expérience.\nVos missions\nConception VHDL.\nProfil\nSystemC serait un plus.";
  assert.ok(!jobText(d).includes("cybersécurité") && jobText(d).includes("VHDL"));
  const o = offer("Ingénieur", { description: d });
  assert.equal(experienceYears(o), null);
  assert.deepEqual([...bonusSkills(o)], ["SystemC / modélisation"]);
});

test("expérience : toutes les mentions, anglais, débutants bienvenus", () => {
  assert.equal(experienceYears(offer("x", { description: "Fort de 20 ans d'expérience du groupe. 2 ans d'expérience requis." })), 2);
  assert.equal(experienceYears(offer("x", { description: "Minimum 5 years of experience in RTL." })), 5);
  assert.equal(experienceYears(offer("x", { description: "At least 3 years of experience." })), 3);
  assert.ok(juniorOk(offer("Ingénieur FPGA", { description: "Jeune diplômé accepté. 3 ans d'expérience appréciés." })));
});

test("note : une offre sans texte ne passe pas devant une offre complète", () => {
  const p = defaultProfile();
  const bare = offer("Stage FPGA", { type: "Internship" });
  const full = offer("Stage conception numérique", { type: "Internship", description: "VHDL, FPGA sous Vivado, vérification UVM, SoC et AXI. C++." });
  const mb = matchOffer(bare, p), mf = matchOffer(full, p);
  assert.ok(mb.guess && mb.score <= 60);
  assert.ok(mf.score > mb.score);
  // RF / analogique : voisines des circuits, peu pénalisées.
  const rf = offer("Stage conception RF", { type: "Internship", description: "Électronique analogique, PLL, RF et traitement du signal." });
  assert.equal(axisOf(rf), "Électronique, signal, autre");
  assert.ok(matchOffer(rf, p).score >= 50);
});

test("brouillon : langue de l'annonce, nom et disponibilité du profil", () => {
  const o = offer("FPGA intern", { type: "Internship", description: "You will work with our team on the FPGA and VHDL design." });
  const p = { ...defaultProfile(), name: "Ada Lovelace", available: "avril 2027" };
  assert.equal(langOf(o), "en");
  const en = draftMessage(o, matchOffer(o, p), p);
  assert.match(en, /Dear[\s\S]*internship[\s\S]*from avril 2027[\s\S]*Ada Lovelace$/);
  assert.match(draftMessage(o, matchOffer(o, p), p, "fr"), /^Bonjour[\s\S]*à partir de avril 2027[\s\S]*Ada Lovelace$/);
});

test("contrats : VIE, thèse, post-doc et indices du texte", () => {
  assert.equal(contractOf(offer("VIE - Italie - Ingénieur packaging")), "VIE");
  assert.equal(contractOf(offer("Ingénieur qualité de vie au travail")), "Contrat à vérifier");
  assert.equal(contractOf(offer("Thèse CIFRE - accélérateurs")), "Thèse");
  assert.equal(contractOf(offer("Post-doctorat SENTINELLE")), "CDD / intérim");
  assert.equal(contractOf(offer("PFE conception RTL")), "Stage");
  assert.equal(contractOf(offer("Ingénieur RTL", { description: "Type de contrat : CDI\nLieu : Paris" })), "CDI");
  assert.equal(contractOf(offer("Ingénieur RTL", { description: "Durée du stage : 6 mois" })), "Stage");
});

test("lieux : codes postaux, pôles manquants", () => {
  assert.deepEqual(["75005 Paris", "Crolles 38920", "Villeneuve-Loubet", "Blagnac", "Gennevilliers", "Rousset", "Cholet (49)", "Ajaccio (2A)"].map(regionOf),
    ["Île-de-France", "Auvergne-Rhône-Alpes", "PACA", "Occitanie", "Île-de-France", "PACA", "Pays de la Loire", "Corse"]);
});

test("dates en jours civils, entretien sans date d'envoi", () => {
  assert.equal(daysBetween("2026-03-28", "2026-03-30"), 2);
  assert.equal(daysBetween("2026-10-24", "2026-10-26"), 2);
  assert.ok(toFollowUp(offer("x", { status: "postule", appliedOn: "2026-12-01" }), "2026-12-11"));
});

test("fusion : champs vides complétés, offres expirées marquées puis revues", () => {
  const indeed = offer("Ingénieur FPGA", { id: "indeed-1", company: "Thales", location: "Cholet", status: "interesse", notes: "à voir" });
  const api = offer("Ingénieur FPGA", { id: "phenom-x-R1", company: "Thales", location: "Cholet", description: "Texte complet", url: "https://t.example/R1" });
  const r = merge([indeed], [api]);
  assert.equal(r.added, 0);
  assert.equal(r.enriched, 1);
  assert.equal(r.offers[0]!.description, "Texte complet");
  assert.equal(r.offers[0]!.status, "interesse");
  const list = [offer("a", { id: "wd-nxp-R1" }), offer("b", { id: "wd-nxp-R2" }), offer("c", { id: "sr-9" })];
  assert.equal(markGone(list, new Set(["wd-nxp-R1"]), ["wd-nxp-"], "2026-12-20"), 1);
  assert.deepEqual(list.map(o => o.gone), [undefined, "2026-12-20", undefined]);
  markGone(list, new Set(["wd-nxp-R1", "wd-nxp-R2"]), ["wd-nxp-"]);
  assert.equal(list[1]!.gone, undefined);
});

test("entreprises suivies : la plateforme se lit dans l'adresse et étend le scan", () => {
  assert.deepEqual(platformOf("https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite"), { platform: "Workday", id: "nvidia", host: "nvidia.wd5.myworkdayjobs.com", site: "NVIDIAExternalCareerSite" });
  assert.deepEqual(platformOf("https://boards.greenhouse.io/sifive"), { platform: "Greenhouse", id: "sifive" });
  assert.deepEqual(platformOf("https://quobly.recruitee.com/"), { platform: "Recruitee", id: "quobly" });
  assert.equal(platformOf("https://www.st.com/careers"), null);
  const d = withWatched(DIRECTORY, [
    { name: "Nvidia", url: "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite" },
    { name: "Quobly", url: "https://quobly.recruitee.com/" },
    { name: "SiFive", url: "https://boards.greenhouse.io/sifive" },
    { name: "Bosch", url: "https://careers.smartrecruiters.com/BoschGroup" }
  ]);
  assert.ok(d.workday.some(([, t]) => t === "nvidia"));
  assert.deepEqual(d.greenhouse, [["sifive", "SiFive"]]);
  assert.equal(d.recruitee.length, DIRECTORY.recruitee.length);
  assert.equal(d.smartrecruiters.length, DIRECTORY.smartrecruiters.length);
  assert.equal(DIRECTORY.greenhouse.length, 0);
});

const empty: Directory = { smartrecruiters: [], lever: [], ashby: [], recruitee: [], teamtailor: [], greenhouse: [], phenom: [], oracle: [], workday: [], eightfold: [], talentsoft: [] };

test("Greenhouse, offres vues et sources complètes", async () => {
  const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  const r = await fetchOffers(async () => reply({ jobs: [
    { id: 1, title: "FPGA Engineer", location: { name: "Paris, France" }, absolute_url: "https://gh.example/1", first_published: "2026-12-01T10:00:00Z", content: "&lt;p&gt;VHDL &amp;amp; FPGA&lt;/p&gt;" },
    { id: 2, title: "FPGA Engineer", location: { name: "Austin, TX" } },
    { id: 3, title: "Sales" }
  ] }), new Set(), undefined, { directory: { ...empty, greenhouse: [["acme", "Acme"]] } });
  assert.equal(r.offers.length, 1);
  assert.equal(r.offers[0]!.description, "VHDL & FPGA");
  assert.equal(r.offers[0]!.location, "Paris");
  assert.deepEqual([...r.seen], ["gh-1", "gh-2", "gh-3"]);
  assert.deepEqual(r.complete, ["gh-"]);
});

test("annulation : le scan s'arrête et ne déclare rien d'expiré", async () => {
  const stop = new AbortController();
  let calls = 0;
  const r = await fetchOffers(async () => { calls++; stop.abort(); return { ok: true, status: 200, json: async () => [] }; },
    new Set(), undefined, { directory: { ...empty, lever: [["a", "A"], ["b", "B"], ["c", "C"]] }, signal: stop.signal });
  assert.equal(calls, 1);
  assert.deepEqual(r.complete, []);
  assert.match(r.errors[0]!, /annulée/);
});

test("collage : entreprise d'après le lien, liens parasites écartés", () => {
  assert.equal(companyFromUrl("https://jobs.lever.co/alice-bob/123"), "Alice Bob");
  assert.equal(companyFromUrl("https://careers.thalesgroup.com/fr/job/1"), "Thalesgroup");
  assert.equal(companyFromUrl("https://fr.indeed.com/viewjob?jk=1"), "");
  const o = parsePasted(`Ingénieur FPGA
Grenoble, France
https://www.example.com/cookies-policy
https://www.linkedin.com/company/acme
https://jobs.acme-semi.fr/offre/42
Type de contrat : CDI
Vous concevez en VHDL.`);
  assert.equal(o.url, "https://jobs.acme-semi.fr/offre/42");
  assert.equal(o.company, "Acme Semi");
  assert.equal(o.type, "Permanent");
});

test("export des candidatures : CSV sûr pour un tableur, Markdown lisible", async () => {
  const { applicationsCsv, applicationsMarkdown } = await import("../src/core/export.ts");
  const list = [offer("Stage FPGA; VHDL", { company: "=HYPERLINK(\"x\")", status: "postule", appliedOn: "2026-12-01", notes: "Relancer | Paul\nmardi", url: "https://a.example/1" })];
  const csv = applicationsCsv(list);
  assert.ok(csv.startsWith("\uFEFFPoste;Entreprise"));
  assert.ok(csv.includes("\"Stage FPGA; VHDL\";\"'=HYPERLINK(\"\"x\"\")\""));
  assert.ok(csv.includes("\"Relancer | Paul\nmardi\""));
  const md = applicationsMarkdown(list);
  assert.match(md, /\| Stage FPGA; VHDL \| =HYPERLINK\("x"\) \|/);
  assert.match(md, /\[annonce\]\(https:\/\/a\.example\/1\)/);
  assert.match(md, /## Notes[\s\S]*Relancer \| Paul\nmardi/);
});

test("aide de recherche : champs, valeurs d'UE et alternatives", async () => {
  const { suggestions } = await import("../src/core/help.ts");
  assert.ok(suggestions("").some(s => s.label === "ue:") && suggestions("").some(s => s.label.includes("OR")));
  assert.deepEqual(suggestions("stage co").map(s => s.query), ["stage contrat:", "stage competence:"]);
  const ue = suggestions("stage ue:fp");
  assert.equal(ue[0]!.query, "stage ue:FPGA ");
  assert.equal(suggestions("ue:FPGA|vl")[0]!.query, "ue:FPGA|VLSI ");
  assert.equal(suggestions("-contrat:th")[0]!.query, "-contrat:Thèse ");
  assert.ok(suggestions("competence:noyau")[0]!.query.startsWith("competence:\"Noyau"));
  assert.deepEqual(suggestions("fpga"), []);
});
