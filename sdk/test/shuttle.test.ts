import assert from "node:assert/strict";
import { test } from "node:test";
import type { Found } from "../find.ts";
import { firstPdf } from "../shuttle.ts";

const pdf = (rel: string, behind: string): Found => ({ rel, path: `C:/M1/${rel}`, dir: false, outside: true, behind });
const all: Found[] = [
  { rel: "spec/S1/ARCHI/ARCHI.spec.json", path: "C:/data/spec/S1/ARCHI/ARCHI.spec.json", dir: false },
  { rel: "spec/S1/VLSI/VLSI.spec.json", path: "C:/data/spec/S1/VLSI/VLSI.spec.json", dir: false },
  { rel: "spec/S1/ARCHI 2", path: "C:/M1/ARCHI", dir: true, pointer: true },
  { rel: "spec/S1/MOBJ", path: "C:/M1/MOBJ", dir: true, pointer: true },
  pdf("spec/S1/ARCHI 2/Annales/2020.pdf", "spec/S1/ARCHI 2"), pdf("spec/S1/ARCHI 2/Cours/Cours10.pdf", "spec/S1/ARCHI 2"), pdf("spec/S1/ARCHI 2/Cours/Cours2.pdf", "spec/S1/ARCHI 2"),
  pdf("spec/S1/MOBJ/Cours/Cours1.pdf", "spec/S1/MOBJ")
];

test("le premier mur de ces notes est celui de leur matière", () => {
  const doc = "C:\\data\\spec\\S1\\ARCHI\\ARCHI.spec.json";
  assert.equal(firstPdf(all, doc, []), "C:/M1/spec/S1/ARCHI 2/Cours/Cours2.pdf");
  assert.equal(firstPdf(all, doc, ["C:/M1/spec/S1/MOBJ/Cours/Cours1.pdf", "C:/M1/spec/S1/ARCHI 2/Annales/2020.pdf"]), "C:/M1/spec/S1/ARCHI 2/Annales/2020.pdf");
  assert.equal(firstPdf(all, "C:/data/spec/S1/VLSI/VLSI.spec.json", []), null);
});
