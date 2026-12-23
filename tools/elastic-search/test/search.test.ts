import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFile, writeFile } from "../src/core/file.ts";
import { contractOf, merge, parseOffers, regionOf, toFollowUp, type Offer } from "../src/core/offers.ts";
import { highlights, Index, oneEdit, sortHits } from "../src/core/search.ts";
import { axisOf, defaultProfile, draftMessage, experienceYears, juniorOk, matchOffer, skillsOf, uesOfTrack } from "../src/core/sesi.ts";
import { parsePasted } from "../src/core/paste.ts";
import { fetchOffers, htmlToText, parseTalentsoftList, parseTeamtailor, talentsoftText } from "../src/core/sources.ts";

const offer = (title: string, extra: Partial<Offer> = {}): Offer =>
  ({ ...parseOffers(JSON.stringify([{ title }]))[0]!, ...extra });

const list = [
  offer("Stage - Design FPGA d'un récepteur", { company: "Elsys", location: "Valbonne (06)", type: "Internship", description: "VHDL sous Quartus, langage C." }),
  offer("Ingénieur logiciel embarqué", { company: "DLSI", location: "Villebon (91)", type: "Permanent", description: "Noyau Linux et drivers. 5 ans d'expérience minimum." }),
  offer("Architecte ASIC & FPGA", { location: "Toulouse (31)", type: "Intérim" })
];
const titles = (q: string) => new Index(list).search(q).map(h => h.offer.title);

test("accents, synonymes, préfixe, faute de frappe", () => {
  assert.deepEqual(titles("embarquees"), [list[1]!.title]);
  assert.deepEqual(titles("embedded engineer"), [list[1]!.title]);
  assert.deepEqual(titles("recept"), [list[0]!.title]);
  assert.deepEqual(titles("fgpa stage"), [list[0]!.title]);
  assert.ok(oneEdit("fpga", "fgpa") && !oneEdit("fpga", "asic"));
});

test("expression, exclusion et champs", () => {
  assert.deepEqual(titles("\"noyau linux\""), [list[1]!.title]);
  assert.deepEqual(titles("fpga -stage"), [list[2]!.title]);
  assert.deepEqual(titles("entreprise:elsys"), [list[0]!.title]);
  assert.deepEqual(titles("lieu:toulouse"), [list[2]!.title]);
  assert.deepEqual(titles("contrat:cdi"), [list[1]!.title]);
  assert.deepEqual(titles("ue:pnl"), [list[1]!.title]);
  assert.deepEqual(titles("competence:\"noyau linux\""), [list[1]!.title]);
  assert.equal(titles("fpga boulanger").length, 0);
});

test("compétences, expérience, junior et note expliquée", () => {
  assert.deepEqual(skillsOf(list[0]!).map(s => s.label), ["VHDL", "FPGA", "Vivado / Quartus", "C / C++"]);
  assert.equal(experienceYears(list[1]!), 5);
  assert.equal(experienceYears(offer("x", { description: "Fort de 30 ans d'expérience, nous recrutons." })), null);
  assert.equal(experienceYears(offer("x", { description: "Une expérience de 2 ans est souhaitée." })), 2);
  assert.equal(experienceYears(offer("x", { description: "Vous avez 3 ans d’expérience ou plus." })), 3);
  assert.deepEqual(list.map(juniorOk), [true, false, false]);
  const p = defaultProfile(), m = matchOffer(list[0]!, p);
  assert.ok(m.have.some(s => s.label === "FPGA"));
  assert.ok(uesOfTrack("S").every(u => p.ues.includes(u)));
  assert.ok(matchOffer(list[0]!, { ...p, ues: ["SIGNAL"] }).score < m.score);
  assert.ok(m.score > matchOffer(list[1]!, p).score);
  assert.match(draftMessage(list[0]!, m, p), /SESI[\s\S]*VHDL/);
});

