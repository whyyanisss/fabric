import { ALL_FAMILIES, DEFAULT_FAMILIES, FONT_FACES, FONT_KEYS, chooseFaces, docFamilies, familiesKey, type FontKey, type FontPayload } from "../core/text/fonts.ts";
import type { SpecDocument } from "../core/model/types.ts";
// Modules précis, pas sdk/index.ts : ce fichier sert aussi à l'aperçu (thumbnail.ts), chargé dans les autres outils.
import { fonts as nativeFonts, fs, toBase64, type FaceFile } from "../../../../sdk/native.ts";
import * as path from "../../../../sdk/path.ts";
import { appRoot } from "../../../../sdk/root.ts";

/**
 * Polices côté application de bureau (remplace export/fontFiles.ts et export/fontScan.ts, qui lisent le disque
 * avec Node) : polices embarquées (servies avec l'outil), polices de la machine fournies par la plateforme.
 */

export interface FamilyInfo { name: string; faces: FaceFile[]; mono: boolean }

/* ---------- Polices embarquées ---------- */

let plex: Promise<Record<FontKey, Uint8Array>> | null = null;

/** Octets des polices embarquées (fichiers `fonts/*.woff` servis à côté de l'outil), lus une fois. */
export function plexBytes(): Promise<Record<FontKey, Uint8Array>> {
  plex ??= (async () => {
    const files = new Map<string, Promise<Uint8Array>>();
    const get = (f: string) => {
      let p = files.get(f);
      if (!p) { p = fetch(new URL(`tools/spec/fonts/${f}`, appRoot())).then(r => { if (!r.ok) throw new Error(`police ${f} introuvable`); return r.arrayBuffer(); }).then(b => new Uint8Array(b)); files.set(f, p); }
      return p;
    };
    const out = {} as Record<FontKey, Uint8Array>;
    await Promise.all(FONT_KEYS.map(async k => { out[k] = await get(FONT_FACES[k].file); }));
    return out;
  })();
  return plex;
}

/** Polices pour la webview : fichiers identiques fusionnés (même contenu → un seul envoi). Même format que fontFiles.packFonts. */
export function packFonts(bytes: Record<FontKey, Uint8Array>): FontPayload {
  const files: Record<string, string> = {}, keys = {} as Record<FontKey, string>, ids = new Map<Uint8Array | string, string>();
  for (const k of FONT_KEYS) {
    const b = bytes[k];
    let id = ids.get(b); // même tableau (fichier partagé entre clés) : pas besoin de recoder
    if (!id) {
      const b64 = toBase64(b);
      id = ids.get(b64);
      if (!id) { id = `f${Object.keys(files).length}`; files[id] = b64; ids.set(b64, id); }
      ids.set(b, id);
    }
    keys[k] = id;
  }
  return { files, keys };
}

/* ---------- Polices de la machine ---------- */

let systemIndex: { at: number; fams: Promise<Map<string, FamilyInfo>> } | null = null;

function group(faces: FaceFile[]): Map<string, FamilyInfo> {
  const fams = new Map<string, FamilyInfo>();
  for (const f of faces) {
    if (f.variable || !f.family) continue;
    const k = f.family.toLowerCase();
    let fam = fams.get(k);
    if (!fam) { fam = { name: f.family, faces: [], mono: f.mono }; fams.set(k, fam); }
    // Même style en double (installation utilisateur + système) : le premier gagne.
    if (!fam.faces.some(x => x.weight === f.weight && x.italic === f.italic)) fam.faces.push(f);
  }
  return fams;
}

/** Index des polices de la machine (+ dossier `fonts/` du document, prioritaire), relu au plus toutes les 30 s. */
export async function fontIndex(docDir: string): Promise<Map<string, FamilyInfo>> {
  if (!systemIndex || Date.now() - systemIndex.at > 30_000) {
    systemIndex = { at: Date.now(), fams: nativeFonts.systemDirs().then(d => nativeFonts.scan(d)).then(group) };
  }
  const [sys, local] = await Promise.all([systemIndex.fams, nativeFonts.scan([path.join(docDir, "fonts")]).then(group)]);
  // Rien trouvé (navigateur sans autorisation) : ne pas retenir ce résultat.
  if (!sys.size) systemIndex = null;
  if (!local.size) return sys;
  const all = new Map(sys);
  for (const [k, v] of local) all.set(k, v);
  return all;
}

const bytesCache = new Map<string, Promise<Uint8Array>>();
function readFont(p: string): Promise<Uint8Array> {
  let b = bytesCache.get(p);
  if (!b) {
    b = fs.readBytes(p);
    if (bytesCache.size > 40) bytesCache.delete(bytesCache.keys().next().value!);
    bytesCache.set(p, b);
  }
  return b;
}

/**
 * Octets des polices d'un document : polices embarquées, remplacées famille par famille par celles qu'il choisit.
 * `missing` : familles demandées mais introuvables sur cette machine (la police embarquée est gardée à leur place).
 */
export async function documentFonts(doc: Pick<SpecDocument, "meta">, docDir: string): Promise<{ bytes: Record<FontKey, Uint8Array>; missing: string[]; key: string }> {
  const fam = docFamilies(doc), bytes = { ...(await plexBytes()) }, missing: string[] = [];
  const custom = ALL_FAMILIES.filter(k => fam[k] !== DEFAULT_FAMILIES[k]);
  if (custom.length) {
    const index = await fontIndex(docDir);
    for (const k of custom) {
      const info = index.get(fam[k].toLowerCase());
      const chosen = info?.faces.length ? chooseFaces(info.faces, k) : {};
      const keys = Object.keys(chosen) as FontKey[];
      if (!keys.length) { missing.push(fam[k]); continue; }
      for (const key of keys) bytes[key] = await readFont(chosen[key]!.path);
    }
  }
  return { bytes, missing, key: familiesKey(fam) };
}
