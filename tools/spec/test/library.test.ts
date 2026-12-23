import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDocument, deleteObjects, newId, serializeDocument, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import { parseDocument } from "../src/core/model/document.ts";
import { blockProps } from "../src/core/blocks/blocks.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { connectorProps, createConnector, relayoutConnectors } from "../src/core/connectors/connectors.ts";
import { plainDoc } from "../src/core/text/index.ts";
import {
  bind, componentFromSelection, forgetComponent, instantiate, keyOf, newerVersions, paramValues, pruneComponents, reresolve, upgradeInstances,
  validateComponent, withComponent, withoutComponent, type ComponentDef, type Library
} from "../src/core/library/library.ts";
import { objectItem } from "../src/core/scene/scene.ts";
import { FONTS } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";
const BUILTIN = JSON.parse(readFileSync("test/fixtures/parametric.speclib.json", "utf8")) as Library; // composants paramétrés de test (le catalogue de blocs a pris la place des intégrés)
const def = (id: string) => BUILTIN.components.find(c => c.id === id)!;

function newDoc(): { d: SpecDocument; page: string; put: (o: SpecObject) => SpecObject } {
  const d = createDocument("Bib", NOW);
  const page = d.pages[0]!.id;
  return { d, page, put: o => { o.page = page; d.objects[o.id] = o; d.pages[0]!.order.push(o.id); return o; } };
}

test("bibliothèque intégrée : définitions valides", () => {
  assert.equal(BUILTIN.format, "spec-library");
  for (const c of BUILTIN.components) assert.deepEqual(validateComponent(c, c.id), [], c.id);
});

test("liaisons : paramètres, expressions simples, rien d'autre n'est évalué", () => {
  const v = { width: 8, depth: 16, nom: "uart" };
  assert.equal(bind("{{depth}} × {{width}}", v), "16 × 8");
  assert.equal(bind("[{{width-1}}:0]", v), "[7:0]");
  assert.equal(bind("{{ (width+1)*2 }}", v), "18");
  assert.equal(bind("{{nom}}_tx", v), "uart_tx");
  assert.equal(bind("{{inconnu}}", v), "{{inconnu}}");
  assert.equal(bind("{{alert(1)}}", v), "{{alert(1)}}");
  assert.deepEqual(paramValues(def("builtin:fifo"), { width: "12" }), { depth: 16, width: 12 });
});

test("composant bloc : ports résolus, identifiants stables quand les paramètres changent (les fils restent accrochés)", () => {
  const { d, page, put } = newDoc();
  const add = put(instantiate(d, def("builtin:adder"), page, 40, 40, FONTS, { width: 16 }));
  const p = blockProps(add);
  assert.equal(p.title, "a1", "nom d'instance numéroté");
  assert.deepEqual(p.ports.map(x => [x.name, x.width]), [["a", 16], ["b", 16], ["y", 17]]);
  assert.ok(keyOf(def("builtin:adder")) in d.components, "définition copiée dans le document");
  const out = put(createBlock("output", page, 100, 40, FONTS, { doc: d }));
  const w = put(createConnector(d, newId("o"), page, { obj: add.id, port: p.ports[2]!.id }, { obj: out.id, port: blockProps(out).ports[0]!.id }));
  reresolve(add, def("builtin:adder"), { width: 4 }, FONTS);
  relayoutConnectors(d);
  assert.equal(blockProps(add).ports[2]!.width, 5);
  assert.equal(blockProps(add).title, "a1", "le nom d'instance est gardé");
  assert.ok("obj" in connectorProps(w).from, "le fil est toujours accroché au port y");
  assert.deepEqual(validateDocument(d), []);
});