test("les circuits passent avant le logiciel embarqué, sauf choix contraire", () => {
  const chip = offer("Stage conception ASIC", { type: "Internship", description: "RTL SystemVerilog, SoC, AXI." });
  const soft = offer("Stage logiciel embarqué", { type: "Internship", description: "C++, Linux, RTOS, Git. Une cible FPGA existe." });
  assert.equal(axisOf(chip), "Circuits · FPGA · SoC");
  assert.equal(axisOf(soft), "Logiciel embarqué");
  const p = defaultProfile();
  assert.ok(matchOffer(chip, p).score > matchOffer(soft, p).score + 20);
  const e = { ...p, focus: "embarque" as const };
  assert.ok(matchOffer(soft, e).score > matchOffer(chip, e).score);
});

test("un SOC de cybersécurité n'est pas un SoC", () => {
  assert.ok(!skillsOf(offer("Analyste SOC", { description: "SIEM Splunk" })).some(s => s.label === "SoC"));
  assert.ok(skillsOf(offer("Ingénieur SoC", { description: "intégration du SoC" })).some(s => s.label === "SoC"));
});

test("tri et surlignage", () => {
  const hits = sortHits(new Index(list).search(""), "adequation", o => matchOffer(o, defaultProfile()).score);
  assert.equal(hits[0]!.offer.title, list[0]!.title);
  const text = "Conception d’une carte FPGA embarquée";
  assert.deepEqual(highlights(text, "embarque", [/\bfpga\b/]).map(([a, b]) => text.slice(a, b)), ["FPGA", "embarquée"]);
});

test("contrat, région, relance", () => {
  assert.deepEqual(list.map(contractOf), ["Stage", "CDI", "CDD / intérim"]);
  assert.deepEqual(list.map(o => regionOf(o.location)), ["PACA", "Île-de-France", "Occitanie"]);
  assert.deepEqual(["Brest", "Mérignac (33)", "Lille", "Strasbourg (67)", "Île-de-France", "Berlin"].map(regionOf),
    ["Bretagne", "Nouvelle-Aquitaine", "Hauts-de-France", "Grand Est", "Île-de-France", "Autre"]);
  const p = defaultProfile();
  assert.equal(matchOffer(list[0]!, p).score, matchOffer({ ...list[0]!, location: "Brest (29)" }, p).score);
  const applied = offer("x", { status: "postule", appliedOn: "2026-12-01" });
  assert.ok(toFollowUp(applied, "2026-12-13") && !toFollowUp(applied, "2026-12-05"));
});

test("fichier : version 1 relue, aller-retour, fusion, liens douteux", () => {
  const v1 = parseFile(JSON.stringify({ version: 1, offers: [{ id: "a", title: "x", status: "postule", notes: "n" }] }));
  assert.equal(v1.offers[0]!.notes, "n");
  assert.deepEqual(v1.profile, defaultProfile());
  assert.deepEqual(parseFile(writeFile(v1)), v1);
  const r = merge(v1.offers, [v1.offers[0]!, list[0]!, list[0]!]);
  assert.equal(r.added, 1);
  assert.equal(r.offers[0]!.status, "postule");
  assert.equal(parseOffers('[{"title":"x","url":"javascript:alert(1)"}]')[0]!.url, "");
  assert.throws(() => parseFile("{}"));
});

const RSS = `<rss xmlns:tt="x"><channel>
<item><title>Ingénieur FPGA</title><description>&lt;p&gt;Vous maîtrisez FPGA &amp;amp; VHDL&lt;/p&gt;</description><pubDate>Tue, 01 Dec 2026 10:06:08 +0100</pubDate>
<link>https://careers.example.test/jobs/1</link><guid>g1</guid><tt:locations><tt:location><tt:city>Grenoble</tt:city><tt:country>France</tt:country></tt:location></tt:locations></item>
<item><title>Ingénieur FPGA</title><description>x</description><link>https://careers.example.test/jobs/2</link><guid>g2</guid><tt:locations><tt:location><tt:city>Oslo</tt:city><tt:country>Norway</tt:country></tt:location></tt:locations></item>
<item><title>Commercial</title><description>x</description><link>https://careers.example.test/jobs/3</link><guid>g3</guid></item>
</channel></rss>`;

