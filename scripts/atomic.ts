/** Écriture sûre des fichiers côté Node (npm start) : l'équivalent de `write_atomic` dans src-tauri/src/files.rs. */
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const LOCKED = new Set(["EPERM", "EACCES", "EBUSY"]);
const pause = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Renomme, en insistant un peu (une demi-seconde au plus) : Windows refuse pendant qu'un antivirus, l'indexation ou
 * OneDrive lit le fichier.
 */
export function replace(from: string, to: string, rename: typeof renameSync = renameSync, wait = pause): void {
  for (let n = 0; ; n++) {
    try { rename(from, to); return; }
    catch (e) {
      if (n >= 10 || !LOCKED.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
      wait(50);
    }
  }
}

/**
 * Fichier temporaire à côté, vidé sur le disque, puis renommé par-dessus la cible : une coupure laisse l'ancien fichier
 * intact, jamais un fichier vide ou à moitié écrit.
 */
export function writeAtomic(path: string, data: string | Uint8Array, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${basename(path)}.fabric-tmp`);
  try {
    writeFileSync(tmp, data, { flush: true, mode });
    replace(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
