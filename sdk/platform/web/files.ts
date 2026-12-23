import * as paths from "../../path.ts";
import * as ui from "../../ui.ts";
import type { Filter, OpenOptions, Platform, SaveOptions } from "../types.ts";
import { dbGet, dbKeys, dbPut } from "./db.ts";
import { hasDiskAccess, pickers, withGesture, type PickerType } from "./fsa.ts";
import { localFontBytes } from "./fonts.ts";
import {
  PREFIX, NeedFolderError, dirHandle, fileHandle, find, grantFolder, isStored, mountDir, mountFile, newId, parse, peek, putStored, toPath
} from "./mounts.ts";

/** Fichiers, boîtes de dialogue et glisser-déposer de la version web. `download:/<nom>` : téléchargement. */

const DOWNLOAD = "download:/";
const encode = (s: string) => new TextEncoder().encode(s);
const notFound = (e: unknown) => (e as { name?: string })?.name === "NotFoundError";
const MIME: Record<string, string> = { ".json": "application/json", ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".txt": "text/plain", ".cir": "text/plain", ".spice": "text/plain" };
export const mimeOf = (p: string): string => MIME[paths.extname(p)] ?? "application/octet-stream";

export function download(name: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(name) }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ---------- Fichiers gardés dans le navigateur ---------- */

interface Stored { path: string; bytes: Uint8Array; mtime: number }
const storedKey = (p: string) => { const { id, segments } = parse(p); return toPath(id, segments); };
const stored = (p: string) => dbGet<Stored>("files", storedKey(p));
const store = (p: string, bytes: Uint8Array) => dbPut("files", { path: storedKey(p), bytes, mtime: Date.now() } satisfies Stored);

let savedToast: ui.ToastHandle | null = null;
/** Un document gardé dans le navigateur n'est pas sur le disque : proposer de le télécharger. */
function offerDownload(p: string, bytes: Uint8Array): void {
  savedToast?.close();
  savedToast = ui.toast("Enregistré dans ce navigateur, pas sur le disque.", { kind: "info", actions: [{ label: "Télécharger", run: () => download(paths.basename(p), bytes) }] });
}

/* ---------- Système de fichiers ---------- */

const onDisk = (p: string) => !isStored(parse(p).id);

async function readBytes(p: string): Promise<Uint8Array> {
  if (p.startsWith("font:")) return localFontBytes(p);
  if (onDisk(p)) return new Uint8Array(await (await (await fileHandle(p)).getFile()).arrayBuffer());
  const f = await stored(p);
  if (!f) throw new Error(`${paths.basename(p)} : fichier introuvable`);
  return f.bytes;
}

async function writeBytes(p: string, bytes: Uint8Array): Promise<void> {
  if (p.startsWith(DOWNLOAD)) { download(paths.basename(p), bytes); return; }
  if (!onDisk(p)) {
    await store(p, bytes);
    if (parse(p).id.startsWith("s-")) offerDownload(p, bytes);
    return;
  }
  // Le navigateur écrit dans un fichier temporaire et ne remplace la cible qu'à la fermeture.
  const w = await (await fileHandle(p, { write: true })).createWritable();
  try { await w.write(bytes as unknown as ArrayBuffer); }
  catch (e) { await w.abort().catch(() => {}); throw e; }
  await w.close();
}

