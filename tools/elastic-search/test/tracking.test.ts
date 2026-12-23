import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFile, writeFile } from "../src/core/file.ts";
import { toFollowUp, toOffer } from "../src/core/offers.ts";
import { DEFAULT_WATCHED, offersOf, published, watchedFor } from "../src/core/tracking.ts";

const offer = (extra: object) => toOffer({ id: "a", title: "x", ...extra })!;

test("un ancien fichier reçoit les entreprises de départ ; une liste vidée reste vide", () => {
  assert.equal(parseFile(JSON.stringify({ version: 2, offers: [] })).watched.length, DEFAULT_WATCHED.length);
  assert.equal(parseFile(JSON.stringify({ version: 2, offers: [], watched: [] })).watched.length, 0);
});

test("le suivi d'une candidature survit à l'enregistrement", () => {
  const f = parseFile(JSON.stringify({ offers: [{ id: "a", title: "x", status: "accepte", cv: "C:/cv.pdf", contact: "RH", nextOn: "2026-12-22", history: [{ on: "2026-12-01", status: "postule" }] }] }));
  assert.deepEqual(parseFile(writeFile(f)), f);
  assert.equal(f.offers[0]!.cv, "C:/cv.pdf");
  assert.equal(f.offers[0]!.status, "accepte");
});

test("relance : la date choisie prime sur les dix jours", () => {
  const sent = { status: "postule", appliedOn: "2026-12-01" };
  assert.equal(toFollowUp(offer(sent), "2026-12-19"), true);
  assert.equal(toFollowUp(offer({ ...sent, nextOn: "2026-12-30" }), "2026-12-19"), false);
  assert.equal(toFollowUp(offer({ status: "entretien", nextOn: "2026-12-19" }), "2026-12-19"), true);
});

test("entreprises : filtre par profil et rattachement des offres", () => {
  assert.ok(watchedFor(DEFAULT_WATCHED, "C").every(x => x.tracks.includes("C")));
  const offers = [offer({ company: "Thales Alenia Space" }), offer({ company: "Stellantis" })];
  assert.equal(offersOf("Thales", offers).length, 1);
  assert.equal(offersOf("ST", offers).length, 0);
});

test("date de publication lisible", () => {
  assert.equal(published("2026-12-19", "2026-12-19"), "aujourd'hui");
  assert.equal(published("2026-12-16", "2026-12-19"), "il y a 3 j");
  assert.equal(published("", "2026-12-19"), "");
});

test("intitulé court : contrat en tête et H/F retirés, le reste intact", async () => {
  const { shortTitle } = await import("../src/core/offers.ts");
  for (const [long, short] of [
    ["[STAGE] Elsignal, plateforme FPGA/SoC", "Elsignal, plateforme FPGA/SoC"],
    ["STAGE – Développement d’une fonction sur FPGA – F/H", "Développement d’une fonction sur FPGA"],
    ["Stage - Développement logiciel embarqué (NPU)", "Développement logiciel embarqué (NPU)"],
    ["Ingénieur FPGA (H/F)", "Ingénieur FPGA"], ["Hardware Engineer (m/f/d)", "Hardware Engineer"], ["Ingénieur H/F Radar", "Ingénieur Radar"],
    ["Stage Ingénieur Prototypage FPGA", "Stage Ingénieur Prototypage FPGA"], ["Stage-dating électronique", "Stage-dating électronique"], ["Stage", "Stage"], ["H/F", "H/F"]
  ]) assert.equal(shortTitle(long!), short);
});
