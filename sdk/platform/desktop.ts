import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { appDataDir } from "@tauri-apps/api/path";
import { getCurrentWebview, type DragDropEvent } from "@tauri-apps/api/webview";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Window, getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as path from "../path.ts";
import type { FaceFile, Platform, SaveOptions } from "./types.ts";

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
    listDir: p => invoke<{ name: string; dir: boolean }[]>("list_dir", { path: p }),
    mtimes: paths => invoke<(number | null)[]>("mtimes", { paths })
  },
  dialogs: {
    open: o => open({ title: o.title, defaultPath: o.defaultPath, filters: o.filters, multiple: o.multiple }),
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
    open: p => invoke<void>("open_path", { path: p })
  },
  fonts: {
    systemDirs: () => invoke<string[]>("system_font_dirs"),
    scan: dirs => invoke<FaceFile[]>("scan_fonts", { dirs })
  },
  bus: {
    emit: name => emit(name),
    listen: async (name, fn) => { await listen(name, () => fn()); }
  },
  window: {
    setTitle: title => getCurrentWindow().setTitle(title),
    close: () => getCurrentWindow().destroy(),
    async guardClose(canClose) {
      await getCurrentWindow().onCloseRequested(async e => {
        if (!(await canClose())) e.preventDefault();
      });
    },
    async open({ url, label, title, width, height }) {
      const existing = await Window.getByLabel(label);
      if (existing) {
        await existing.unminimize();
        await existing.setFocus();
        return;
      }
      // dragDropEnabled: false — sinon Tauri intercepte le glisser-déposer HTML (images déposées dans un outil).
      const w = new WebviewWindow(label, { url: `/${url}`, title, width, height, minWidth: 720, minHeight: 480, center: true, dragDropEnabled: false });
      await new Promise<void>((res, rej) => {
        void w.once("tauri://created", () => res());
        void w.once("tauri://error", (e: { payload: unknown }) => rej(new Error(String(e.payload))));
      });
    }
  }
};
