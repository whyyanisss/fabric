import { test } from "node:test";
import assert from "node:assert/strict";
import { DocSync, titleFrom, type Timers } from "../src/webview/services/sync.ts";
import { createDocument, createPage, serializeDocument, parseDocument } from "../src/core/model/index.ts";
import type { WebviewMessage } from "../src/shared/protocol.ts";

const NOW = "2026-11-27T10:00:00.000Z";

/** Minuteries manuelles : `tick()` exécute ce qui est en attente. */
function fakeTimers() {
  let next = 1;
  const jobs = new Map<number, () => void>();
  const t: Timers & { tick(): void; count(): number } = {
    set: fn => { const id = next++; jobs.set(id, fn); return id; },
    clear: id => { jobs.delete(id as number); },
    tick: () => { const all = [...jobs.values()]; jobs.clear(); all.forEach(f => f()); },
    count: () => jobs.size
  };
  return t;
}

function setup() {
  const sent: WebviewMessage[] = [];
  let changes = 0;
  const timers = fakeTimers();
  const s = new DocSync(m => sent.push(m), () => changes++, 200, timers, () => NOW);
  return { s, sent, timers, changes: () => changes };
}

const edits = (sent: WebviewMessage[]) => sent.filter((m): m is Extract<WebviewMessage, { type: "edit" }> => m.type === "edit");

test("fichier vide : un document est créé et écrit immédiatement, titre tiré du nom", () => {
  const { s, sent } = setup();
  s.receive("", "uart_top.spec.json");
  assert.equal(s.state.kind, "ready");
  assert.equal(edits(sent).length, 1);
  const r = parseDocument(edits(sent)[0]!.text);
  assert.equal(r.status, "ok");
  assert.equal(r.status === "ok" && r.doc.meta.title, "uart_top");
});

test("un document valide se charge sans rien écrire", () => {
  const { s, sent } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  assert.equal(s.state.kind, "ready");
  assert.equal(sent.length, 0);
});

test("les modifications rapprochées sont regroupées en une seule écriture", () => {
  const { s, sent, timers, changes } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  for (let i = 0; i < 5; i++) s.update(d => { d.pages.push(createPage(d.settings.defaultPage, `P${i}`)); });
  assert.equal(edits(sent).length, 0);
  assert.equal(timers.count(), 1);
  assert.ok(s.dirty);
  const before = changes();
  timers.tick();
  assert.equal(edits(sent).length, 1);
  assert.equal(s.dirty, false);
  assert.equal(changes(), before + 1, "l'interface est prévenue que l'écriture est faite");
  const r = parseDocument(edits(sent)[0]!.text);
  assert.equal(r.status === "ok" && r.doc.pages.length, 6);
});

test("l'écho de notre propre écriture est ignoré", () => {
  const { s, sent, timers, changes } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  s.update(d => { d.meta.author = "moi"; });
  timers.tick();
  const before = changes();
  s.receive(edits(sent)[0]!.text, "a.spec.json");
  assert.equal(changes(), before);
});

test("une modification externe l'emporte sur une modification locale non envoyée", () => {
  const { s, sent, timers } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  s.update(d => { d.meta.author = "local"; });
  const external = createDocument("A", NOW);
  external.meta.author = "externe";
  s.receive(serializeDocument(external), "a.spec.json");
  timers.tick();
  assert.equal(edits(sent).length, 0, "la modification locale annulée ne doit pas être écrite");
  assert.equal(s.doc?.meta.author, "externe");
});

test("JSON invalide : verrouillé, aucune écriture possible, l'hôte est prévenu", () => {
  const { s, sent, timers } = setup();
  s.receive("{ cassé", "a.spec.json");
  assert.equal(s.state.kind, "locked");
  assert.equal(s.update(d => { d.meta.author = "x"; }), false);
  s.flush();
  timers.tick();
  assert.equal(edits(sent).length, 0);
  assert.deepEqual(sent.map(m => m.type), ["locked"]);
});

test("version future : verrouillé en lecture seule", () => {
  const { s, sent } = setup();
  s.receive(JSON.stringify({ ...createDocument("A", NOW), version: 42 }), "a.spec.json");
  assert.equal(s.state.kind === "locked" && s.state.reason, "newer");
  assert.equal(edits(sent).length, 0);
});

test("un fichier corrigé de l'extérieur déverrouille l'éditeur", () => {
  const { s } = setup();
  s.receive("{ cassé", "a.spec.json");
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  assert.equal(s.state.kind, "ready");
  assert.ok(s.editable);
});

test("titre tiré du nom de fichier", () => {
  assert.equal(titleFrom("fiche.spec.json"), "fiche");
  assert.equal(titleFrom(".spec.json"), "Sans titre");
});

