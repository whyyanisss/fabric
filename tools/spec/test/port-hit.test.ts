import { test } from "node:test";
import assert from "node:assert/strict";
import { portHit, portPlaces } from "../src/core/blocks/blocks.ts";
import { createBlock } from "../src/core/blocks/catalog.ts";
import { createDocument } from "../src/core/model/index.ts";
import { FONTS } from "./fonts.ts";

test("un port ne se vise que par sa pastille ou son nom, pas par l'intérieur du bloc", () => {
  const fonts = FONTS;
  const doc = createDocument("t");
  const o = createBlock(doc.pages[0]!.id, "module", 0, 0, fonts);
  o.props = { ...o.props, ports: [{ id: "p1", name: "clk", dir: "in", side: "left" }] };
  const [pl] = portPlaces(o);
  assert.equal(portHit(o, pl!.x, pl!.y, fonts), pl!.port.id, "pastille");
  assert.equal(portHit(o, pl!.x - 2.5, pl!.y - 2, fonts), pl!.port.id, "nom, à l'extérieur");
  assert.equal(portHit(o, pl!.x + 4, pl!.y, fonts), null, "intérieur du bloc");
  assert.equal(portHit(o, o.w / 2, o.h / 2, fonts), null, "centre");
});
