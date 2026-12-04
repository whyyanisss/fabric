import type { DefaultStyle, Defaults } from "../core/model/defaults.ts";
import { bus, files, fs, path } from "../../../../sdk/index.ts";

/**
 * Styles par défaut (communs à tous les documents) : `<données de l'application>/spec/styles.json`. Remplace l'état
 * global de l'extension VS Code. Un changement est annoncé aux autres fenêtres.
 */

const CHANGED = "spec://defaults-changed";

const file = async (): Promise<string> => path.join(await files.appDir(), "spec", "styles.json");

export async function readDefaults(): Promise<Defaults> {
  try {
    const d: unknown = JSON.parse(await fs.readText(await file()));
    return d && typeof d === "object" ? d as Defaults : {};
  } catch { return {}; } // aucun style enregistré, ou fichier illisible
}

/** Enregistre (ou oublie, null) le style d'un genre d'objet. */
export async function writeDefault(key: string, value: DefaultStyle | null): Promise<void> {
  const cur = await readDefaults();
  if (value) cur[key] = value; else delete cur[key];
  const target = await file();
  if (!(await files.ensureFolder(target))) return;
  await fs.writeText(target, JSON.stringify(cur, null, 2) + "\n");
  await bus.emit(CHANGED);
}

export function watchDefaults(fn: (d: Defaults) => void): void {
  void bus.listen(CHANGED, () => void readDefaults().then(fn));
}