test("composant composite : objets liés aux paramètres, rendu comme un seul objet", () => {
  const { d, page, put } = newDoc();
  const tb = put(instantiate(d, def("builtin:titleblock"), page, 100, 250, FONTS, { titre: "Contrôleur UART" }));
  assert.equal(tb.type, "instance");
  assert.equal(tb.w, 90);
  const it = objectItem(tb, FONTS)!;
  const text = it.fragments.map(f => f.text).join(" ");
  assert.ok(text.includes("Contrôleur") && text.includes("Auteur") && text.includes("A"), text);
  assert.ok(it.paths.length >= 3, "cadre et traits");
  assert.ok(it.paths.every(p => /^[MLCZ0-9 .\-e]+$/.test(p.d)), "chemins M/L/C/Z après transformation");
  assert.deepEqual(validateDocument(d), []);
});

test("sélection → composant : textes changés en paramètres, objets ramenés au coin, fils internes figés", () => {
  const { d, page, put } = newDoc();
  const box = put({ id: newId("o"), page, type: "shape", x: 50, y: 60, w: 40, h: 20, rot: 0, locked: false, hidden: false, group: null, props: { shape: "rect", label: plainDoc("Capteur") }, style: {} });
  const r = put(createBlock("reg", page, 110, 60, FONTS, { doc: d }));
  const txt = put({ id: newId("o"), page, type: "text", x: 50, y: 85, w: 40, h: 6, rot: 0, locked: false, hidden: false, group: null, props: { content: plainDoc("Note") }, style: {} });
  const wire = put(createConnector(d, newId("o"), page, { obj: box.id, anchor: { side: "right", t: 0.5 } }, { obj: r.id, port: blockProps(r).ports[0]!.id }));
  const c = componentFromSelection(d, [box.id, r.id, txt.id], "Chaîne capteur", "user:chainecapteur");
  assert.deepEqual(validateComponent(c, "c"), []);
  assert.deepEqual(c.params.map(p => p.default), ["Capteur", "r1", "Note"]);
  const objs = c.composite!.objects;
  assert.equal(objs.length, 4, "trois objets et le fil interne");
  assert.ok(Math.min(...objs.map(o => o.x)) === 0 && Math.min(...objs.map(o => o.y)) === 0, "ramenés au coin");
  const cw = objs.find(o => o.type === "connector")!;
  assert.ok("x" in connectorProps(cw).from && "x" in connectorProps(cw).to, "fil figé en points libres");
  void wire;
  // Réutilisé avec d'autres valeurs.
  const { d: d2, page: p2, put: put2 } = newDoc();
  const inst = put2(instantiate(d2, c, p2, 20, 20, FONTS, { t1: "Thermocouple" }));
  assert.ok(objectItem(inst, FONTS)!.fragments.some(f => f.text === "Thermocouple"));
  assert.deepEqual(validateDocument(d2), []);
});

test("composant réutilisé dans un second document : la copie embarquée suffit (sans bibliothèque)", () => {
  const { d, page, put } = newDoc();
  const c = componentFromSelection(d, [put(createBlock("reg", page, 20, 20, FONTS, { doc: d })).id], "Mon registre", "user:monregistre");
  // Document B : instance du composant, enregistré puis relu sans aucune bibliothèque.
  const { d: b, page: pb, put: putB } = newDoc();
  putB(instantiate(b, c, pb, 30, 30, FONTS));
  const reread = parseDocument(serializeDocument(b));
  assert.equal(reread.status, "ok", JSON.stringify(reread).slice(0, 300));
  if (reread.status === "ok") {
    assert.ok("user:monregistre@1" in reread.doc.components);
    const o = Object.values(reread.doc.objects)[0] as SpecObject;
    assert.ok(objectItem(o, FONTS)!.fragments.length > 0);
  }
});

test("versions : nouvelle version signalée, mise à jour des instances (paramètres gardés), copies inutiles retirées", () => {
  const { d, page, put } = newDoc();
  const v1 = def("builtin:counter");
  const o = put(instantiate(d, v1, page, 20, 20, FONTS, { width: 12 }));
  const v2: ComponentDef = { ...v1, version: 2, block: { ...v1.block!, subtitle: "{{width}} bits, v2" } };
  const libs = [{ scope: "builtin" as const, name: "x", components: [v2] }];
  const up = newerVersions(d, libs);
  assert.deepEqual(up.map(u => [u.key, u.def.version]), [["builtin:counter@1", 2]]);
  assert.equal(upgradeInstances(d, up[0]!.key, v2, FONTS), 1);
  assert.equal(blockProps(o).subtitle, "12 bits, v2");
  assert.deepEqual(Object.keys(d.components), ["builtin:counter@2"]);
  assert.deepEqual(newerVersions(d, libs), []);
  deleteObjects(d, [o.id]);
  pruneComponents(d);
  assert.deepEqual(d.components, {});
});

