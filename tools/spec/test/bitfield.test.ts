import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocument, validateDocument } from "../src/core/model/index.ts";
import { BITFIELD_PRESETS, busRange, bitWidth, bitfieldIssues, bitfieldScene, createBitfield, fieldsToText, layoutBitfield, textToFields, validateBitfield } from "../src/core/bitfield/bitfield.ts";
import { FONTS } from "./fonts.ts";

test("champs de bits : lecture du texte (positions, largeurs, réservé, valeur, couleur)", () => {
  const r = textToFields("opcode [31:26]\nrs 5\nrt 5\nimm[15:0] 16 = 0x1F #5");
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.fields.map(x => [x.name, x.msb, x.lsb]), [["opcode", 31, 26], ["rs", 25, 21], ["rt", 20, 16], ["imm[15:0]", 15, 0]]);
  assert.equal(r.fields[3]!.value, "0x1F");
  assert.equal(r.fields[3]!.color, "5");
  // Largeurs seules : la dernière finit au bit 0. Réservé : nom vide. Bit seul : [b].
  assert.deepEqual(textToFields("a 4\n- 2\nb 2").fields.map(x => [x.name, x.msb, x.lsb]), [["a", 7, 4], ["", 3, 2], ["b", 1, 0]]);
  assert.deepEqual(textToFields("EN [7]\nrs1 [19:15]").fields.map(x => [x.name, x.msb, x.lsb]), [["EN", 7, 7], ["rs1", 19, 15]]);
  assert.match(textToFields("sansposition").errors[0]!, /position/);
  assert.match(textToFields("a [3:0]\nb 8").errors[0]!, /déborde/);
  // Aller-retour.
  const t = fieldsToText(r.fields);
  assert.deepEqual(textToFields(t).fields, r.fields);
});

test("champs de bits : trous réservés, rangées, chevauchements, largeur automatique", () => {
  const p = { fields: textToFields("hi [63:40]\nlo [7:0]").fields, lane: 32 };
  const L = layoutBitfield(p, FONTS);
  assert.equal(L.lanes.length, 2);
  assert.deepEqual(L.lanes[0]!.pieces.map(c => [c.field?.name ?? null, c.msb, c.lsb]), [["hi", 63, 40], [null, 39, 32]]);
  assert.deepEqual(L.lanes[1]!.pieces.map(c => [c.field?.name ?? null, c.msb, c.lsb]), [[null, 31, 8], ["lo", 7, 0]]);
  assert.equal(bitWidth(p), 4);
  assert.equal(bitWidth({ fields: textToFields("a [7:0]").fields }), 10);
  assert.match(bitfieldIssues({ fields: textToFields("a [7:4]\nb [5:0]").fields })[0]!, /chevauchent/);
});

test("champs de bits : objet valide, scène (noms, indices, valeur)", () => {
  const d = createDocument("BF", "2026-11-30T10:00:00.000Z"), page = d.pages[0]!;
  for (const pr of BITFIELD_PRESETS) { const o = createBitfield(page.id, 20, 20, FONTS, pr); d.objects[o.id] = o; page.order.push(o.id); }
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);
  const o = createBitfield(page.id, 0, 0, FONTS, BITFIELD_PRESETS.find(x => x.id === "reg8")!);
  const texts = bitfieldScene(o, FONTS).fragments.map(x => x.text);
  for (const t of ["CTRL", "EN", "IE", "MODE", "01", "7", "0"]) assert.ok(texts.includes(t), t);
  assert.ok(validateBitfield({ props: { fields: [{ name: "a", msb: 2, lsb: 5 }] } }, "o").length > 0);
});

