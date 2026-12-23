import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { createDocument, insertPage, newId, validateDocument, type SpecDocument, type SpecObject } from "../src/core/model/index.ts";
import {
  addMaster, isCover, bindText, brokenRefs, captionProps, contentPages, fieldValues, nextLabel, relayoutDocument, setMaster, tocProps, type CaptionKind
} from "../src/core/docs/docfields.ts";
import { pageScene } from "../src/core/scene/scene.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { FONTS, FONT_BYTES } from "./fonts.ts";

const NOW = "2026-11-27T10:00:00.000Z";

function report(): { d: SpecDocument; put: (pageIdx: number, o: Partial<SpecObject> & { type: string; props: Record<string, unknown> }) => SpecObject } {
  const d = createDocument("Rapport UART", NOW);
  insertPage(d, 1); insertPage(d, 2);
  const put = (i: number, o: Partial<SpecObject> & { type: string; props: Record<string, unknown> }) => {
    const p = d.pages[i]!;
    const full: SpecObject = { id: newId("o"), page: p.id, x: 20, y: 20, w: 150, h: 10, rot: 0, locked: false, hidden: false, group: null, style: {}, ...o };
    d.objects[full.id] = full; p.order.push(full.id);
    return full;
  };
  return { d, put };
}
const h = (level: 1 | 2, t: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text: t }] });
const para = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const textObj = (...blocks: unknown[]) => ({ type: "text", props: { content: { type: "doc", content: blocks } } });
const caption = (d: SpecDocument, kind: CaptionKind, text: string) => ({ type: "caption", w: 120, props: { kind, text, label: nextLabel(d, kind) } });
const sceneText = (d: SpecDocument, i: number) => pageScene(d, d.pages[i]!, FONTS).flatMap(it => it.fragments.map(f => f.text)).join(" ");

test("pages modèles : ajoutées en fin de document, appliquées, jamais comptées ni exportées", async () => {
  const { d } = report();
  const m = addMaster(d, d.pages[0]!);
  assert.equal(d.pages.at(-1), m);
  setMaster(d, contentPages(d).map(p => p.id), m.id);
  insertPage(d, d.pages.length); // une page ajoutée APRÈS le modèle…
  relayoutDocument(d, FONTS);
  assert.equal(d.pages.at(-1)!.kind, "master", "…le modèle repasse en dernier");
  assert.equal(contentPages(d).length, 4);
  assert.deepEqual(validateDocument(d), []);
  const pdf = await PDFDocument.load(await exportPdf(d, FONT_BYTES, { date: new Date(NOW) }));
  assert.equal(pdf.getPageCount(), 4, "la page modèle n'est pas exportée");
});

test("en-tête et pied « Article » et « Cartouche » : champs remplacés, titre long coupé, dans la feuille et hors de la zone de texte, page de garde reconnue", () => {
  for (const kind of ["article", "titleblock"] as const) for (const margins of [[15, 15, 15, 15], [20, 25, 20, 25], [12, 10, 12, 10]] as const) {
    const { d, put } = report();
    put(0, textObj(h(1, "Introduction"), para("…")));
    d.meta.author = "Prénom Nom";
    const p = d.pages[0]!;
    p.margins = [...margins];
    const m = addMaster(d, p, "Modèle", kind);
    setMaster(d, [p.id], m.id);
    relayoutDocument(d, FONTS);
    assert.deepEqual(validateDocument(d), []);
    const s = sceneText(d, 0);
    for (const t of ["Introduction", "Rapport UART", ...(kind === "titleblock" ? ["Prénom Nom", "2026-11-27", "1 / 3"] : [])]) assert.ok(s.includes(t), `${t} : ${s}`);
    for (const o of m.order.map(id => d.objects[id]!)) {
      assert.ok(o.x >= 0 && o.y >= 0 && o.x + o.w <= p.size.w + 1e-6 && o.y + o.h <= p.size.h, JSON.stringify(o.props));
      assert.ok(o.y + o.h <= margins[0] || o.y >= p.size.h - margins[2], `marges ${margins} : ${o.y}`);
    }
    d.meta.title = "Conception et vérification complète d'une unité de calcul MIPS32 à pipeline superscalaire et exécution spéculative";
    const long = pageScene(d, p, FONTS).filter(it => it.fragments.some(f => f.text.includes("Conception")));
    assert.equal(long.length, 1);
    assert.equal(new Set(long[0]!.fragments.map(f => f.y)).size, 1, "une seule ligne");
    assert.ok(long[0]!.fragments.map(f => f.text).join("").endsWith("…"));
    assert.equal(isCover(d, p), false);
    put(0, { ...textObj(para("")), id: "o_garde", type: "image", x: 0, y: 0, w: p.size.w, h: p.size.h, locked: true } as never);
    assert.equal(isCover(d, p), true);
  }
});

