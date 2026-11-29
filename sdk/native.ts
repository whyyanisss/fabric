import { platform } from "./platform/index.ts";
import type { OpenOptions } from "./platform/types.ts";

/**
 * Services de la machine, quelle que soit la plateforme (bureau : commandes Rust ; navigateur : platform/web).
 * Les outils ne parlent au système que par ici : un outil n'importe jamais `@tauri-apps/…` ni une API de fichiers du
 * navigateur.
 */

export type { FaceFile, OpenOptions, SaveOptions, SeriesOptions } from "./platform/types.ts";

export const fs = platform.fs;
export const fonts = platform.fonts;
export const shell = platform.shell;
export const files = platform.files;
export const bus = platform.bus;

/** Choisir un ou plusieurs fichiers ; null si annulé. */
export function openDialog(o: OpenOptions & { multiple: true }): Promise<string[] | null>;
export function openDialog(o?: OpenOptions): Promise<string | null>;
export function openDialog(o: OpenOptions = {}): Promise<string | string[] | null> {
  return platform.dialogs.open(o);
}
export const saveDialog = platform.dialogs.save;
export const saveSeries = platform.dialogs.saveSeries;

/**
 * Surveillance de fichiers par interrogation des dates de modification (simple, robuste, sans fil natif).
 * `onChange` reçoit les chemins modifiés, créés ou supprimés depuis le dernier passage.
 */
export function watchFiles(getPaths: () => string[], onChange: (changed: string[]) => void, everyMs = 1500): () => void {
  const last = new Map<string, number | null>();
  let stopped = false, busy = false;
  const tick = async () => {
    if (busy || stopped) return;
    const paths = getPaths();
    if (!paths.length) { last.clear(); return; }
    busy = true;
    try {
      const times = await fs.mtimes(paths);
      const changed: string[] = [];
      paths.forEach((p, i) => {
        const t = times[i] ?? null;
        if (last.has(p) && last.get(p) !== t) changed.push(p);
        last.set(p, t);
      });
      for (const k of [...last.keys()]) if (!paths.includes(k)) last.delete(k);
      if (changed.length && !stopped) onChange(changed);
    } catch { /* fichier inaccessible : on réessaie au prochain passage */ }
    finally { busy = false; }
  };
  const timer = setInterval(() => void tick(), everyMs);
  void tick();
  return () => { stopped = true; clearInterval(timer); };
}

/* ---------- Base64 / texte (pas de Buffer dans la WebView) ---------- */

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function sha1Hex(bytes: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes as BufferSource));
  return [...h].map(b => b.toString(16).padStart(2, "0")).join("");
}
