import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDocument, insertPage, newId, validateDocument, expandGroups, moveObjects, deleteObjects, copyObjects, parseClip, pasteObjects,
  duplicateObjects, groupObjects, ungroupObjects, setLocked, reorder, moveToPage, alignObjects, distributeObjects,
  type SpecDocument, type SpecObject
} from "../src/core/model/index.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function setup(n = 5): { d: SpecDocument; ids: string[] } {
  const d = createDocument("O", NOW);
  insertPage(d, 1);
  const p = d.pages[0]!;
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const o: SpecObject = { id: newId("o"), page: p.id, type: "text", x: 10 + i * 20, y: 10 + i * 5, w: 15, h: 8, rot: 0, locked: false, hidden: false, group: null, props: { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `T${i}` }] }] } }, style: {} };
    d.objects[o.id] = o;
    p.order.push(o.id);
    ids.push(o.id);
  }
  return { d, ids };
}
const valid = (d: SpecDocument) => assert.deepEqual(validateDocument(d), []);

test("groupe : créer, sélection étendue au groupe, dégrouper", () => {
  const { d, ids } = setup();
  const g = groupObjects(d, [ids[3]!, ids[1]!])!;
  assert.deepEqual(d.groups[g]!.members, [ids[1], ids[3]], "membres dans l'ordre d'empilement");
  assert.deepEqual(expandGroups(d, [ids[3]!, ids[0]!]), [ids[1], ids[3], ids[0]]);
  valid(d);
  const g2 = groupObjects(d, [ids[1]!, ids[2]!])!;
  assert.equal(d.groups[g], undefined, "l'ancien groupe est fusionné");
  assert.deepEqual(d.groups[g2]!.members, [ids[1], ids[2], ids[3]]);
  ungroupObjects(d, [ids[2]!]);
  assert.deepEqual(d.groups, {});
  assert.ok(ids.every(id => d.objects[id]!.group === null));
  assert.equal(groupObjects(d, [ids[0]!]), null, "un seul objet : pas de groupe");
  valid(d);
});

test("groupe refusé entre deux pages", () => {
  const { d, ids } = setup();
  moveToPage(d, [ids[4]!], d.pages[1]!.id, 0, 0);
  assert.equal(groupObjects(d, [ids[0]!, ids[4]!]), null);
  valid(d);
});

test("déplacer : les objets verrouillés ne bougent pas", () => {
  const { d, ids } = setup();
  setLocked(d, [ids[1]!], true);
  moveObjects(d, ids.slice(0, 2), 5, -3);
  assert.deepEqual([d.objects[ids[0]!]!.x, d.objects[ids[0]!]!.y], [15, 7]);
  assert.deepEqual([d.objects[ids[1]!]!.x, d.objects[ids[1]!]!.y], [30, 15]);
});

test("supprimer : retiré de la page et des groupes ; groupe dissous sous deux membres", () => {
  const { d, ids } = setup();
  const g = groupObjects(d, [ids[0]!, ids[1]!])!;
  deleteObjects(d, [ids[0]!]);
  assert.equal(d.groups[g], undefined);
  assert.equal(d.objects[ids[1]!]!.group, null);
  assert.ok(!d.pages[0]!.order.includes(ids[0]!));
  valid(d);
});

test("copier / coller : nouveaux ids, groupes renommés, décalage, premier plan, JSON transportable", () => {
  const { d, ids } = setup();
  groupObjects(d, [ids[0]!, ids[1]!]);
  setLocked(d, [ids[2]!], true);
  const clip = copyObjects(d, [ids[0]!, ids[2]!]); // ids[0] entraîne son groupe
  assert.equal(clip.objects.length, 3);
  const back = parseClip(JSON.stringify(clip))!;
  assert.ok(back);
  assert.equal(parseClip("du texte"), null);
  const created = pasteObjects(d, back, d.pages[1]!.id, 5, 5);
  assert.equal(created.length, 3);
  const p2 = d.pages[1]!;
  assert.deepEqual(p2.order, created);
  const [a, b, c] = created.map(id => d.objects[id]!);
  assert.equal(a!.x, d.objects[ids[0]!]!.x + 5);
  assert.ok(a!.group && a!.group === b!.group && !Object.values(ids).includes(a!.id));
  assert.equal(c!.locked, false, "les objets collés sont déverrouillés");
  valid(d);
});

test("dupliquer sur place, décalé", () => {
  const { d, ids } = setup();
  const n = duplicateObjects(d, [ids[2]!], 4, 4);
  assert.equal(n.length, 1);
  assert.equal(d.pages[0]!.order.at(-1), n[0]);
  assert.equal(d.objects[n[0]!]!.y, d.objects[ids[2]!]!.y + 4);
  valid(d);
});

test("ordre d'empilement : premier plan, arrière-plan, d'un cran", () => {
  const { d, ids } = setup(4);
  const order = () => d.pages[0]!.order.map(id => ids.indexOf(id));
  reorder(d, [ids[0]!, ids[2]!], "front");
  assert.deepEqual(order(), [1, 3, 0, 2]);
  reorder(d, [ids[2]!], "back");
  assert.deepEqual(order(), [2, 1, 3, 0]);
  reorder(d, [ids[2]!], "forward");
  assert.deepEqual(order(), [1, 2, 3, 0]);
  reorder(d, [ids[0]!], "backward");
  assert.deepEqual(order(), [1, 2, 0, 3]);
  reorder(d, [ids[1]!], "backward");
  assert.deepEqual(order(), [1, 2, 0, 3], "déjà au fond : inchangé");
  valid(d);
});

test("changer de page : groupes déplacés en entier, au premier plan", () => {
  const { d, ids } = setup();
  groupObjects(d, [ids[0]!, ids[1]!]);
  moveToPage(d, [ids[1]!], d.pages[1]!.id, -5, 10);
  assert.deepEqual(d.pages[1]!.order, [ids[0], ids[1]]);
  assert.equal(d.objects[ids[0]!]!.page, d.pages[1]!.id);
  assert.equal(d.objects[ids[0]!]!.y, 20);
  valid(d);
});

test("aligner et répartir les objets (verrouillés exclus)", () => {
  const { d, ids } = setup(4);
  setLocked(d, [ids[3]!], true);
  alignObjects(d, ids, "top");
  assert.deepEqual(ids.slice(0, 3).map(id => d.objects[id]!.y), [10, 10, 10]);
  assert.equal(d.objects[ids[3]!]!.y, 25);
  d.objects[ids[1]!]!.x = 20;
  distributeObjects(d, ids.slice(0, 3), "h");
  const xs = ids.slice(0, 3).map(id => d.objects[id]!.x);
  assert.equal(xs[0], 10);
  assert.ok(Math.abs((xs[1]! - (xs[0]! + 15)) - (xs[2]! - (xs[1]! + 15))) < 1e-9);
});

test("déplacer : coordonnées arrondies au 1/10 000 mm, sans résidus flottants", () => {
  const { d, ids } = setup(1);
  const o = d.objects[ids[0]!]!;
  o.y = 0.1;
  moveObjects(d, ids, 0, 0.2);
  assert.equal(o.y, 0.3); // 0.1 + 0.2 = 0.30000000000000004 sans arrondi
  moveObjects(d, ids, 1 / 3, 0);
  assert.equal(o.x, 10.3333);
});
