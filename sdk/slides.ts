import { locked, rewrite } from "./locked.ts";
import * as path from "./path.ts";
import { platform } from "./platform/index.ts";

/**
 * Diapos envoyées d'un cours vers un document SPEC : gardées dans `data/.diapos.json` jusqu'à ce que SPEC les pose, tout de
 * suite si le document est ouvert dans une autre fenêtre, sinon à sa prochaine ouverture.
 */
export interface Slide { doc: string; mime: string; /** Base 64. */ data: string }

const file = async () => path.join(await platform.files.dataDir(), ".diapos.json");
const same = (a: string, b: string) => path.normalize(a).toLowerCase() === path.normalize(b).toLowerCase();

async function read(): Promise<Slide[]> {
  const p = await file();
  return (await platform.fs.exists(p)) ? JSON.parse(await platform.fs.readText(p)) as Slide[] : [];
}
const write = async (l: Slide[]) => platform.fs.writeText(await file(), JSON.stringify(l));

export async function send(s: Slide): Promise<void> {
  await rewrite("diapos", read, l => [...l, s], write);
  void platform.bus.emit("diapos");
}

/** Prend celles de ce document : une seule fenêtre les reçoit. Elles n'en sortent qu'une fois rangées par `keep`. */
export async function take(doc: string, keep: (s: Slide) => Promise<unknown>): Promise<Slide[]> {
  return locked("diapos", async () => {
    const all = await read(), mine = all.filter(s => same(s.doc, doc));
    for (const s of mine) await keep(s);
    if (mine.length) await write(all.filter(s => !same(s.doc, doc)));
    return mine;
  });
}
