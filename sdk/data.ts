import { fs, files } from "./native.ts";
import * as path from "./path.ts";

/**
 * Les documents de Fabric ont une place fixe : `<sources de Fabric>/data/<outil>/`. Créer un document ne demande ni dossier
 * ni nom : un nom libre est choisi (`cellule`, `cellule 2`…).
 */

/** Dossier affiché par le lanceur (sessionStorage), retrouvé au retour d'un outil. */
export const HUB_FOLDER = "fabric.at";

/** `cmos-cells` → dossier `cmos`. */
export const toolDir = async (tool: string): Promise<string> => path.join(await files.dataDir(), tool.split("-")[0]!);

/** Retire ce qu'un nom de fichier Windows n'accepte pas. */
export const safeName = (name: string): string => name.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 80);

/** Chemin libre pour un nouveau document ; le dossier est créé au besoin. Rien n'est jamais écrasé. */
export async function newPath(tool: string, name: string, suffix: string, folder?: string | null): Promise<string> {
  const dir = folder || await toolDir(tool);
  await fs.mkdir(dir);
  const stem = safeName(name) || "document";
  for (let n = 1; ; n++) {
    const target = path.join(dir, `${n > 1 ? `${stem} ${n}` : stem}${suffix}`);
    if (!(await fs.exists(target))) return target;
  }
}
