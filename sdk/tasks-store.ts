import { rewrite } from "./locked.ts";
import * as path from "./path.ts";
import { platform } from "./platform/index.ts";
import { parse, type Task } from "./tasks-list.ts";

/** La liste des tâches sur le disque : `data/.taches.json` (le point le cache des listes de fichiers). */
const file = async () => path.join(await platform.files.dataDir(), ".taches.json");

export async function read(): Promise<Task[]> {
  const p = await file();
  return (await platform.fs.exists(p)) ? parse(await platform.fs.readText(p)) : [];
}

async function write(next: Task[]): Promise<void> {
  await platform.fs.mkdir(await platform.files.dataDir());
  await platform.fs.writeText(await file(), JSON.stringify(next, null, 2));
  void platform.bus.emit("tasks");
}

export const change = (make: (list: Task[]) => Task[]): Promise<Task[]> => rewrite("tasks", read, make, write);
