/** Scan élargi : intitulés généraux lus et confirmés par le texte, annonces écartées retenues, Workday interrompu. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOffers, type Offer } from "../src/core/offers.ts";
import { skillsOf } from "../src/core/sesi.ts";
import { fetchOffers, tierOf, type Directory, type Fetch } from "../src/core/sources.ts";

const offer = (title: string, description = ""): Offer => ({ ...parseOffers(JSON.stringify([{ title }]))[0]!, description });
const labels = (o: Offer) => skillsOf(o).map(s => s.label);
const EMPTY: Directory = { smartrecruiters: [], lever: [], ashby: [], recruitee: [], teamtailor: [], greenhouse: [], phenom: [], oracle: [], workday: [], eightfold: [], talentsoft: [] };
const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

test("faux positifs : « du cœur », la CAO mécanique et un pôle « Telecom » ne sont pas des compétences SESI", () => {
  assert.ok(!labels(offer("Ingénieur", "Partenaire des Restos du cœur et d'Emmaüs.")).includes("C / C++"));
  assert.ok(labels(offer("Ingénieur", "Développement en C sous microprocesseur.")).includes("C / C++"));
  assert.ok(!labels(offer("Ingénieur design fuselage", "Outils de CAO (CATIA V5).")).includes("Outils Cadence / EDA"));
  assert.ok(labels(offer("Ingénieur", "CAO électronique sous Virtuoso.")).includes("Outils Cadence / EDA"));
  assert.ok(!labels(offer("Stage - Développeur Fullstack - Telecom, Médias & Énergie")).includes("Radio / communications numériques"));
  assert.ok(labels(offer("Stage ingénieur hyperfréquence")).includes("Radio / communications numériques"));
});

test("intitulés : métier, général à confirmer par le texte, sans rapport", () => {
  assert.equal(tierOf("CDI - Ingénieur Design Digital Front End - F/H"), 1);
  assert.equal(tierOf("STAGE - Détection et pistage - F/H"), 1);
  assert.equal(tierOf("Ingénieur IVVQ (F/H)"), 1);
  assert.equal(tierOf("Ingénieur R&D H/F"), 2);
  assert.equal(tierOf("Stage - Définition d'une alternative de modélisation"), 2);
  assert.equal(tierOf("Ingénieur conception mécanique (F/H)"), 0);
  assert.equal(tierOf("Data Engineer Databricks Senior"), 0);
  assert.equal(tierOf("Assistante RH"), 0);
});

test("intitulés généraux : lus après les autres, gardés sur une compétence propre, écartés une fois pour toutes", async () => {
  const asked: string[] = [];
  const text: Record<string, string> = { 1: "VHDL", 2: "Conception RTL en SystemVerilog", 3: "Développement d'applications en C++" };
  const fetchFn: Fetch = async url => {
    asked.push(url);
    if (url.includes("postings?")) return reply({ totalFound: 5, content: [
      { id: "1", name: "Ingénieur FPGA", company: { name: "Acme Corp" } }, { id: "2", name: "Ingénieur R&D" }, { id: "3", name: "Ingénieur logiciel" },
      { id: "4", name: "Ingénieur mécanique" }, { id: "5", name: "Ingénieur R&D" }] });
    const id = url.split("/").at(-1)!;
    return reply({ id, name: id === "1" ? "Ingénieur FPGA" : "Ingénieur R&D", jobAd: { sections: { jobDescription: { text: text[id] } } } });
  };
  const r = await fetchOffers(fetchFn, new Set(), undefined, { directory: { ...EMPTY, smartrecruiters: ["Acme"] }, skip: new Set(["sr-5"]) });
  assert.deepEqual(r.offers.map(o => o.id), ["sr-1", "sr-2"]);
  assert.deepEqual(r.rejected, ["sr-3"]);
  const read = (id: string) => asked.findIndex(u => u.endsWith(`/postings/${id}`));
  assert.ok(read("1") >= 0 && read("1") < read("2"));
  assert.equal(read("4"), -1);
  assert.equal(read("5"), -1);
  assert.deepEqual(r.report, [{ name: "Acme Corp", listed: 5, kept: 2 }]);
  assert.deepEqual(r.complete, ["sr-"]);
});

test("Workday : une liste interrompue garde ce qui est déjà listé et ne déclare rien expiré", async () => {
  const fetchFn: Fetch = async (url, init) => {
    if (url.endsWith("/jobs")) {
      const { appliedFacets, offset } = JSON.parse(init!.body) as { appliedFacets: Record<string, string[]>; offset: number };
      if (!appliedFacets.locationCountry) return reply({ total: 40, facets: [{ facetParameter: "locationCountry", values: [{ id: "54c5b6971ffb4bf0b116fe7651ec789a" }] }] });
      if (offset) return { ok: false, status: 400, json: async () => null };
      return reply({ total: 40, jobPostings: [{ title: "Stage FPGA", externalPath: "/job/Caen/Stage-FPGA_R-1" }, { title: "Ingénieur R&D", externalPath: "/job/Caen/RD_R-2" }] });
    }
    return reply({ jobPostingInfo: { title: url.endsWith("R-1") ? "Stage FPGA" : "Ingénieur R&D", jobDescription: "<p>Conception RTL en VHDL</p>" } });
  };
  const r = await fetchOffers(fetchFn, new Set(), undefined, { directory: { ...EMPTY, workday: [["acme.wd3.myworkdayjobs.com", "acme", "Careers", "Acme"]] } });
  assert.deepEqual(r.offers.map(o => o.id), ["wd-acme-R-1", "wd-acme-R-2"]);
  assert.deepEqual(r.errors, ["Acme : liste interrompue après 2 annonces (400)"]);
  assert.deepEqual(r.complete, []);
});
