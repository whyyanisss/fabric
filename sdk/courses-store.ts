import * as courses from "./courses.ts";
import type { Courses } from "./courses.ts";
import { rewrite } from "./locked.ts";
import { masterCalendar } from "./net.ts";
import { platform } from "./platform/index.ts";
import * as path from "./path.ts";

/** L'emploi du temps gardé dans `data/.cours.json` : lisible hors connexion, relu sur le site toutes les trois heures au plus. */

const STALE = 3 * 3600_000;
const file = async () => path.join(await platform.files.dataDir(), ".cours.json");

export async function read(): Promise<Courses> {
  const p = await file();
  return (await platform.fs.exists(p)) ? courses.parse(await platform.fs.readText(p)) : courses.none();
}

export async function change(make: (c: Courses) => Courses): Promise<Courses> {
  const next = await rewrite("courses", read, make, async c => { await platform.fs.mkdir(await platform.files.dataDir()); await platform.fs.writeText(await file(), JSON.stringify(c)); });
  void platform.bus.emit("courses");
  return next;
}

let running: Promise<Courses> | null = null;
/** Relit les agendas suivis. Un agenda qui ne répond pas garde ses séances ; tous muets, l'erreur remonte. */
export function refresh(): Promise<Courses> {
  running ??= (async () => {
    const now = new Date(), year = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
    const wanted = [courses.COMMON, ...(await read()).calendars];
    const got = await Promise.allSettled(wanted.map(async cal => courses.readCalendar(cal, await masterCalendar(cal, `${year}0801`, `${year + 1}0801`))));
    const failed = got.find(r => r.status === "rejected");
    if (failed && got.every(r => r.status === "rejected")) throw new Error(String((failed as PromiseRejectedResult).reason?.message ?? (failed as PromiseRejectedResult).reason));
    return change(c => ({ ...c, read: Date.now(), sessions: wanted.flatMap((cal, i) => { const r = got[i]!; return r.status === "fulfilled" ? r.value : c.sessions.filter(s => s.cal === cal); }) }));
  })().finally(() => { running = null; });
  return running;
}

export const stale = (c: Courses): boolean => platform.kind !== "web" && Date.now() - c.read > STALE;
