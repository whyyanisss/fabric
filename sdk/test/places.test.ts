import assert from "node:assert/strict";
import test from "node:test";
import { Places, findTitle, linkTo, placesOf, readAt, readLink } from "../places.ts";

const h = (text: string, level = 1) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const doc = JSON.stringify({
  pages: [{ id: "a", kind: "page", order: ["t", "c2", "c1"] }, { id: "b", kind: "page", order: [], continues: "t" }, { id: "m", kind: "master", order: ["x"] }],
  objects: {
    t: { type: "text", x: 0, y: 0, props: { flow: true, breaks: [[200, 2]], content: { content: [h("Caches"), { type: "paragraph" }, h("Écriture différée", 2), h("{{title}}")] } } },
    c1: { type: "caption", x: 0, y: 50, props: { kind: "figure", text: "Un cache", label: "fig1" } },
    c2: { type: "caption", x: 0, y: 90, props: { kind: "figure", text: "", label: "fig2" } },
    x: { type: "text", x: 0, y: 0, props: { content: { content: [h("Modèle")] } } }
  }
});

test("titres et légendes, avec leur page et leur numéro", () => {
  assert.deepEqual(placesOf(doc).map(p => [p.text, p.page, p.at]), [["Caches", 1, "t:Caches"], ["Écriture différée", 2, "t:Écriture différée"], ["Figure 1 · Un cache", 1, "c:fig1"], ["Figure 2", 1, "c:fig2"]]);
  assert.deepEqual(placesOf("{"), []);
});

test("adresses et liens : aller-retour, y compris # et accents", () => {
  assert.deepEqual(readAt("p:3@120"), { kind: "page", page: 3, y: 120 });
  assert.deepEqual(readAt("t:C # et @"), { kind: "title", text: "C # et @" });
  assert.equal(readAt("z"), null);
  assert.deepEqual(readLink(linkTo("spec/S1/ARCHI à lire.spec.json", "t:L#1 (é)")), { rel: "spec/S1/ARCHI à lire.spec.json", at: "t:L#1 (é)" });
  assert.deepEqual(readLink(linkTo("", "c:fig1")), { rel: "", at: "c:fig1" });
  assert.equal(readLink("https://a.b"), null);
  assert.equal(findTitle([{ text: "Les caches" }, { text: "Caches" }], "caches")!.text, "Caches");
});

test("index : un fichier inchangé n'est pas relu", async () => {
  let reads = 0, time = 1;
  const p = new Places({ readText: async () => { reads++; return doc; }, mtimes: async f => f.map(() => time) });
  await p.of(["a.spec.json", "b.cell.json"]); await p.of(["a.spec.json"]);
  assert.equal(reads, 1);
  time = 2; assert.equal((await p.of(["a.spec.json"])).get("a.spec.json")!.length, 4);
  assert.equal(reads, 2);
});
