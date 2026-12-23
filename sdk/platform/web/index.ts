import * as paths from "../../path.ts";
import * as ui from "../../ui.ts";
import type { Platform } from "../types.ts";
import { download, mimeOf, webDialogs, webFiles, webFs } from "./files.ts";
import { webFonts } from "./fonts.ts";
import { hasDiskAccess } from "./fsa.ts";

/** Fabric dans un navigateur, sans rien d'installé (GitHub Pages). Tout reste sur la machine : aucun envoi réseau. */

/* ---------- Signaux entre onglets ---------- */

const listeners = new Map<string, Set<() => void>>();
let channel: BroadcastChannel | null = null;
const deliver = (name: string) => { for (const fn of listeners.get(name) ?? []) fn(); };
function bus(): BroadcastChannel {
  if (!channel) {
    channel = new BroadcastChannel("fabric");
    channel.onmessage = e => deliver(String(e.data));
  }
  return channel;
}

async function openFile(p: string): Promise<void> {
  try {
    const bytes = await webFs.readBytes(p);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(p) }));
    if (!window.open(url, "_blank")) download(paths.basename(p), bytes);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    ui.toast(`Ouverture impossible — ${(e as Error).message}`, { kind: "error" });
  }
}

export const web: Platform = {
  kind: "web",
  get notice() {
    return hasDiskAccess() ? null
      : "Ce navigateur n'écrit pas sur ton disque : les documents restent dans le navigateur, pense à les télécharger. Chrome et Edge enregistrent directement.";
  },
  fs: webFs,
  dialogs: webDialogs,
  files: webFiles,
  shell: {
    actions: p => (p.startsWith("download:") ? [] : [{ label: "Ouvrir", run: () => void openFile(p) }]),
    open: openFile,
    vscode: async () => { throw new Error("VS Code : application de bureau seulement."); }
  },
  fonts: webFonts,
  phone: {
    available: async () => false,
    start: async () => { throw new Error("Photos du téléphone : application de bureau seulement."); },
    next: async () => ({ open: false, photos: [] }),
    stop: async () => {}
  },
  bus: {
    async emit(name) { bus().postMessage(name); deliver(name); },
    async listen(name, fn) {
      bus();
      let set = listeners.get(name);
      if (!set) listeners.set(name, (set = new Set()));
      set.add(fn);
    }
  },
  window: {
    setTitle: async () => {}, // `document.title` suffit
    // Un navigateur ne permet pas d'interroger l'utilisateur à la fermeture : il avertit si le titre porte ●.
    async guardClose() {
      addEventListener("beforeunload", e => { if (document.title.startsWith("●")) e.preventDefault(); });
    },
    fit: async () => {}, // la taille d'un onglet appartient à l'utilisateur
    async open(url) { if (!window.open(url, "_blank")) throw new Error("fenêtre bloquée par le navigateur"); }
  }
};