test("fichier de bibliothèque : ajout, remplacement par une version plus haute seulement", () => {
  const a: ComponentDef = { id: "user:x", version: 1, name: "X", category: "custom", params: [], template: "composite", composite: { w: 1, h: 1, objects: [] } };
  let lib = withComponent(null, "Perso", a);
  assert.equal(lib.components.length, 1);
  lib = withComponent(lib, "Perso", { ...a, version: 3 });
  assert.equal(lib.components[0]!.version, 3);
  lib = withComponent(lib, "Perso", { ...a, version: 2 });
  assert.equal(lib.components[0]!.version, 3, "une version plus ancienne ne remplace pas");
});

test("validation : composant absent, clé incohérente, définition incomplète", () => {
  const { d, page, put } = newDoc();
  put(instantiate(d, def("builtin:titleblock"), page, 10, 10, FONTS));
  const key = Object.keys(d.components)[0]!;
  const save = d.components[key];
  d.components["builtin:autre@1"] = save;
  assert.ok(validateDocument(d).some(e => /clé attendue/.test(e)));
  delete d.components["builtin:autre@1"];
  delete d.components[key];
  assert.ok(validateDocument(d).some(e => /composant absent/.test(e)));
  assert.ok(validateComponent({ id: "x", version: 0 }, "c").length >= 3);
});

test("modèles de documents : chaque modèle donne un document valide, structuré (pages, textes, tableaux, schémas)", async () => {
  const { DOCUMENT_TEMPLATES } = await import("../src/core/library/docTemplates.ts");
  assert.equal(DOCUMENT_TEMPLATES.length, 6);
  for (const t of DOCUMENT_TEMPLATES) {
    const d = t.build("UART", FONTS);
    assert.deepEqual(validateDocument(d), [], t.id);
    const types = new Set(Object.values(d.objects).map(o => o.type));
    assert.ok(types.has("text") && (types.has("table") || ["cours", "td", "fiche"].includes(t.id)), `${t.id} : ${[...types]}`);
    assert.ok(Object.values(d.objects).filter(o => o.type === "connector").every(o => connectorProps(o).points.length >= 2), "fils routés");
  }
});

test("supprimer un composant : retiré du fichier, le reste intact ; copie du document gardée tant qu'elle sert", () => {
  const a: ComponentDef = { id: "user:x", version: 1, name: "X", category: "custom", params: [], template: "composite", composite: { w: 1, h: 1, objects: [] } };
  const odd = { note: "illisible mais gardé" } as unknown as ComponentDef;
  const lib: Library = { format: "spec-library", version: 1, name: "Perso", components: [a, { ...a, id: "user:y" }, odd, { ...a, version: 2 }] };
  const r = withoutComponent(lib, "user:x");
  assert.deepEqual(r.lib.components.map(c => c.id), ["user:y", undefined]);
  assert.deepEqual(r.removed.map(c => c.version), [1, 2]);
  assert.equal(lib.components.length, 4, "l'original n'est pas modifié");

  const { d, page, put } = newDoc(), o = put(instantiate(d, def("builtin:titleblock"), page, 10, 10, FONTS)), key = Object.keys(d.components)[0]!;
  assert.equal(forgetComponent(d, "builtin:titleblock"), false);
  assert.ok(d.components[key]);
  delete d.objects[o.id]; d.pages[0]!.order = [];
  assert.equal(forgetComponent(d, "builtin:titleblock"), true);
  assert.deepEqual(d.components, {});
});
