import { test } from "node:test";
import assert from "node:assert/strict";
import * as path from "../path.ts";
import { rootPath } from "../root.ts";

test("chemins Windows : inchangés", () => {
  assert.equal(path.join("C:\\a\\b", "..", "c.txt"), "C:\\a\\c.txt");
  assert.equal(path.dirname("C:\\a"), "C:\\");
  assert.equal(path.relative("C:\\a\\docs", "C:\\a\\rtl\\x.v"), "../rtl/x.v");
});

test("chemins virtuels du navigateur", () => {
  const doc = "web:/f-1/rapport.spec.json";
  assert.equal(path.basename(doc), "rapport.spec.json");
  assert.equal(path.dirname(doc), "web:/f-1");
  assert.equal(path.resolve(path.dirname(doc), "rapport.assets/a.png"), "web:/f-1/rapport.assets/a.png");
});

test("chemins virtuels : « .. » reste après la racine du volume, jamais avant", () => {
  const up = path.resolve("web:/f-1", "../rtl/x.v");
  assert.equal(up, "web:/f-1/../rtl/x.v");
  assert.equal(path.normalize(up), up);
  assert.equal(path.resolve("web:/f-1", "../../x.v"), "web:/f-1/../../x.v");
  assert.equal(path.relative("web:/f-1", up), "../rtl/x.v");
  assert.equal(path.join("web:/f-1/sub", ".."), "web:/f-1");
});

test("racine de l'application, à la racine du site ou sous /<dépôt>/", () => {
  assert.equal(rootPath("/"), "/");
  assert.equal(rootPath("/index.html"), "/");
  assert.equal(rootPath("/tools/spec/index.html"), "/");
  assert.equal(rootPath("/fabric/"), "/fabric/");
  assert.equal(rootPath("/fabric/index.html"), "/fabric/");
  assert.equal(rootPath("/fabric/tools/cmos-cells/index.html"), "/fabric/");
  assert.equal(rootPath("/tools/tools/spec/index.html"), "/tools/");
});