test("flux Teamtailor : champs lus, texte nettoyé", () => {
  const items = parseTeamtailor(RSS);
  assert.equal(items.length, 3);
  assert.equal(items[1]!.country, "Norway");
});

test("API des employeurs : texte lisible, offres connues sautées, panne signalée", async () => {
  assert.equal(htmlToText("<p>A&#xa0;&amp; B</p><ul><li>un</li><li><b>deux</b></li></ul>"), "A & B\n• un\n• deux");
  const asked: string[] = [];
  const r = await fetchOffers(async (url, init) => {
    asked.push(url);
    const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    if (url.includes("/Alten/postings?")) return reply({ totalFound: 3, content: [{ id: "1", name: "Ingénieur FPGA" }, { id: "2", name: "Comptable" }, { id: "3", name: "Ingénieur embarqué" }] });
    if (url.endsWith("/Alten/postings/1")) return reply({ id: "1", name: "Ingénieur FPGA", location: { city: "Massy", postalCode: "91300" }, typeOfEmployment: { id: "permanent" }, jobAd: { sections: { companyDescription: { text: "analogique" }, qualifications: { text: "<p>VHDL</p>" } } } });
    if (url.includes("lever")) return reply([]);
    if (url.includes("ashbyhq")) return reply({ jobs: [] });
    if (url.includes("recruitee")) return reply({ offers: [] });
    if (url.includes("/widgets") && !url.includes("thalesgroup")) return reply({ refineSearch: { totalHits: 0, data: { jobs: [] } } });
    if (url.includes("/widgets")) {
      const q = JSON.parse(init!.body) as { ddoKey: string };
      if (q.ddoKey === "jobDetail") return reply({ jobDetail: { data: { job: { description: "<p>Conception <b>FPGA</b> et VHDL</p>" } } } });
      return reply({ refineSearch: { totalHits: 2, data: { jobs: [
        { jobId: "R1", jobSeqNo: "S1", title: "Ingénieur FPGA (F/H)", city: "Cholet", location: "Cholet, Maine-et-Loire, 49300", applyUrl: "https://t.example/job/R1/apply", postedDate: "2026-12-18T00:00:00.000+0000" },
        { jobId: "R2", jobSeqNo: "S2", title: "Assistante RH" }] } } });
    }
    if (url.includes("oraclecloud")) return reply({ items: [{ TotalJobsCount: 2, requisitionList: [
      { Id: "9", Title: "Embedded Software Engineer", PrimaryLocation: "Villeneuve-Loubet, France", PrimaryLocationCountry: "FR", PostedDate: "2026-12-17", ExternalQualificationsStr: "<p>C et RTOS</p>" },
      { Id: "10", Title: "Embedded Software Engineer", PrimaryLocation: "Dallas, TX, United States", PrimaryLocationCountry: "US" }] }] });
    if (url.includes("prophesee")) return { ...reply(null), text: async () => RSS };
    if (url.includes("teamtailor")) return { ...reply(null), text: async () => "<rss><channel></channel></rss>" };
    if (url.includes("Scalian")) return { ok: false, status: 404, json: async () => null };
    if (url.includes("myworkdayjobs")) {
      if (url.endsWith("/jobs") && JSON.parse(init!.body).appliedFacets.locationCountry === undefined)
        return reply({ total: 1, jobPostings: [], facets: [{ facetParameter: "locationCountry", values: [{ descriptor: url.includes("nxp") ? "France" : "Canada", id: url.includes("nxp") ? "54c5b6971ffb4bf0b116fe7651ec789a" : "x" }] }] });
      if (url.endsWith("/jobs")) return reply({ total: 2, jobPostings: [{ title: "Stage FPGA", externalPath: "/job/Caen/Stage-FPGA_R-1" }, { title: "Juriste", externalPath: "/job/Caen/Juriste_R-2" }] });
      return reply({ jobPostingInfo: { title: "Stage FPGA", location: "Caen", startDate: "2026-12-11", timeType: "Full time", jobDescription: "<p>VHDL et FPGA</p>", externalUrl: "https://nxp.example/job/R-1" } });
    }
    if (url.includes("/api/pcsx/")) return reply({ data: { count: 0, positions: [] } });
    if (url.includes("emploi.cea.fr")) return { ...reply(null), text: async () => "<html></html>" };
    return reply({ totalFound: 0, content: [] });
  }, new Set(["sr-3"]));
  assert.equal(r.offers.length, 5);
  const th = r.offers.find(o => o.company === "Thales")!;
  assert.equal(th.location, "Cholet (49)");
  assert.equal(th.url, "https://t.example/job/R1");
  assert.ok(th.description.includes("FPGA") && !th.description.includes("<"));
  assert.ok(!r.offers.some(o => o.title === "Assistante RH"));
  const ti = r.offers.filter(o => o.company === "Texas Instruments");
  assert.equal(ti.length, 1);
  assert.equal(ti[0]!.location, "Villeneuve-Loubet");
  const tt = r.offers.find(o => o.source === "Teamtailor")!;
  assert.equal(tt.company, "Prophesee");
  assert.equal(tt.location, "Grenoble");
  assert.equal(tt.date, "2026-12-01");
  assert.ok(tt.description.includes("FPGA & VHDL") && !tt.description.includes("<"));
  const sr = r.offers.find(o => o.source === "SmartRecruiters")!;
  assert.equal(sr.location, "Massy (91)");
  assert.ok(!sr.description.includes("analogique"));
  assert.ok(!asked.some(u => u.endsWith("/postings/2") || u.endsWith("/postings/3")));
  assert.deepEqual(r.errors, ["Scalian : 404"]);
  const nxp = r.offers.find(o => o.company === "NXP")!;
  assert.equal(nxp.id, "wd-nxp-R-1");
  assert.equal(nxp.type, "Internship");
  assert.ok(nxp.description.includes("VHDL"));
  assert.ok(!r.offers.some(o => o.company === "Airbus"));
});

