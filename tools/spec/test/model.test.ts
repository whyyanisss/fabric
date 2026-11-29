import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDocument, parseDocument, serializeDocument, validateDocument, pageSize, createPage, newId, ID_PATTERN,
  type SpecDocument, type SpecObject
} from "../src/core/model/index.ts";

const NOW = "2026-11-27T10:00:00.000Z";
const fresh = (): SpecDocument => createDocument("Test", NOW);

function rect(doc: SpecDocument, over: Partial<SpecObject> = {}): SpecObject {
  const page = doc.pages[0]!;
  const o: SpecObject = { id: newId("o"), page: page.id, type: "shape", x: 10, y: 20, w: 30, h: 15, rot: 0, locked: false, hidden: false, group: null, props: { shape: "rect" }, style: {}, ...over };
  doc.objects[o.id] = o;
  page.order.push(o.id);
  return o;
}

test("un nouveau document est valide : une page A4 portrait, marges 15 mm, grille 5 mm", () => {
  const d = fresh();
  assert.deepEqual(validateDocument(d), []);
  assert.equal(d.pages.length, 1);
  assert.deepEqual(d.pages[0]!.size, { w: 210, h: 297 });
  assert.deepEqual(d.pages[0]!.margins, [15, 15, 15, 15]);
  assert.equal(d.settings.grid.size, 5);
});

test("formats de page et orientation", () => {
  assert.deepEqual(pageSize("A4", "landscape"), { w: 297, h: 210 });
  assert.deepEqual(pageSize("A3", "portrait"), { w: 297, h: 420 });
  assert.deepEqual(createPage({ size: "custom", orientation: "portrait", margins: [0, 0, 0, 0] }, "P", { w: 500, h: 120 }).size, { w: 500, h: 120 });
  assert.throws(() => createPage({ size: "custom", orientation: "portrait", margins: [0, 0, 0, 0] }, "P"));
});

test("les ids sont stables, préfixés et uniques", () => {
  const ids = new Set(Array.from({ length: 2000 }, () => newId("o")));
  assert.equal(ids.size, 2000);
  for (const id of ids) assert.match(id, ID_PATTERN);
});

test("sérialiser puis relire redonne le même document, et le texte est déterministe", () => {
  const d = fresh();
  rect(d);
  const t1 = serializeDocument(d);
  const r = parseDocument(t1);
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  assert.deepEqual(r.doc, d);
  assert.equal(r.migratedFrom, null);
  assert.equal(serializeDocument(r.doc), t1);
  assert.ok(t1.endsWith("}\n"));
});

test("la géométrie est arrondie à 0,01 mm, les propriétés libres ne le sont jamais", () => {
  const d = fresh();
  const o = rect(d, { x: 10.123456, y: -0.0001, w: 33.335, props: { ratio: 0.123456 } });
  const back = JSON.parse(serializeDocument(d));
  assert.equal(back.objects[o.id].x, 10.12);
  assert.equal(back.objects[o.id].y, 0);
  assert.ok(!Object.is(back.objects[o.id].y, -0));
  assert.equal(back.objects[o.id].props.ratio, 0.123456);
});

test("fichier vide → document à créer ; JSON invalide → refus explicite", () => {
  assert.equal(parseDocument("  \n").status, "empty");
  const r = parseDocument("{ pas du json");
  assert.equal(r.status, "invalid-json");
});

test("un autre format ou une version absente est refusé", () => {
  const r1 = parseDocument(JSON.stringify({ format: "venturi", version: 2 }));
  assert.equal(r1.status, "invalid");
  const r2 = parseDocument(JSON.stringify({ format: "spec" }));
  assert.equal(r2.status, "invalid");
});

test("une version future est détectée (lecture seule)", () => {
  const d = { ...fresh(), version: 99 };
  const r = parseDocument(JSON.stringify(d));
  assert.deepEqual(r, { status: "newer", version: 99 });
});

/** Chaque cas casse UNE règle et vérifie que l'erreur pointe le bon chemin. */
const broken: [string, (d: SpecDocument) => void, RegExp][] = [
  ["aucune page", d => { d.pages = []; }, /\$\.pages : le document doit contenir au moins une page/],
  ["page en double", d => { d.pages.push({ ...d.pages[0]!, order: [] }); }, /id de page en double/],
  ["taille de page nulle", d => { d.pages[0]!.size.w = 0; }, /\$\.pages\[0\]\.size\.w/],
  ["marges incomplètes", d => { (d.pages[0]!.margins as number[]).pop(); }, /\$\.pages\[0\]\.margins/],
  ["format inconnu", d => { (d.pages[0] as { format: string }).format = "B5"; }, /\$\.pages\[0\]\.format/],
  ["coordonnée non finie", d => { rect(d).x = Number.NaN; }, /\.x : nombre fini attendu/],
  ["largeur négative", d => { rect(d).w = -1; }, /\.w : doit être entre 0/],
  ["objet sur une page inexistante", d => { rect(d).page = "p_inconnue"; }, /\.page : page inexistante/],
  ["objet absent de l'ordre d'empilement", d => { const o = rect(d); d.pages[0]!.order = d.pages[0]!.order.filter(i => i !== o.id); }, /absent de l'ordre d'empilement/],
  ["ordre qui référence un objet inexistant", d => { d.pages[0]!.order.push("o_fantome"); }, /objet "o_fantome" inexistant/],
  ["objet empilé deux fois", d => { const o = rect(d); d.pages[0]!.order.push(o.id); }, /présent plusieurs fois/],
  ["clé et id différents", d => { const o = rect(d); o.id = "o_autre"; }, /\.id : doit être égal à sa clé/],
  ["groupe inexistant", d => { rect(d).group = "g_x"; }, /\.group : groupe inexistant/],
  ["groupe incohérent", d => {
    const a = rect(d), b = rect(d);
    d.groups.g_1 = { id: "g_1", members: [a.id, b.id], locked: false };
    a.group = "g_1";
  }, /ne référence pas ce groupe/],
  ["ressource hors du document", d => { d.assets.a_1 = { id: "a_1", mime: "image/png", path: "../secret.png" }; }, /chemin relatif au document/]
];

for (const [name, breakIt, expected] of broken) {
  test(`validation refuse : ${name}`, () => {
    const d = fresh();
    breakIt(d);
    const errors = validateDocument(d);
    assert.ok(errors.some(e => expected.test(e)), `attendu ${expected}, obtenu :\n${errors.join("\n")}`);
    assert.equal(parseDocument(JSON.stringify(d)).status, "invalid");
  });
}

test("un groupe cohérent est accepté", () => {
  const d = fresh();
  const a = rect(d), b = rect(d);
  d.groups.g_1 = { id: "g_1", members: [a.id, b.id], locked: false };
  a.group = b.group = "g_1";
  assert.deepEqual(validateDocument(d), []);
});

test("un objet texte au contenu non conforme rend le document invalide", () => {
  const d = fresh();
  rect(d, { type: "text", props: { content: { type: "doc", content: [{ type: "heading", attrs: { level: 9 } }] } } });
  assert.ok(validateDocument(d).some(e => /props\.content\.content\[0\]\.attrs\.level/.test(e)));
  const ok = fresh();
  rect(ok, { type: "text", props: { content: { type: "doc", content: [{ type: "paragraph" }] } } });
  assert.deepEqual(validateDocument(ok), []);
});
