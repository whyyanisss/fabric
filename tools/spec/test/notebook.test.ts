import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { mergePdfs } from "../src/export/pdf.ts";

async function make(pages: number): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage([200, 200]);
  return d.save();
}

test("cahier : les PDF sont mis bout à bout, avec un signet par document", async () => {
  const out = await mergePdfs([await make(1), await make(2), await make(3)], ["Archi 2026-12-18 CM1", "Archi 2026-12-25 CM2", "TD 1"]);
  const doc = await PDFDocument.load(out);
  assert.equal(doc.getPageCount(), 6);
  const root = doc.catalog.lookup(PDFName.of("Outlines"), PDFDict);
  const titles: string[] = [];
  for (let n = root.lookup(PDFName.of("First"), PDFDict); n; n = n.lookupMaybe(PDFName.of("Next"), PDFDict) as PDFDict) {
    titles.push((n.lookup(PDFName.of("Title")) as PDFHexString).decodeText());
    if (!n.has(PDFName.of("Next"))) break;
  }
  assert.deepEqual(titles, ["Archi 2026-12-18 CM1", "Archi 2026-12-25 CM2", "TD 1"]);
});

test("cahier : sans titres, juste les pages ; un seul document est repris tel quel", async () => {
  assert.equal((await PDFDocument.load(await mergePdfs([await make(2), await make(1)]))).getPageCount(), 3);
  assert.equal((await PDFDocument.load(await mergePdfs([await make(4)]))).getPageCount(), 4);
});