export const webFs: Platform["fs"] = {
  readBytes,
  writeBytes,
  readText: async p => new TextDecoder().decode(await readBytes(p)),
  writeText: (p, text) => writeBytes(p, encode(text)),
  async exists(p) {
    if (!p.startsWith(PREFIX)) return false;
    if (!onDisk(p)) return !!(await stored(p));
    const { id, segments } = parse(p);
    const m = await find(id);
    if (!m) return false;
    // Le fichier choisi lui-même : l'autorisation sera demandée à la lecture, pas ici.
    if (m.file && segments.length === 1 && segments[0] === m.name) return true;
    try { await fileHandle(p); return true; }
    catch (e) { if (notFound(e) || e instanceof NeedFolderError) return false; throw e; }
  },
  async rename() {
    throw new Error("Déplacer des fichiers n'est possible que dans l'application de bureau.");
  },
  async mkdir(p) {
    if (onDisk(p)) await dirHandle(p, true);
  },
  async listDir(p) {
    if (!onDisk(p)) {
      const prefix = storedKey(p) + "/";
      const out = new Map<string, boolean>();
      for (const k of await dbKeys("files")) {
        if (!k.startsWith(prefix)) continue;
        const [name, ...rest] = k.slice(prefix.length).split("/");
        out.set(name!, rest.length > 0);
      }
      return [...out].map(([name, dir]) => ({ name, dir })).sort((a, b) => a.name.localeCompare(b.name));
    }
    try {
      const out: { name: string; dir: boolean }[] = [];
      for await (const [name, h] of (await dirHandle(p)).entries()) out.push({ name, dir: h.kind === "directory" });
      return out.sort((a, b) => a.name.localeCompare(b.name));
    } catch (e) {
      if (notFound(e) || e instanceof NeedFolderError) return [];
      throw e;
    }
  },
  mtimes: list => Promise.all(list.map(async p => {
    if (!onDisk(p)) return (await stored(p))?.mtime ?? null;
    try { return (await (await fileHandle(p, { silent: true })).getFile()).lastModified; }
    catch (e) { if (notFound(e) || e instanceof NeedFolderError) return null; throw e; }
  }))
};

/* ---------- Boîtes de dialogue ---------- */

const pickerTypes = (filters: Filter[] = []): PickerType[] =>
  filters.map(f => ({ description: f.name, accept: { "application/octet-stream": f.extensions.map(e => `.${e}`) } }));

/** Poignée de départ du sélecteur : le fichier ou le dossier du document concerné. */
async function startIn(p: string | undefined): Promise<FileSystemHandle | undefined> {
  if (!p?.startsWith(PREFIX)) return undefined;
  const m = await find(parse(p).id);
  return m?.file ?? m?.dir;
}

/** Navigateur sans sélecteur de fichiers : champ `<input type=file>`, fichiers importés dans le navigateur. */
function chooseWithInput(accept: string, multiple: boolean): Promise<File[] | null> {
  const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? true;
  if (!active) return Promise.reject(Object.assign(new Error("geste requis"), { name: "SecurityError" }));
  return new Promise(res => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => res([...(input.files ?? [])]);
    input.oncancel = () => res(null);
    input.click();
  });
}

/** Importe des fichiers dans un même volume (ils peuvent alors se référencer par leur nom). */
async function importFiles(files: File[]): Promise<string[]> {
  const id = newId("s");
  await putStored(id);
  const out: string[] = [];
  for (const f of files) {
    const p = toPath(id, [f.name]);
    await store(p, new Uint8Array(await f.arrayBuffer()));
    out.push(p);
  }
  return out;
}

async function open(o: OpenOptions): Promise<string | string[] | null> {
  const result = (list: string[]) => (!list.length ? null : o.multiple ? list : list[0]!);
  const ask = { title: o.title ?? "Ouvrir", message: "Choisis le fichier à ouvrir.", button: "Choisir un fichier" };
  if (!hasDiskAccess()) {
    const accept = (o.filters ?? []).flatMap(f => f.extensions.map(e => `.${e}`)).join(",");
    const files = await withGesture(ask, () => chooseWithInput(accept, !!o.multiple));
    return result(files?.length ? await importFiles(files) : []);
  }
  const start = await startIn(o.defaultPath);
  const types = pickerTypes(o.filters);
  const picked = await withGesture(ask, () => pickers().showOpenFilePicker!({ multiple: o.multiple, startIn: start, ...(types.length ? { types } : {}) }));
  if (!picked) return null;
  // Un fichier pris dans le dossier autorisé du document reste dans son volume : son chemin relatif a un sens.
  const anchor = o.defaultPath?.startsWith(PREFIX) ? await find(parse(o.defaultPath).id) : undefined;
  const out: string[] = [];
  for (const h of picked) {
    const parts = await anchor?.dir?.resolve(h).catch(() => null);
    if (!anchor || !parts) { out.push(await mountFile(h)); continue; }
    let i = 0;
    while (i < anchor.base.length && i < parts.length && anchor.base[i] === parts[i]) i++;
    out.push(toPath(anchor.id, [...Array<string>(anchor.base.length - i).fill(".."), ...parts.slice(i)]));
  }
  return result(out);
}

