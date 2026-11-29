import { invoke } from "@tauri-apps/api/core";

/**
 * Services natifs de Fabric (commandes Rust de `src-tauri`). Les outils ne parlent au système que par ici : un
 * outil n'importe jamais `@tauri-apps/api/core` directement, ce qui garde un seul point à adapter.
 */

export const fs = {
  readText: (path: string) => invoke<string>("read_text", { path }),
  /** Écriture atomique (fichier temporaire puis renommage) : jamais de fichier à moitié écrit. */
  writeText: (path: string, text: string) => invoke<void>("write_text", { path, text }),
  readBytes: async (path: string) => new Uint8Array(await invoke<ArrayBuffer>("read_bytes", { path })),
  writeBytes: (path: string, bytes: Uint8Array) =>
    invoke<void>("write_bytes", bytes, { headers: { "x-path": encodeURIComponent(path) } }),
  exists: (path: string) => invoke<boolean>("exists", { path }),
  mkdir: (path: string) => invoke<void>("mkdir", { path }),
  listDir: (path: string) => invoke<{ name: string; dir: boolean }[]>("list_dir", { path }),
  /** Dates de modification en ms (null : fichier absent). */
  mtimes: (paths: string[]) => invoke<(number | null)[]>("mtimes", { paths })
};

export const shell = {
  /** Ouvre un fichier avec l'application par défaut du système. */
  open: (path: string) => invoke<void>("open_path", { path }),
  /** Montre un fichier dans l'explorateur. */
  reveal: (path: string) => invoke<void>("reveal_path", { path }),
  /** Fichiers passés en argument au lancement de l'application. */
  startupFiles: () => invoke<string[]>("startup_files")
};

export interface FaceFile {
  path: string;
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  mono: boolean;
  variable: boolean;
}

export const fonts = {
  systemDirs: () => invoke<string[]>("system_font_dirs"),
  /** Faces TrueType / OpenType lisibles des dossiers donnés (sous-dossiers compris). */
  scan: (dirs: string[]) => invoke<FaceFile[]>("scan_fonts", { dirs })
};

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
