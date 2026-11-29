/**
 * SDK de Fabric : tout ce qu'un outil peut utiliser de la plateforme.
 *
 *   native  fichiers, polices, ouverture dans le système (commandes Rust)
 *   path    chemins Windows / POSIX sans Node
 *   ui      notifications et fenêtres modales
 *   tools   registre des outils, ouverture d'une fenêtre d'outil, fichiers récents
 *   window  titre et fermeture de la fenêtre courante
 *   document  fichier ouvert par un outil : enregistrer, modifié, fermeture, raccourcis
 */
export * as path from "./path.ts";
export * as ui from "./ui.ts";
export { fs, shell, fonts, watchFiles, toBase64, fromBase64, sha1Hex, type FaceFile } from "./native.ts";
export { listTools, toolForFile, openTool, recentFiles, addRecent, removeRecent, type ToolManifest } from "./tools.ts";
export { win } from "./window.ts";
export { openDocument, DocumentSession, type DocumentOptions } from "./document.ts";
export { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
