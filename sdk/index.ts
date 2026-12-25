/**
 * SDK de Fabric : tout ce qu'un outil peut utiliser de la plateforme.
 *
 *   native    fichiers, boîtes de dialogue, polices, signaux entre fenêtres
 *   platform  les deux réalisations de ces services : bureau (Tauri) et navigateur (GitHub Pages)
 *   path      chemins Windows, POSIX et virtuels, sans Node
 *   ui        notifications et fenêtres modales
 *   tools     registre des outils, ouverture d'une fenêtre d'outil, fichiers récents
 *   window    titre et fermeture de la fenêtre courante
 *   document  fichier ouvert par un outil : enregistrer, modifié, fermeture, raccourcis
 */
export * as path from "./path.ts";
export * as ui from "./ui.ts";
export {
  fs, shell, fonts, files, bus, openDialog, saveDialog, saveSeries,
  watchFiles, toBase64, fromBase64, sha1Hex, type FaceFile
} from "./native.ts";
export { listTools, toolUrl, toolForFile, openTool, byLastUse, recentFiles, addRecent, removeRecent, moveRecent, setPin, isPinned, type ToolManifest } from "./tools.ts";
export { win, inNewWindow } from "./window.ts";
export { newPath, toolDir, safeName } from "./data.ts";
export { openDocument, DocumentSession, type DocumentOptions } from "./document.ts";
export { Autosave } from "./autosave.ts";
export { keepVersion, followVersions } from "./versions-store.ts";
export { platform } from "./platform/index.ts";