test("champs de bits, édition visuelle : nommer une plage, effacer, frontières, largeur du bus", async () => {
  const m = await import("../src/core/bitfield/bitfield.ts");
  const fx = (p: { fields: { name: string; msb: number; lsb: number }[] }) => p.fields.map(x => `${x.name || "-"}[${x.msb}:${x.lsb}]`).join(" ");
  let p: import("../src/core/bitfield/bitfield.ts").BitfieldProps = { fields: textToFields("data [31:0]").fields };
  // Découpage à la souris : les bits 31..26 deviennent opcode, data est rognée.
  p = m.setField(p, 26, 31, { name: "opcode" });
  assert.equal(fx(p), "opcode[31:26] data[25:0]");
  // Au milieu d'un champ : il est coupé en deux.
  p = m.setField(p, 20, 16, { name: "rt" });
  assert.equal(fx(p), "opcode[31:26] data[25:21] rt[20:16] data[15:0]");
  // Même plage qu'un champ : il est renommé, colorié.
  p = m.setField(p, 25, 21, { name: "rs", color: "5" });
  assert.equal(fx(p), "opcode[31:26] rs[25:21] rt[20:16] data[15:0]");
  assert.equal(p.fields[1]!.color, "5");
  // Effacer les bits faibles : réservés, le bus garde ses 32 bits.
  p = m.clearBits(p, 3, 0);
  assert.equal(fx(p), "opcode[31:26] rs[25:21] rt[20:16] data[15:4]");
  assert.deepEqual(busRange(p), { hi: 31, lo: 0 });
  // Frontière entre rs et rt (k = 21) déplacée vers 23 : rs [25:23], rt [22:16]. Bornée par les champs.
  assert.deepEqual(m.edges(p), [26, 21, 16, 4]);
  p = m.moveEdge(p, 21, 23);
  assert.equal(fx(p), "opcode[31:26] rs[25:23] rt[22:16] data[15:4]");
  assert.equal(fx(m.moveEdge(p, 23, 40)), "opcode[31:26] rs[25:25] rt[24:16] data[15:4]");
  // Frontière contre une zone réservée : data descend jusqu'au bit 0.
  assert.equal(fx(m.moveEdge(p, 4, -5)), "opcode[31:26] rs[25:23] rt[22:16] data[15:0]");
  // Largeur du bus : 16 bits, les champs au-dessus disparaissent.
  const q = m.resizeBus(p, 16);
  assert.equal(fx(q), "data[15:4]");
  assert.deepEqual(busRange(q), { hi: 15, lo: 0 });
  // Bits sous la souris, rectangles d'une plage sur deux rangées.
  const r = { ...q, lane: 8, bitW: 4 };
  const L = m.layoutBitfield(r, FONTS);
  assert.equal(m.bitAt(r, FONTS, L.busW + 0.5, 3.2 + 1), 15);
  assert.equal(m.bitAt(r, FONTS, L.busW + 4 * 7 + 1, 3.2 + 1), 8);
  assert.equal(m.bitBoxes(r, FONTS, 10, 5).length, 2);
  assert.equal(m.bitAt(r, FONTS, L.busW + 1, 0.5), null); // ligne des indices : pas un bit
});

test("champs de bits, style barre : cases pleines, indices dessous, fils accrochés en haut et en bas des cases", async () => {
  const m = await import("../src/core/bitfield/bitfield.ts");
  const { createConnector, resolveEnd } = await import("../src/core/connectors/connectors.ts");
  const d = createDocument("BF", "2026-11-30T10:00:00.000Z"), page = d.pages[0]!;
  const o = m.createBitfield(page.id, 10, 10, FONTS); // nouvelle barre : 4 octets, style barre
  d.objects[o.id] = o; page.order.push(o.id);
  const p = m.bitfieldProps(o);
  assert.equal(p.look, "bar");
  assert.equal(p.fields.length, 4);
  const sc = m.bitfieldScene(o, FONTS), texts = sc.fragments.map(x => x.text);
  for (const t of ["b3", "b2", "b1", "b0", "31", "0"]) assert.ok(texts.includes(t), t);
  // Indices sous la barre : plus bas que les noms.
  const y = (t: string) => sc.fragments.find(x => x.text === t)!.y;
  assert.ok(y("31") > y("b3"));
  // Accroches : bas des cases (pas de la boîte, qui contient les indices), haut des cases en y = 0.
  const e = m.cellEdges(p);
  assert.equal(e.top, 0);
  assert.ok(e.bottom < o.h - 1);
  const c = createConnector(d, "o_c", page.id, { obj: o.id, anchor: { side: "bottom", t: 0.2 } } as never, { x: 50, y: 80 } as never);
  const end = resolveEnd(id => d.objects[id], (c.props as { from: never }).from)!;
  assert.equal(Math.round((end.y - o.y) * 1000) / 1000, Math.round(e.bottom * 1000) / 1000);
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(d))), []);
  // Style registre : les cases commencent sous la ligne des indices.
  assert.ok(m.cellEdges({ fields: p.fields }).top > 0);
});