async function save(o: SaveOptions): Promise<string | null> {
  const proposed = o.defaultPath ? paths.basename(o.defaultPath) : "";
  const name = proposed && !proposed.startsWith("web:") ? proposed : `document${o.suffix ?? ""}`;
  if (!hasDiskAccess()) {
    if (!o.document) return DOWNLOAD + name;
    let chosen = (await ui.ask({ title: o.title ?? "Nouveau document", message: "Nom du fichier (gardé dans ce navigateur)", value: name }))?.trim().replace(/[\\/]/g, "-");
    if (!chosen) return null;
    if (o.suffix && !chosen.toLowerCase().endsWith(o.suffix)) chosen += o.suffix;
    const id = newId("s");
    await putStored(id);
    return toPath(id, [chosen]);
  }
  const start = await startIn(o.defaultPath);
  const types: PickerType[] = o.suffix
    ? [{ description: o.filters?.[0]?.name ?? "Document", accept: { "application/json": [o.suffix] } }]
    : pickerTypes(o.filters);
  const handle = await withGesture(
    { title: o.title ?? "Enregistrer", message: `Choisis où enregistrer « ${name} ».`, button: "Choisir l'emplacement" },
    () => pickers().showSaveFilePicker!({ suggestedName: name, startIn: start, ...(types.length ? { types } : {}) })
  );
  if (!handle) return null;
  if (o.suffix && !handle.name.toLowerCase().endsWith(o.suffix)) {
    ui.toast(`Garde l'extension « ${o.suffix} » : sans elle, Fabric ne saura pas rouvrir ce fichier.`, { kind: "warn" });
  }
  return mountFile(handle);
}

export const webDialogs: Platform["dialogs"] = {
  open,
  save,
  async saveSeries({ dir, stem, suffixes, ext, filters }) {
    const names = suffixes.map(s => `${stem}${s}.${ext}`);
    if (names.length === 1) {
      const one = await save({ defaultPath: paths.join(dir, names[0]!), filters });
      return one ? [one] : null;
    }
    if (!hasDiskAccess()) return names.map(n => DOWNLOAD + n);
    const start = await startIn(dir);
    const target = await withGesture(
      { title: "Exporter", message: `${names.length} fichiers vont être écrits : choisis leur dossier.`, button: "Choisir le dossier" },
      () => pickers().showDirectoryPicker!({ mode: "readwrite", startIn: start })
    );
    if (!target) return null;
    const root = await mountDir(target);
    return names.map(n => paths.join(root, n));
  }
};

/* ---------- Divers ---------- */

type DropItem = DataTransferItem & { getAsFileSystemHandle?(): Promise<FileSystemHandle | null> };

export const webFiles: Platform["files"] = {
  appDir: async () => toPath("app"),
  dataDir: async () => "web:/app/documents",
  emptyBin: async () => { throw new Error("Bin : application de bureau seulement."); },
  location(p) {
    if (!p.startsWith(PREFIX)) return paths.dirname(p);
    const { id } = parse(p);
    if (isStored(id)) return "Dans ce navigateur";
    const m = peek(id);
    return m?.dir ? [m.dir.name, ...m.base].join("/") : "Sur ton disque";
  },
  async needsFolder(p) {
    if (!p.startsWith(PREFIX) || isStored(parse(p).id)) return false;
    return !(await find(parse(p).id))?.dir;
  },
  ensureFolder: grantFolder,
  startup: async () => [],
  onDrop(drop, hover) {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    addEventListener("dragover", e => { if (hasFiles(e)) { e.preventDefault(); hover(true); } });
    addEventListener("dragleave", e => { if (!e.relatedTarget) hover(false); });
    addEventListener("drop", e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      hover(false);
      // Les poignées se demandent pendant l'événement, avant tout `await`.
      const items = [...e.dataTransfer!.items].filter(i => i.kind === "file") as DropItem[];
      const files = [...e.dataTransfer!.files];
      const handles = hasDiskAccess() && items[0]?.getAsFileSystemHandle ? items.map(i => i.getAsFileSystemHandle!()) : null;
      void (async () => {
        if (!handles) { drop(await importFiles(files)); return; }
        const out: string[] = [];
        for (const h of await Promise.all(handles)) {
          if (h?.kind === "file") out.push(await mountFile(h as FileSystemFileHandle));
          else if (h) ui.toast("Dépose des fichiers, pas un dossier.", { kind: "warn" });
        }
        drop(out);
      })().catch(err => ui.toast(`Dépôt impossible — ${(err as Error).message}`, { kind: "error" }));
    });
  }
};
