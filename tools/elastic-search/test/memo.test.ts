import { test } from "node:test";
import assert from "node:assert/strict";
import { perObject, perText } from "../src/core/memo.ts";
import { contractOf, toOffer, type Offer } from "../src/core/offers.ts";
import { Index } from "../src/core/search.ts";
import { skillsOf } from "../src/core/sesi.ts";

const offer = (id: string, title: string, description = ""): Offer => toOffer({ id, title, company: "Acme", description })!;

test("résultat gardé tant que les champs lus ne changent pas", () => {
  let n = 0;
  const f = perObject<{ a: string; b: string }, string>(["a"], o => { n++; return o.a.toUpperCase(); });
  const o = { a: "x", b: "1" };
  assert.deepEqual([f(o), f(o)], ["X", "X"]);
  o.b = "2";
  f(o);
  assert.equal(n, 1, "un champ qui n'est pas lu ne relance rien");
  o.a = "y";
  assert.equal(f(o), "Y");
  assert.equal(n, 2);
  let m = 0;
  const g = perText(s => { m++; return s.length || undefined; });
  assert.deepEqual([g(""), g(""), g("abc"), g("abc")], [undefined, undefined, 3, 3]);
  assert.equal(m, 2, "un résultat vide est gardé aussi");
});

test("une offre modifiée sur place est relue", () => {
  const o = offer("1", "Ingénieur", "VHDL et FPGA");
  assert.deepEqual(skillsOf(o).map(s => s.label), ["VHDL", "FPGA"]);
  assert.equal(contractOf(o), "Contrat à vérifier");
  o.title = "Stage";
  o.description = "Noyau Linux";
  assert.deepEqual(skillsOf(o).map(s => s.label), ["Noyau Linux / drivers"]);
  assert.equal(contractOf(o), "Stage");
});

test("index mis à jour : mêmes réponses et mêmes notes qu'un index neuf", () => {
  const list = [offer("1", "Stage FPGA", "VHDL sur Vivado"), offer("2", "Développeur noyau", "drivers Linux"), offer("3", "Ingénieur radio", "couche physique")];
  const index = new Index(list);
  const same = (what: string) => {
    const fresh = new Index(list.map(o => ({ ...o })));
    for (const q of ["", "fpga", "linux", "radio", "-linux", "\"couche physique\"", "vivad", "zephyr", "statut:postulé"]) {
      const flat = (i: Index) => i.search(q).map(h => [h.offer.id, h.score]);
      assert.deepEqual(flat(index), flat(fresh), `${what} : « ${q} »`);
    }
  };
  list[0]!.status = "postule";
  index.update(list);
  same("statut changé");
  list[1]!.description = "Zephyr sur microcontrôleur";
  list[2]!.notes = "appeler la radio";
  index.update(list);
  same("textes changés");
  assert.deepEqual(index.search("linux").map(h => h.offer.id), [], "les anciens mots ne répondent plus");
  list.push(offer("4", "Architecte FPGA", "Linux embarqué"));
  index.update(list);
  same("ajout dans la même liste");
  list.splice(0, 1);
  index.update(list);
  same("retrait");
  index.update([]);
  assert.deepEqual(index.search(""), []);
});

test("fusion : une offre inchangée reste le même objet, une offre complétée devient un autre", async () => {
  const { merge, parseOffers } = await import("../src/core/offers.ts");
  const [a, b] = parseOffers(JSON.stringify([{ id: "1", title: "FPGA", company: "A", description: "texte" }, { id: "2", title: "SoC", company: "B" }])) as [never, never];
  const r = merge([a, b], [{ ...(b as object), id: "3", description: "complété" } as never]);
  assert.equal(r.offers[0], a);
  assert.notEqual(r.offers[1], b);
  assert.deepEqual([r.enriched, r.added, r.offers[1]!.description, (b as { description: string }).description], [1, 0, "complété", ""]);
});
