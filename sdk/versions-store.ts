import { locked } from "./locked.ts";
import { platform } from "./platform/index.ts";
import * as versions from "./versions.ts";
import type { Version } from "./versions.ts";

/**
 * Versions précédentes sur le vrai disque (bureau seulement). Garder une version n'empêche jamais d'enregistrer le
 * document : un échec est noté dans la console, rien de plus.
 */

const disk = platform.fs;
const root = () => platform.files.dataDir();
export const available = platform.kind === "desktop";

export async function keepVersion(file: string, text: string, force = false): Promise<void> {
  if (!available) return;
  try { await locked("versions", async () => versions.record(disk, await root(), file, text, { force })); }
  catch (e) { console.warn("[versions]", e); }
}

export async function followVersions(from: string, to: string): Promise<void> {
  if (!available) return;
  try { await locked("versions", async () => versions.follow(disk, await root(), from, to)); }
  catch (e) { console.warn("[versions]", e); }
}

export const listVersions = async (file: string): Promise<Version[]> => (available ? versions.list(disk, await root(), file) : []);
export const readVersion = async (file: string, v: Version): Promise<string> => versions.read(disk, await root(), file, v);
