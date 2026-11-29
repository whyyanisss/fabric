// Machine à états de démonstration (émetteur UART) : `node tools/samples/fsm-sample.ts [sortie.pdf]` ;
// écrit aussi le document (.spec.json) à côté.
import { writeFileSync } from "node:fs";
import { createDocument, serializeDocument } from "../../src/core/model/document.ts";
import { validateDocument } from "../../src/core/model/validate.ts";
import { newId } from "../../src/core/model/ids.ts";
import { createState, fitState } from "../../src/core/fsm/fsm.ts";
import { createTransition, relayoutConnectors } from "../../src/core/connectors/connectors.ts";
import { exportPdf } from "../../src/export/pdf.ts";
import { metricsFromBytes, readFontBytes } from "../../src/export/fontsNode.ts";
import type { SpecObject } from "../../src/core/model/types.ts";

const out = process.argv[2] ?? "out/fsm.pdf";
const bytes = readFontBytes("media/fonts");
const fonts = metricsFromBytes(bytes);
const doc = createDocument("FSM émetteur UART");
const page = doc.pages[0]!;

const put = (o: SpecObject) => { doc.objects[o.id] = o; page.order.push(o.id); return o; };
const state = (cx: number, cy: number, name: string, outputs?: string, final = false) => {
  const o = createState(doc, page.id, cx, cy, fonts, { final });
  o.props = { ...o.props, name, ...(outputs ? { outputs } : {}) };
  fitState(o, fonts);
  return put(o);
};
const t = (a: SpecObject, b: SpecObject, label: string) => put(createTransition(doc, newId("o"), page.id, a.id, b.id, label));

const idle = state(50, 60, "IDLE", "tx = 1");
const start = state(120, 60, "START", "tx = 0");
const data = state(120, 130, "DATA", "tx = d[i]");
const stop = state(50, 130, "STOP", "tx = 1");
t(idle, idle, "!valid");
t(idle, start, "valid / i <= 0");
t(start, data, "tick");
t(data, data, "tick && i < 7 / i++");
t(data, stop, "tick && i == 7");
t(stop, idle, "tick / ready <= 1");
t(idle, stop, "abort");
relayoutConnectors(doc);

const errors = validateDocument(doc);
if (errors.length) throw new Error(errors.join("\n"));
writeFileSync(out.replace(/\.pdf$/, ".spec.json"), serializeDocument(doc));
writeFileSync(out, await exportPdf(doc, bytes));
console.log(out);
