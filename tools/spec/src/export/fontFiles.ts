import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FONT_FACES, FONT_KEYS, type FontKey, type FontPayload } from "../core/text/fonts.ts";

/*
 * Fichiers de police côté Node, SANS fontkit (léger : utilisable au démarrage de l'extension). La mesure et les
 * contours (fontkit, ~1 Mo) sont dans fontsNode.ts, chargé seulement pour un export.
 */

/** Lecture des polices embarquées côté Node (hôte VS Code, tests, scripts). */
export function readFontBytes(fontsDir: string): Record<FontKey, Uint8Array> {
  const out = {} as Record<FontKey, Uint8Array>;
  for (const k of FONT_KEYS) out[k] = new Uint8Array(readFileSync(join(fontsDir, FONT_FACES[k].file)));
  return out;
}

/** Polices pour la webview : fichiers identiques fusionnés (même contenu → un seul envoi, une seule analyse). */
export function packFonts(bytes: Record<FontKey, Uint8Array>): FontPayload {
  const files: Record<string, string> = {}, keys = {} as Record<FontKey, string>, ids = new Map<string, string>();
  for (const k of FONT_KEYS) {
    const b64 = Buffer.from(bytes[k]).toString("base64");
    let id = ids.get(b64);
    if (!id) { id = `f${ids.size}`; ids.set(b64, id); files[id] = b64; }
    keys[k] = id;
  }
  return { files, keys };
}
