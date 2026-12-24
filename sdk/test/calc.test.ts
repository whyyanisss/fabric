import assert from "node:assert/strict";
import test from "node:test";
import { calc } from "../calc.ts";
import { readTask } from "../quick.ts";

test("calculs, priorités, bases et unités", () => {
  const v = (s: string) => calc(s)?.text;
  assert.equal(v("24/7*3"), "10,28571429");
  assert.equal(v("2+3*4"), "14");
  assert.equal(v("-2^2"), "-4");
  assert.equal(v("2^3^2"), "512");
  assert.equal(v("0x3F en binaire"), "0b11_1111");
  assert.equal(v("255 en hexa"), "0xFF");
  assert.equal(v("0b1010"), "10");
  assert.equal(v("64Ki/64"), "1024");
  assert.equal(v("32 Ko / 2"), "16000");
  assert.equal(v("log2(4096)"), "12");
  assert.equal(v("1<<12"), "4096");
  assert.equal(v("0xF0 & 0x3C"), "48");
  assert.equal(v("(1,5+2)*2"), "7");
  assert.equal(calc("0x3F")!.also, "0x3F · 0b11_1111");
});

test("ce qui n'est pas un calcul", () => {
  for (const s of ["", "12", "-12", "archi", "td 2", "cache L1", "1/0", "2+", "(3", "2026", "3 cours", "alert(1)", "TP3"]) assert.equal(calc(s), null, s);
});

test("tâche tapée : la date de fin de phrase", () => {
  const now = new Date(2026, 11, 24);
  assert.deepEqual(readTask("rendre TD vendredi", now), { text: "rendre TD", due: "2026-12-25" });
  assert.deepEqual(readTask("rendre TD vendredi 1h", now), { text: "rendre TD", due: "2026-12-25", mins: 60 });
  assert.deepEqual(readTask("ARCHI annales 12 janvier", now), { text: "ARCHI annales", due: "2027-01-12" });
  assert.deepEqual(readTask("revoir le cours de lundi", now), { text: "revoir le cours de lundi" });
  assert.deepEqual(readTask("demain", now), { text: "demain" });
});
