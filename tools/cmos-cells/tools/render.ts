// Rendu de cellules en SVG + netlists, hors application : node tools/render.ts <dossier> [TYPE:N …]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generate } from "../src/core/cell.ts";
import { defaultParams } from "../src/core/params.ts";
import { layoutSvg } from "../src/core/svg.ts";
import type { CellType, Rules } from "../src/core/types.ts";

const rules = JSON.parse(readFileSync(new URL("../rules/demo.rules.json", import.meta.url), "utf8")) as Rules;
const [out = "out", ...specs] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
for (const s of specs.length ? specs : ["INV", "NAND:2", "NAND:3", "NOR:2", "NOR:3", "TGATE"]) {
  const [type, n = "2"] = s.split(":");
  const g = generate({ ...defaultParams(rules, type as CellType), inputs: Number(n) }, rules);
  writeFileSync(join(out, `${g.topology.name}.svg`), layoutSvg(g.layout, 10));
  writeFileSync(join(out, `${g.topology.name}.cir`), g.netlist);
  console.log(`${g.topology.name} : ${g.layout.width}×${g.layout.height} λ, ${g.layout.shapes.length} formes, DRC ${g.drc.length}`);
}
