import * as paths from "../../path.ts";
import { readFace } from "../../sfnt.ts";
import type { FaceFile, Platform } from "../types.ts";
import { dirHandle } from "./mounts.ts";

/**
 * Polices dans le navigateur : celles de la machine si le navigateur les expose (API Local Font Access, Chrome et
 * Edge, avec autorisation), et le dossier `fonts/` d'un document dont le dossier est autorisé.
 * Chemins : `font:/<nom PostScript>`.
 */

interface LocalFont { postscriptName: string; blob(): Promise<Blob> }
const query = (): (() => Promise<LocalFont[]>) | undefined => (globalThis as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;

let local: Promise<{ faces: FaceFile[]; byName: Map<string, LocalFont> }> | null = null;

function loadLocal() {
  local ??= (async () => {
    const list = await query()!();
    const faces: FaceFile[] = [], byName = new Map<string, LocalFont>();
    for (let i = 0; i < list.length; i += 40) {
      await Promise.all(list.slice(i, i + 40).map(async f => {
        const info = await readFace(await f.blob());
        if (!info) return;
        byName.set(f.postscriptName, f);
        faces.push({ ...info, path: `font:/${encodeURIComponent(f.postscriptName)}` });
      }));
    }
    // Aucune police : autorisation refusée sans erreur. On redemandera.
    if (!faces.length) local = null;
    return { faces, byName };
  })().catch(e => { local = null; throw e; });
  return local;
}

export async function localFontBytes(p: string): Promise<Uint8Array> {
  const f = (await loadLocal()).byName.get(decodeURIComponent(p.slice("font:/".length)));
  if (!f) throw new Error("police introuvable sur cette machine");
  return new Uint8Array(await (await f.blob()).arrayBuffer());
}

/** Polices d'un dossier du document ; dossier absent ou non autorisé : aucune. */
async function folderFaces(dir: string): Promise<FaceFile[]> {
  try {
    const out: FaceFile[] = [];
    for await (const [name, h] of (await dirHandle(dir)).entries()) {
      if (h.kind !== "file" || !/\.(ttf|otf)$/i.test(name)) continue;
      const info = await readFace(await (h as FileSystemFileHandle).getFile());
      if (info) out.push({ ...info, path: paths.join(dir, name) });
    }
    return out;
  } catch {
    return [];
  }
}

export const webFonts: Platform["fonts"] = {
  systemDirs: async () => (query() ? ["font:/"] : []),
  async scan(dirs) {
    const found = await Promise.all(dirs.map(d =>
      d.startsWith("font:") ? loadLocal().then(l => l.faces, () => []) : d.startsWith("web:") ? folderFaces(d) : Promise.resolve([])
    ));
    return found.flat();
  }
};