test("champs : page, nombre de pages, titre, date, section — remplacés page par page sous la page modèle", () => {
  const { d, put } = report();
  put(0, textObj(h(1, "Introduction"), para("…")));
  put(2, textObj(h(1, "Architecture")));
  const m = addMaster(d, d.pages[0]!);
  setMaster(d, contentPages(d).map(p => p.id), m.id);
  relayoutDocument(d, FONTS);
  const p2 = sceneText(d, 1), p3 = sceneText(d, 2);
  assert.ok(p2.includes("2 / 3") && p2.includes("Rapport UART") && p2.includes("2026-11-27"), p2);
  assert.ok(p2.includes("Introduction"), "section héritée de la page précédente");
  assert.ok(p3.includes("3 / 3") && p3.includes("Architecture"), p3);
  assert.ok(!p2.includes("{{"), "plus aucun champ brut");
  assert.equal(bindText("{{inconnu}} {{ref:x}}", {}), "{{inconnu}} ??", "champ inconnu visible, renvoi cassé = ??");
});

test("légendes et renvois : numérotation dans l'ordre de lecture ; un renvoi suit sa figure quand on en insère une avant", () => {
  const { d, put } = report();
  const a = put(1, { ...caption(d, "figure", "Architecture"), y: 120 });
  const t1 = put(1, { ...caption(d, "table", "Registres"), y: 200 });
  put(2, { ...textObj(para(`Voir {{ref:${captionProps(a).label}}} et {{ref:${captionProps(t1).label}}}.`)), y: 30 });
  relayoutDocument(d, FONTS);
  assert.equal(captionProps(d.objects[a.id]!).number, 1);
  assert.ok(sceneText(d, 2).includes("Voir Figure 1 et Tableau 1."));
  // Nouvelle figure AVANT (page 1) : l'architecture devient la Figure 2, et le renvoi suit.
  put(0, { ...caption(d, "figure", "Contexte"), y: 50 });
  relayoutDocument(d, FONTS);
  assert.equal(captionProps(d.objects[a.id]!).number, 2);
  assert.ok(sceneText(d, 2).includes("Voir Figure 2 et Tableau 1."), sceneText(d, 2));
  assert.ok(sceneText(d, 1).includes("Figure 2 — "), "la légende elle-même");
  put(2, { ...textObj(para("{{ref:fig99}}")), y: 60 });
  assert.deepEqual(brokenRefs(d), ["fig99"]);
  assert.deepEqual(validateDocument(d), []);
});

test("sommaire et listes : entrées à jour (titres, figures, tableaux), avec leur page ; hauteur suivant les entrées", () => {
  const { d, put } = report();
  const toc = put(0, { type: "toc", y: 40, props: { kind: "headings", entries: [] } });
  const lof = put(0, { type: "toc", y: 100, props: { kind: "figures", entries: [] } });
  put(1, textObj(h(1, "Architecture"), h(2, "Bus mémoire")));
  put(2, textObj(h(1, "Machine à états")));
  put(2, { ...caption(d, "figure", "Diagramme d'états"), y: 150 });
  relayoutDocument(d, FONTS);
  assert.deepEqual(tocProps(d.objects[toc.id]!).entries, [
    { level: 1, text: "Architecture", page: 2 }, { level: 2, text: "Bus mémoire", page: 2 }, { level: 1, text: "Machine à états", page: 3 }
  ]);
  assert.deepEqual(tocProps(d.objects[lof.id]!).entries.map(e => [e.text, e.page]), [["Figure 1 — Diagramme d'états", 3]]);
  assert.equal(d.objects[toc.id]!.h, 18);
  const txt = sceneText(d, 0);
  assert.ok(txt.includes("Architecture") && txt.includes(". .") && txt.includes("3"), "points de conduite et numéros");
  const before = d.objects[toc.id]!.props;
  relayoutDocument(d, FONTS);
  assert.equal(d.objects[toc.id]!.props, before, "rien n'a changé : propriétés inchangées (cache)");
});

test("validation : page modèle inexistante, étiquette de légende invalide", () => {
  const { d, put } = report();
  d.pages[0]!.master = "p_absent";
  assert.ok(validateDocument(d).some(e => /page modèle inexistante/.test(e)));
  delete d.pages[0]!.master;
  put(0, { type: "caption", props: { kind: "figure", text: "x", label: "a b" } });
  assert.ok(validateDocument(d).some(e => /étiquette/.test(e)));
});

test("valeurs des champs : une par page du document, la page modèle affiche des repères", () => {
  const { d } = report();
  const m = addMaster(d, d.pages[0]!);
  const v = fieldValues(d);
  assert.equal(v.get(d.pages[0]!.id)!.page, "1");
  assert.equal(v.get(m.id)!.page, "#");
  assert.equal(v.get(d.pages[0]!.id)!.pages, "3");
});

test("PDF : en-tête et pied numérotés sur chaque page (texte réel)", async () => {
  const { d, put } = report();
  put(0, textObj(h(1, "Introduction")));
  const m = addMaster(d, d.pages[0]!);
  setMaster(d, contentPages(d).map(p => p.id), m.id);
  relayoutDocument(d, FONTS);
  const bytes = await exportPdf(d, FONT_BYTES, { date: new Date(NOW) });
  if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) return;
  const dir = mkdtempSync(join(tmpdir(), "spec-j11-"));
  try {
    const file = join(dir, "r.pdf");
    writeFileSync(file, bytes);
    const txt = execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
    // pdftotext retire les espaces fines autour de la barre : comparaison sans espaces.
    const flat = txt.replace(/\s+/g, "");
    for (const w of ["1/3", "2/3", "3/3", "RapportUART"]) assert.ok(flat.includes(w), `« ${w} »`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
