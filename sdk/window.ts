import { platform } from "./platform/index.ts";

/** Fenêtre (ou onglet) courant d'un outil : titre (avec ● si modifié), fermeture et garde à la fermeture. */
export const win = platform.window;
