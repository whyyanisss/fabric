import { platform } from "./platform/index.ts";
import { appRoot } from "./root.ts";

/**
 * Fabric tient dans une seule fenêtre : le lanceur et les outils s'y succèdent. Ce module garde le document ouvert
 * (confirmation avant de le quitter), redimensionne la fenêtre et ramène au lanceur (logo de l'outil ou Alt+Origine).
 */

let guard: (() => Promise<boolean>) | null = null;

/** Change de page. Le ● du titre est retiré : la question « enregistrer ? » a déjà été posée. */
function go(url: URL): void {
  document.title = document.title.replace(/^● /, "");
  location.assign(url);
}

/** Vrai le temps d'une action « ouvrir dans une nouvelle fenêtre ». */
let beside = false;

/** Pendant `action`, ce qu'elle ouvre va dans une nouvelle fenêtre et la page courante reste en place. */
export async function inNewWindow(action: () => Promise<unknown>): Promise<void> {
  beside = true;
  try { await action(); }
  finally { beside = false; }
}

/** Quitte la page courante pour `url`, après accord du document ouvert. La fenêtre prend la taille demandée. */
export async function navigate(url: URL, size?: { width: number; height: number }): Promise<void> {
  if (beside) { await platform.window.open(url.href, size?.width ?? 1280, size?.height ?? 820); return; }
  if (guard && !(await guard())) return;
  if (size) await platform.window.fit(size.width, size.height);
  go(url);
}

export const win = {
  /** Une adresse de Fabric, dans la fenêtre telle qu'elle est. */
  go: (url: string) => navigate(new URL(url, location.href)),
  setTitle: (title: string) => platform.window.setTitle(title),
  /** Quitte l'outil sans rien demander (création annulée, ou fermeture déjà confirmée) : retour au lanceur. */
  close: async (): Promise<void> => go(appRoot()),
  /** `canClose` est appelé avant de quitter le document ou de fermer la fenêtre ; false annule. */
  async guardClose(canClose: () => Promise<boolean>): Promise<void> {
    guard = canClose;
    await platform.window.guardClose(canClose);
  },
  fit: (width: number, height: number) => platform.window.fit(width, height)
};

/**
 * Demande de navigation venue d'un autre script de la page (sdk/palette.ts) : lui n'a pas accès au document ouvert,
 * donc c'est ici qu'on l'enregistre ou qu'on pose la question.
 */
export interface GoRequest { url: string; size?: { width: number; height: number }; beside?: boolean }
if (typeof document !== "undefined" && typeof addEventListener === "function") {
  addEventListener("fabric:go", e => {
    const { url, size, beside } = (e as CustomEvent<GoRequest>).detail;
    const run = () => navigate(new URL(url), size);
    void (beside ? inNewWindow(run) : run());
  });
}

// Dans une page d'outil seulement : le logo de la barre et Alt+Origine reviennent au lanceur.
if (typeof document !== "undefined" && location.pathname.includes("/tools/")) {
  const home = () => void navigate(appRoot());
  addEventListener("click", e => { if ((e.target as Element).closest?.("#top .logo")) home(); });
  addEventListener("keydown", e => { if (e.altKey && e.key === "Home") { e.preventDefault(); home(); } }, true);
}
