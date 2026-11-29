import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Fenêtre courante d'un outil : titre (avec ● si modifié) et garde à la fermeture.
 */
export const win = {
  setTitle: (title: string) => getCurrentWindow().setTitle(title),
  close: () => getCurrentWindow().destroy(),
  /**
   * `canClose` est appelé quand l'utilisateur ferme la fenêtre ; s'il renvoie false, la fermeture est annulée
   * (ex. « Enregistrer les modifications ? » → Annuler).
   */
  guardClose: (canClose: () => Promise<boolean>) =>
    getCurrentWindow().onCloseRequested(async e => {
      if (!(await canClose())) e.preventDefault();
    })
};
