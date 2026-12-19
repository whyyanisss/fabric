import { test } from "node:test";
import assert from "node:assert/strict";
import fontkit from "@pdf-lib/fontkit";
import { readFileSync } from "node:fs";
import { chooseFaces, docFamilies } from "../src/core/text/fonts.ts";
import { familyBytes, readFaceInfo, scanFonts, sfntFromWoff } from "../src/export/fontScan.ts";
import { createDocument, parseDocument, serializeDocument } from "../src/core/model/document.ts";
import { validateDocument } from "../src/core/model/validate.ts";
import { exportPdf } from "../src/export/pdf.ts";
import { metricsFromBytes, readFontBytes } from "../src/export/fontsNode.ts";

test("choix des fichiers : même style, graisse la plus proche ; famille sans italique ni demi-gras", () => {
  const faces = [{ weight: 400, italic: false }, { weight: 700, italic: false }, { weight: 400, italic: true }];
  const c = chooseFaces(faces, "sans");
  assert.equal(c["sans-regular"], faces[0]);
  assert.equal(c["sans-semibold"], faces[1], "600 → 700 (le plus proche)");
  assert.equal(c["sans-bolditalic"], faces[2], "italique d'abord, même sans gras italique");
  assert.equal(Object.keys(c).length, 6);
  const m = chooseFaces([{ weight: 400, italic: false }], "mono");
  assert.deepEqual(Object.keys(m).sort(), ["mono-bold", "mono-bolditalic", "mono-italic", "mono-regular"]);
});

test("lecture de l'en-tête : famille, style, graisse, italique, chasse fixe (WOFF)", () => {
  const f = readFaceInfo("media/fonts/IBMPlexSans-SemiBoldItalic.woff")!;
  assert.equal(f.family, "IBM Plex Sans");
  assert.equal(f.weight, 600);
  assert.equal(f.italic, true);
  assert.equal(f.mono, false);
  assert.equal(readFaceInfo("media/fonts/IBMPlexMono-Regular.woff")!.mono, true);
  assert.equal(readFaceInfo("media/fonts/OFL.txt"), null);
  const fams = scanFonts(["media/fonts"]);
  assert.equal(fams.get("ibm plex sans")!.faces.length, 6);
  assert.equal(fams.get("ibm plex mono")!.mono, true);
});

test("WOFF → TrueType : relu par fontkit avec les mêmes avances", () => {
  const woff = new Uint8Array(readFileSync("media/fonts/IBMPlexSans-Regular.woff"));
  const ttf = sfntFromWoff(woff);
  assert.notEqual(ttf[0], 0x77);
  const a = fontkit.create(woff) as never as { layout(t: string): { advanceWidth: number } };
  const b = fontkit.create(ttf) as never as { layout(t: string): { advanceWidth: number } };
  assert.equal(b.layout("Bascule D, 50 MHz").advanceWidth, a.layout("Bascule D, 50 MHz").advanceWidth);
});

test("document : polices choisies validées et conservées ; PDF avec une famille remplacée", async () => {
  const doc = createDocument("Polices");
  assert.deepEqual(docFamilies(doc), { sans: "IBM Plex Sans", mono: "IBM Plex Mono", x1: "IBM Plex Sans", x2: "IBM Plex Sans", x3: "IBM Plex Sans" });
  doc.meta.fonts = { sans: "Arial" };
  assert.deepEqual(validateDocument(doc), []);
  const back = parseDocument(serializeDocument(doc));
  assert.equal(back.status, "ok");
  if (back.status === "ok") assert.equal(docFamilies(back.doc).sans, "Arial");
  (doc.meta as unknown as Record<string, unknown>).fonts = { sans: 3 };
  assert.ok(validateDocument(doc).some(e => e.includes("meta.fonts.sans")));
  // Famille « sans » remplacée par d'autres fichiers (convertis du WOFF) : le PDF s'écrit et embarque la police.
  const index = scanFonts(["media/fonts"]);
  doc.meta.fonts = { sans: "IBM Plex Mono" };
  const bytes = { ...readFontBytes("media/fonts"), ...familyBytes(index.get("ibm plex mono"), "sans")! };
  const pdf = await exportPdf(doc, bytes);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  assert.ok(metricsFromBytes(bytes)["sans-regular"].advance("iiii") > metricsFromBytes(readFontBytes("media/fonts"))["sans-regular"].advance("iiii"), "chasse fixe : « iiii » plus large");
  // Une police à chasse variable est refusée pour le code : les colonnes ne s'aligneraient plus.
  assert.equal(familyBytes(index.get("ibm plex sans"), "mono"), null);
});

test("polices envoyées à la webview : chaque fichier une seule fois", async () => {
  const { packFonts } = await import("../src/export/fontsNode.ts");
  const { FONT_KEYS } = await import("../src/core/text/fonts.ts");
  const p = packFonts(readFontBytes("media/fonts"));
  assert.equal(Object.keys(p.files).length, 10, "10 fichiers IBM Plex, pas 22");
  assert.equal(Object.keys(p.keys).length, FONT_KEYS.length);
  assert.equal(p.keys["x1-bold"], p.keys["sans-bold"], "emplacement libre = police du texte");
});
