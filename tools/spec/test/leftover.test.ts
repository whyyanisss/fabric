import { test } from "node:test";
import assert from "node:assert/strict";
import { leftoverStart } from "../src/core/model/leftover.ts";

const doc = `{\n  "a": "} \\" {",\n  "b": { "c": [1] }\n}\n`;

test("reste d'une version plus longue après le document : retiré", () => {
  const broken = `${doc}      "style": {}\n    }\n  }\n}\n`;
  assert.equal(broken.slice(0, leftoverStart(broken)!), doc);
});

test("document sain, vide ou abîmé autrement : rien à retirer", () => {
  assert.equal(leftoverStart(doc), null);
  assert.equal(leftoverStart(`${doc}\n  \n`), null);
  assert.equal(leftoverStart(""), null);
  assert.equal(leftoverStart(`{ "a": `), null);
  assert.equal(leftoverStart(`{ "a": , } reste`), null);
});
