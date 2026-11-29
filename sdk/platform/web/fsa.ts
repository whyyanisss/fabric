import * as ui from "../../ui.ts";

/**
 * API d'accès aux fichiers du navigateur (Chrome, Edge) : types absents de TypeScript, autorisations, et appels qui
 * exigent un geste de l'utilisateur.
 */

export type FileHandle = FileSystemFileHandle;
export type DirHandle = FileSystemDirectoryHandle & {
  entries(): AsyncIterable<[string, FileSystemHandle]>;
};
type Mode = "read" | "readwrite";
interface Permissioned {
  queryPermission?(d: { mode: Mode }): Promise<PermissionState>;
  requestPermission?(d: { mode: Mode }): Promise<PermissionState>;
}

export interface PickerType { description: string; accept: Record<string, string[]> }
export interface Pickers {
  showOpenFilePicker?(o: { multiple?: boolean; types?: PickerType[]; startIn?: FileSystemHandle }): Promise<FileHandle[]>;
  showSaveFilePicker?(o: { suggestedName?: string; types?: PickerType[]; startIn?: FileSystemHandle }): Promise<FileHandle>;
  showDirectoryPicker?(o: { mode?: Mode; startIn?: FileSystemHandle }): Promise<DirHandle>;
}

export const pickers = (): Pickers => globalThis as unknown as Pickers;
/** Le navigateur sait-il lire et écrire directement sur le disque ? */
export const hasDiskAccess = (): boolean => typeof pickers().showOpenFilePicker === "function";

const active = (): boolean => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? true;
const errorName = (e: unknown): string => (e as { name?: string })?.name ?? "";

/**
 * Lance `action`, qui exige un geste récent (sélecteur de fichiers, demande d'autorisation). Sans geste, une fenêtre
 * propose un bouton. Renvoie null si l'utilisateur renonce.
 */
export async function withGesture<T>(ask: { title: string; message: string; button: string }, action: () => Promise<T>): Promise<T | null> {
  const attempt = async () => {
    try { return await action(); }
    catch (e) {
      if (errorName(e) === "AbortError") return null; // sélecteur fermé
      throw e;
    }
  };
  if (active()) {
    try { return await attempt(); }
    catch (e) { if (errorName(e) !== "SecurityError") throw e; }
  }
  const r = await ui.choose({ title: ask.title, message: ask.message, buttons: [{ id: "cancel", label: "Annuler" }, { id: "go", label: ask.button, primary: true }] });
  return r === "go" ? attempt() : null;
}

export async function granted(handle: FileSystemHandle, mode: Mode): Promise<boolean> {
  const h = handle as unknown as Permissioned;
  return !h.queryPermission || (await h.queryPermission({ mode })) === "granted";
}

/** Une demande à la fois : deux lectures simultanées n'ouvrent pas deux fenêtres. */
let queue: Promise<unknown> = Promise.resolve();

/** S'assure du droit de lire (ou d'écrire) ; lève une erreur lisible en cas de refus. */
export function allow(handle: FileSystemHandle, mode: Mode): Promise<void> {
  const next = queue.then(async () => {
    if (await granted(handle, mode)) return;
    const h = handle as unknown as Permissioned;
    const state = await withGesture(
      { title: "Autorisation", message: `Fabric a besoin de ton autorisation pour ${mode === "read" ? "lire" : "modifier"} « ${handle.name} ».`, button: "Autoriser" },
      () => h.requestPermission!({ mode })
    );
    if (state !== "granted") throw new Error(`accès à « ${handle.name} » refusé`);
  });
  queue = next.catch(() => {});
  return next;
}
