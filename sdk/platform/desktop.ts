import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { appDataDir } from "@tauri-apps/api/path";
import { getCurrentWebview, type DragDropEvent } from "@tauri-apps/api/webview";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as path from "../path.ts";
import type { FaceFile, PhoneSession, Platform, SaveOptions } from "./types.ts";

/** Application de bureau : commandes Rust de `src-tauri` (simulées par Node avec `npm start`). */

/** Ajoute `suffix` au nom choisi s'il manque (`x.json` → `x.spec.json`). */
function withSuffix(target: string, suffix: string): string {
  if (target.toLowerCase().endsWith(suffix)) return target;
  const ext = suffix.split(".").pop()!;
  const stem = suffix.slice(0, -ext.length - 1); // `.cell.json` → `.cell`
  return target.replace(new RegExp(`(${stem.replace(/\./g, "\\.")})?(\\.${ext})?$`, "i"), suffix);
}

const saveOne = async (o: SaveOptions): Promise<string | null> => {
  const target = await save({ title: o.title, defaultPath: o.defaultPath, filters: o.filters });
  return target && o.suffix ? withSuffix(target, o.suffix) : target;
};

export const desktop: Platform = {
  kind: "desktop",
  notice: null,
  fs: {
    readText: p => invoke<string>("read_text", { path: p }),
    writeText: (p, text) => invoke<void>("write_text", { path: p, text }),
    readBytes: async p => new Uint8Array(await invoke<ArrayBuffer>("read_bytes", { path: p })),
    writeBytes: (p, bytes) => invoke<void>("write_bytes", bytes, { headers: { "x-path": encodeURIComponent(p) } }),
    exists: p => invoke<boolean>("exists", { path: p }),
    mkdir: p => invoke<void>("mkdir", { path: p }),
    rename: (from, to) => invoke<void>("rename", { from, to }),
    listDir: p => invoke<{ name: string; dir: boolean }[]>("list_dir", { path: p }),
    mtimes: paths => invoke<(number | null)[]>("mtimes", { paths })
  },
  dialogs: {
    open: o => open({ title: o.title, defaultPath: o.defaultPath, filters: o.filters, multiple: o.multiple, directory: o.directory }),
    save: saveOne,
    /** Une seule boîte : le nom choisi pour le premier fichier donne le dossier et la base des autres. */
    async saveSeries({ dir, stem, suffixes, ext, filters }) {
      const first = await saveOne({ defaultPath: path.join(dir, `${stem}${suffixes[0]}.${ext}`), filters });
      if (!first) return null;
      if (suffixes.length === 1) return [first];
      const base = first.replace(new RegExp(`(${suffixes[0]!.replace(/-/g, "\\-")})?\\.${ext}$`, "i"), "");
      return suffixes.map(s => `${base}${s}.${ext}`);
    }
  },
  files: {
    appDir: () => appDataDir(),
    dataDir: () => invoke<string>("data_dir"),
    emptyBin: () => invoke<void>("empty_bin"),
    location: p => path.dirname(p),
    needsFolder: async () => false,
    ensureFolder: async () => true,
    startup: () => invoke<string[]>("startup_files"),
    onDrop(drop, hover) {
      void getCurrentWebview().onDragDropEvent((e: { payload: DragDropEvent }) => {
        const t = e.payload.type;
        hover(t === "enter" || t === "over");
        if (e.payload.type === "drop") drop(e.payload.paths);
      });
    }
  },
  shell: {
    actions: p => [
      { label: "Ouvrir", run: () => void invoke("open_path", { path: p }) },
      { label: "Dossier", run: () => void invoke("reveal_path", { path: p }) }
    ],
    open: p => invoke<void>("open_path", { path: p }),
    vscode: p => invoke<void>("vscode_open", { path: p })
  },
  fonts: {
    systemDirs: () => invoke<string[]>("system_font_dirs"),
    scan: dirs => invoke<FaceFile[]>("scan_fonts", { dirs })
  },
  phone: {
    available: () => invoke<boolean>("phone_available").catch(() => false),
    start: () => invoke<PhoneSession>("phone_start"),
    next: id => invoke<{ open: boolean; photos: { mime: string; data: string }[] }>("phone_next", { id }),
    stop: id => invoke<void>("phone_stop", { id })
  },
  bus: {
    emit: name => emit(name),
    listen: async (name, fn) => { await listen(name, () => fn()); }
  },
  window: {
    setTitle: title => getCurrentWindow().setTitle(title),
    async guardClose(canClose) {
      await getCurrentWindow().onCloseRequested(async e => {
        if (!(await canClose())) e.preventDefault();
      });
    },
    async fit(width, height) {
      const w = Math.min(width, screen.availWidth), h = Math.min(height, screen.availHeight);
      // Tauri ; avec `npm start` (fenêtre Edge), ces appels sont sans effet et `resizeTo` prend le relais.
      try { const cur = getCurrentWindow(); await cur.setSize(new LogicalSize(w, h)); await cur.center(); } catch { /* refusé */ }
      resizeTo(w, h);
      moveTo(Math.max(0, (screen.availWidth - w) / 2), Math.max(0, (screen.availHeight - h) / 2));
    },
    open(url, width, height) {
      const w = new WebviewWindow(`w-${Date.now()}`, { url, width: Math.min(width, screen.availWidth), height: Math.min(height, screen.availHeight), center: true, title: "Fabric" });
      return new Promise((done, fail) => {
        void w.once("tauri://created", () => done());
        void w.once("tauri://error", (e: { payload: unknown }) => fail(new Error(String(e.payload))));
      });
    }
  }
};
