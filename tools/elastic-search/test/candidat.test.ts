/** Parcours candidat : bruit (ESN, doublons, fraîcheur), contrats, niveau, offres sans texte, stage, CDI, relances. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { employerType, factsOf } from "../src/core/employers.ts";
import { applicationsCsv, subjectSheet } from "../src/core/export.ts";
import { parseFile, writeFile } from "../src/core/file.ts";
import { contractOf, freshnessOf, isOld, parseOffers, similarKey, type Offer } from "../src/core/offers.ts";
import { BASE_SKILLS, defaultProfile, draftMessage, followUpMessage, levelOk, matchOffer, experienceYears } from "../src/core/sesi.ts";

const offer = (title: string, extra: Partial<Offer> = {}): Offer => ({ ...parseOffers(JSON.stringify([{ title }]))[0]!, ...extra });

test("« Full-time » : un CDI, sauf si le texte dit autre chose", () => {
  assert.equal(contractOf(offer("Hardware Systems Engineer", { type: "Full-time (long term)" })), "CDI");
  assert.equal(contractOf(offer("RF Systems Engineer", { type: "Full time" })), "CDI");
  assert.equal(contractOf(offer("Ingénieur FPGA", { type: "Full-time", description: "Type de contrat : CDD de 12 mois" })), "CDD / intérim");
  assert.equal(contractOf(offer("Stage FPGA", { type: "Full-time" })), "Stage");
});

test("doublons multi-villes, type d'employeur, fraîcheur", () => {
  assert.equal(similarKey(offer("Ingénieur RF (H/F)", { company: "ALTEN" })), similarKey(offer("Ingénieur RF H/F", { company: "Alten" })));
  assert.notEqual(similarKey(offer("Ingénieur RF", { company: "Alten" })), similarKey(offer("Ingénieur RF", { company: "Scalian" })));
  assert.deepEqual(["ALTEN", "Sopra Steria", "CEA", "Quobly", "Alice & Bob", "Thales", "STMicroelectronics"].map(employerType),
    ["ESN / conseil", "ESN / conseil", "Labo / recherche", "Start-up", "Start-up", "Client final / industriel", "Client final / industriel"]);
  assert.equal(freshnessOf("2026-12-18", "2026-12-20"), "Moins de 7 jours");
  assert.equal(freshnessOf("2026-10-01", "2026-12-20"), "Moins de 90 jours");
  assert.equal(freshnessOf("", "2026-12-20"), "Date inconnue");
  assert.ok(isOld(offer("x", { date: "2024-12-31" }), "2026-12-20"));
  assert.ok(!isOld(offer("x", { date: "" }), "2026-12-20"));
});

test("niveau : jeune diplômé, 2 ans, 3 ans, tout", () => {
  const two = offer("Ingénieur FPGA", { type: "Permanent", description: "2 ans d'expérience requis en VHDL." });
  const three = offer("Ingénieur FPGA", { type: "Permanent", description: "3 ans d'expérience minimum." });
  const senior = offer("Senior FPGA Engineer", { type: "Permanent" });
  const open = offer("Ingénieur FPGA", { type: "Permanent", description: "5 ans d'expérience, jeunes diplômés acceptés." });
  const y = (o: Offer) => experienceYears(o);
  assert.deepEqual(["0", "2", "3", "tout"].map(l => levelOk(two, y(two), l as "0")), [false, true, true, true]);
  assert.deepEqual(["0", "2", "3", "tout"].map(l => levelOk(three, y(three), l as "0")), [false, false, true, true]);
  assert.deepEqual(["0", "2", "3", "tout"].map(l => levelOk(senior, y(senior), l as "0")), [false, false, false, true]);
  assert.ok(levelOk(open, y(open), "0"));
  assert.ok(levelOk(offer("Stage de 6 mois", { type: "Internship", description: "10 ans d'expérience de l'équipe" }), 10, "0"));
});

test("offres sans texte : note neutre, un stage sans mot technique n'est plus relégué", () => {
  const p = { ...defaultProfile(), contracts: ["Stage"] };
  const bare = matchOffer(offer("Stage R&D – Assistance à la conduite", { type: "Internship" }), p);
  const keyword = matchOffer(offer("Stage FPGA", { type: "Internship" }), p);
  const cdi = matchOffer(offer("Ingénieur logiciel", { type: "Permanent", description: "Développement Java, Spring, SQL." }), p);
  assert.ok(bare.guess && bare.score >= 40 && bare.score <= 60, String(bare.score));
  assert.ok(keyword.score > bare.score && keyword.score <= 60);
  assert.ok(bare.score > cdi.score);
});

test("compétences de base cochées dans un nouveau profil", () => {
  assert.deepEqual(defaultProfile().skills, BASE_SKILLS);
  const m = matchOffer(offer("Ingénieur FPGA", { description: "VHDL et Verilog, scripts Python et TCL, Git." }), defaultProfile());
  assert.deepEqual(m.missing.map(s => s.label), []);
});

test("conditions lues dans l'annonce : stage et CDI", () => {
  const stage = factsOf(offer("Stage", { description: "Durée du stage : 6 mois\nDébut : mars 2027\nGratification : 1 400 € brut / mois\nPossibilité de pré-embauche." }));
  assert.deepEqual(stage, { duration: "6 mois", start: "mars 2027", pay: "1 400 € brut / mois", preHire: true });
  const cdi = factsOf(offer("Ingénieur", { description: "Salaire : 42k€ - 48k€ selon profil. 2 jours de télétravail par semaine." }));
  assert.equal(cdi.remote, "2 j / semaine");
  assert.match(cdi.pay!, /42k€ - 48k€/);
  assert.deepEqual(factsOf(offer("x", { description: "Rien de précis." })), {});
});

test("messages : projet phare selon l'axe, liens, relance", () => {
  const p = { ...defaultProfile(), name: "Ada L.", links: "github.com/ada", projects: { circuits: "Accélérateur CNN en VHDL sur Zynq.", embarque: "Pilote SPI Linux." } };
  const fpga = offer("Stage FPGA", { type: "Internship", description: "Conception VHDL sur FPGA, vérification." });
  const draft = draftMessage(fpga, matchOffer(fpga, p), p, "fr");
  assert.match(draft, /Accélérateur CNN/);
  assert.ok(!draft.includes("[Un projet"));
  assert.match(draft, /Ada L\.\ngithub\.com\/ada$/);
  const relance = followUpMessage(offer("Ingénieur FPGA", { company: "Thales", appliedOn: "2026-12-01" }), p, "fr");
  assert.match(relance, /« Ingénieur FPGA » chez Thales, envoyée le 1 décembre/);
  assert.match(followUpMessage(offer("FPGA intern", { appliedOn: "2026-12-01" }), p, "en"), /^Dear[\s\S]*on 1 December/);
});

test("fiche sujet de stage et export avec l'étape d'entretien", () => {
  const p = defaultProfile();
  const o = offer("Stage FPGA", { company: "CEA", location: "Saclay (91)", url: "https://cea.example/1", description: "Conception VHDL sur FPGA. Durée du stage : 6 mois", notes: "Voir avec M. X" });
  const sheet = subjectSheet(o, matchOffer(o, p), factsOf(o), "Ada L.");
  assert.match(sheet, /^# Proposition de stage — Stage FPGA/);
  assert.match(sheet, /\| Durée \| 6 mois \|/);
  assert.match(sheet, /- FPGA \(UE FPGA/);
  assert.match(sheet, /## Mes notes\n\nVoir avec M\. X/);
  const csv = applicationsCsv([offer("x", { status: "entretien", step: "technique" })]);
  assert.match(csv, /;Entretien;Entretien technique;/);
});

test("fichier : entreprises écartées, étiquettes de CV, étapes et liste de contrôle gardées", () => {
  const f = parseFile("");
  f.blocked = ["SNCF"];
  f.cvLabels = { "C:/cv.pdf": "CV FPGA FR" };
  f.offers = [offer("x", { status: "entretien", step: "rh", checklist: ["CV adapté"], salary: "45 k€", history: [{ on: "2026-12-01", status: "entretien", step: "rh" }] })];
  const back = parseFile(writeFile(f));
  assert.deepEqual(back.blocked, ["SNCF"]);
  assert.deepEqual(back.cvLabels, { "C:/cv.pdf": "CV FPGA FR" });
  assert.equal(back.offers[0]!.step, "rh");
  assert.deepEqual(back.offers[0]!.checklist, ["CV adapté"]);
  assert.equal(back.offers[0]!.salary, "45 k€");
  assert.deepEqual(back.offers[0]!.history, [{ on: "2026-12-01", status: "entretien", step: "rh" }]);
  // Un ancien fichier, sans compétences de base, n'en reçoit pas en douce.
  assert.deepEqual(parseFile(JSON.stringify({ profile: { skills: [] }, offers: [] })).profile.skills, []);
});