test("annuler / rétablir : une rafale = une étape, et l'état restauré est écrit dans le fichier", () => {
  const { s, sent, timers } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  assert.equal(s.canUndo, false);
  s.update(d => { d.pages.push(createPage(d.settings.defaultPage, "P2")); });
  s.update(d => { d.pages.push(createPage(d.settings.defaultPage, "P3")); });
  timers.tick();
  s.update(d => { d.meta.author = "x"; });
  assert.ok(s.canUndo, "une modification en attente est annulable");
  assert.ok(s.undo(), "annule l'auteur (la modification en attente est d'abord écrite)");
  assert.equal(s.doc?.meta.author, "");
  assert.equal(s.doc?.pages.length, 3);
  assert.ok(s.undo());
  assert.equal(s.doc?.pages.length, 1, "les deux pages de la même rafale disparaissent ensemble");
  assert.equal(s.undo(), false);
  const last = edits(sent).at(-1)!.text;
  assert.equal(parseDocument(last).status === "ok" && (parseDocument(last) as { doc: { pages: unknown[] } }).doc.pages.length, 1);
  assert.ok(s.canRedo);
  assert.ok(s.redo());
  assert.equal(s.doc?.pages.length, 3);
  s.update(d => { d.meta.title = "B"; });
  timers.tick();
  assert.equal(s.canRedo, false, "une nouvelle modification efface les états à rétablir");
});

test("une modification externe réinitialise l'historique ; l'historique est borné", () => {
  const { s, timers } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  for (let i = 0; i < DocSync.HISTORY_MAX + 20; i++) { s.update(d => { d.meta.author = "v" + i; }); timers.tick(); }
  let n = 0;
  while (s.undo()) n++;
  assert.equal(n, DocSync.HISTORY_MAX);
  s.receive(serializeDocument(createDocument("Externe", NOW)), "a.spec.json");
  assert.equal(s.canUndo, false);
});

test("actions distinctes rapprochées : deux étapes d'annulation séparées", () => {
  const { s, timers } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  s.update(d => { d.pages.push(createPage(d.settings.defaultPage, "P2")); }, true);
  s.update(d => { d.pages.pop(); }, true); // moins de 200 ms plus tard
  timers.tick();
  assert.ok(s.undo());
  assert.equal(s.doc?.pages.length, 2, "la suppression seule est annulée");
  assert.ok(s.undo());
  assert.equal(s.doc?.pages.length, 1);
});

test("fichier mis en forme autrement (écrit à la main) : annuler / rétablir sans étape fantôme", () => {
  const { s, sent, timers } = setup();
  const raw = JSON.stringify(createDocument("A", NOW)); // une seule ligne, sans saut final : pas la forme SPEC
  s.receive(raw, "a.spec.json");
  assert.equal(sent.length, 0, "ouvrir n'écrit rien");
  s.update(d => { d.meta.author = "x"; }, true);
  timers.tick();
  assert.ok(s.undo());
  assert.equal(s.doc?.meta.author, "");
  assert.ok(s.canRedo, "l'état annulé reste rétablissable");
  assert.ok(s.redo());
  assert.equal(s.doc?.meta.author, "x");
});

test("actions répétables (même clé) fusionnées ; une autre action les sépare", () => {
  const { s, timers } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  for (let i = 0; i < 5; i++) s.update(d => { d.settings.grid.size += 1; }, "nudge");
  s.update(d => { d.meta.author = "x"; }, true);
  s.update(d => { d.settings.grid.size += 1; }, "nudge");
  timers.tick();
  assert.equal(s.historyDepth, 3, "5 flèches = 1 étape, puis l'auteur, puis 1 flèche");
  s.undo();
  assert.equal(s.doc?.settings.grid.size, 10);
  s.undo();
  assert.equal(s.doc?.meta.author, "");
  s.undo();
  assert.equal(s.doc?.settings.grid.size, 5);
});

test("normalisation au chargement : appliquée sans étape d'annulation ni écriture", () => {
  const { s, sent } = setup();
  s.receive(serializeDocument(createDocument("A", NOW)), "a.spec.json");
  s.setNormalizer(d => { d.settings.grid.size = 7; });
  assert.equal(s.doc?.settings.grid.size, 7);
  assert.equal(s.canUndo, false);
  s.flush();
  assert.equal(sent.length, 0, "rien n'est écrit tant que l'utilisateur ne modifie pas");
  s.receive(serializeDocument(createDocument("B", NOW)), "a.spec.json");
  assert.equal(s.doc?.settings.grid.size, 7, "réappliquée aux chargements suivants");
});
