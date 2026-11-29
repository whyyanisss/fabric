import { appRoot } from "../../root.ts";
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

/** Vrai pendant une fermeture voulue : le navigateur n'a pas à avertir. */
let closing = false;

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
    open: openFile
  },
  fonts: webFonts,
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
    async close() {
      closing = true;
      window.close();
      // Un onglet que l'utilisateur a ouvert lui-même ne se ferme pas : retour au hub.
      setTimeout(() => { if (!window.closed) location.assign(appRoot()); }, 200);
    },
    // Un navigateur ne permet pas d'interroger l'utilisateur à la fermeture : il avertit si le titre porte ●.
    async guardClose() {
      addEventListener("beforeunload", e => { if (!closing && document.title.startsWith("●")) e.preventDefault(); });
    },
    async open({ url, label }) {
      const target = new URL(url, appRoot()).href;
      let w = window.open("", label);
      if (!w) {
        // Nouvel onglet retenu (souvent : trop de temps passé dans le sélecteur de fichiers).
        const r = await ui.choose({
          title: "Ouvrir le document",
          message: "Le navigateur a retenu le nouvel onglet.",
          buttons: [{ id: "here", label: "Ouvrir ici" }, { id: "tab", label: "Nouvel onglet", primary: true }]
        });
        if (r === "here") location.assign(target);
        if (r !== "tab") return;
        w = window.open("", label);
        if (!w) { location.assign(target); return; }
      }
      if (w.location.href === "about:blank") w.location.href = target;
      else w.focus();
    }
  }
};