test("pages Talentsoft (CEA) : cartes de la liste et texte de l'offre", () => {
  const list = `<div class="ts-offer-card Layer" title="">
    <h3 class="ts-offer-card__title">
        <a
           class="ts-offer-card__title-link  "
           href="/offre-de-emploi/emploi-stage-fpga_42001.aspx" title="x">
            Stage FPGA H/F
        </a></h3>
    <ul class="ts-offer-card-content__list "><li>Réf. : 2026-42001</li><li>Stage</li><li>Isère (38)</li><li class="noBorder">GRENOBLE</li></ul></div>`;
  assert.deepEqual(parseTalentsoftList(list), [{ path: "/offre-de-emploi/emploi-stage-fpga_42001.aspx", title: "Stage FPGA H/F", ref: "2026-42001", contract: "Stage", dept: "38", city: "GRENOBLE" }]);
  const page = `<div id="contenu-ficheoffre"><h2>Informations générales</h2><div id="x_divEntityDesc">Le CEA est un acteur majeur</div>
    <h3>Sujet</h3><p>Conception VHDL &amp; tests</p></div><div class="ts-offer-page__cta is-bottom">Postuler</div>`;
  const text = talentsoftText(page);
  assert.ok(text.includes("Conception VHDL & tests") && !text.includes("acteur majeur") && !text.includes("Postuler"));
});

test("annonce collée depuis une page web", () => {
  const o = parsePasted(`STAGE - Calibration de circuit RF F/H
Paris, France
[Candidater](https://exemple.test/apply?pid=1)
Ajouter à la séléction des offres d'emploi
Description du poste
ID du poste
14993
Chez STMicroelectronics, nous sommes convaincus que la technologie compte.
Vous maîtrisez Cadence et MATLAB.`);
  assert.equal(o.title, "STAGE - Calibration de circuit RF F/H");
  assert.equal(o.location, "Paris");
  assert.equal(o.company, "STMicroelectronics");
  assert.equal(o.type, "Internship");
  assert.equal(o.url, "https://exemple.test/apply?pid=1");
  assert.ok(o.description.includes("Cadence") && !o.description.includes("Candidater") && !o.description.includes("Ajouter") && !o.description.includes("14993"));
  assert.equal(regionOf(o.location), "Île-de-France");
});
