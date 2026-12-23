/**
 * Vide le bin (`data/.corbeille/`) et les versions des documents qu'il contient. Seule suppression définitive de
 * Fabric : elle ne prend aucun chemin de la page, seulement le dossier des documents connu du serveur.
 */
import { lstatSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

export function emptyBin(dataDir: string): void {
  for (const dir of [join(dataDir, ".corbeille"), join(dataDir, ".versions", ".corbeille")]) {
    // Un lien vers un autre dossier n'est pas suivi.
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const name of readdirSync(dir)) rmSync(join(dir, name), { recursive: true, force: true });
  }
}
