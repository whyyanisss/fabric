import type { FontPayload } from "../core/text/fonts.ts";
import type { DefaultStyle, Defaults } from "../core/model/defaults.ts";
import type { ComponentDef, LibraryEntry } from "../core/library/library.ts";

/**
 * Messages échangés entre l'hôte (extension VS Code) et la webview. Le document voyage toujours sous forme de
 * texte complet : l'hôte reste la seule source de vérité (TextDocument de VS Code, donc sauvegarde, état
 * « modifié », git et annulation native fonctionnent sans code supplémentaire).
 */

/** Hôte → webview. */
export type HostMessage =
  /** Contenu du fichier (ouverture ou modification externe : éditeur texte, git, annuler de VS Code). */
  | { type: "load"; text: string; fileName: string }
  /** État du fichier sur le disque (Fabric ; VS Code l'affiche lui-même et n'envoie rien). */
  | { type: "fileState"; state: "saved" | "modified" | "failed" }
  /** Bibliothèques de composants (intégrée, personnelle, espace de travail), à l'ouverture et à chaque changement. */
  | { type: "library"; libraries: LibraryEntry[] }
  /** Familles de polices disponibles (machine + dossier `fonts/` du document), polices variables exclues. */
  | { type: "fontList"; families: { name: string; mono: boolean; faces: number }[] }
  /** Octets (base64) des 10 clés de police pour un couple de familles ; `missing` : remplacées par la police embarquée. */
  | { type: "fonts"; key: string; fonts: FontPayload; missing: string[] }
  /** Fichier Verilog choisi pour l'import (J13) : chemin relatif au document (séparateur /) et texte. */
  | { type: "verilogFile"; file: string; text: string }
  /** Texte des sources Verilog liées (null : fichier introuvable). Renvoyé aussi quand un fichier change sur le disque. */
  | { type: "sources"; texts: Record<string, string | null> }
  /** Image enregistrée à côté du document (J15) ; `req` reprend la demande, `dataUrl` sert à l'affichage. */
  | { type: "assetSaved"; req: number; asset: { id: string; mime: string; path: string }; dataUrl: string }
  /** Données (URL data:) des images du document ; null : fichier introuvable. */
  | { type: "assetData"; data: Record<string, string | null> }
  /** Code du paquet MathJax (dist/mathjax.js), envoyé à la première formule. */
  | { type: "mathCode"; code: string }
  /** PNG (base64) demandé par « Copier comme image » (`exportImage` avec `copy`) ; null : rendu impossible. */
  | { type: "clipboardImage"; data: string | null }
  /** Ctrl+Z / Ctrl+Y dans VS Code (raccourcis de l'extension) : historique de la webview. */
  | { type: "undo" }
  | { type: "redo" }
  /** Styles par défaut (tous documents), à l'ouverture et à chaque changement. */
  | { type: "defaults"; defaults: Defaults };

/** Webview → hôte. */
export type WebviewMessage =
  | { type: "ready" }
  /** Enregistre (ou oublie, null) le style par défaut d'un genre d'objet. */
  | { type: "setDefault"; key: string; value: DefaultStyle | null }
  /** Nouveau contenu complet du fichier, produit par la webview. */
  | { type: "edit"; text: string }
  /** Le fichier est illisible : l'hôte prévient l'utilisateur et propose l'éditeur texte. */
  | { type: "locked"; reason: "invalid-json" | "invalid" | "newer"; detail: string }
  | { type: "command"; command: "viewJson" }
  /** Export du document tel qu'enregistré (la webview envoie d'abord sa modification en attente). */
  | { type: "export"; format: "pdf"; pages?: number[] }
  /**
   * Export SVG / PNG / JSON (jalon J10). Étendue : document (une image par page), page, ou sélection d'objets.
   * SVG : texte conservé (polices embarquées) ou converti en tracés. PNG : résolution et fond.
   */
  | { type: "exportImage"; format: "svg" | "png"; scope: "document" | "page" | "selection"; pageId?: string; ids?: string[]; textMode?: "text" | "paths"; dpi?: number; transparent?: boolean; copy?: boolean }
  | { type: "exportJson" }
  /** Cahier : les documents SPEC du dossier, en un seul PDF (Fabric seulement). */
  | { type: "exportNotebook" }
  | { type: "listFonts" }
  /** Choisir un fichier Verilog à importer (J13). */
  | { type: "pickVerilog" }
  /** MathJax demandé (première formule composée). */
  | { type: "needMath" }
  /** Enregistrer une image collée ou glissée (base64), ou en choisir une sur le disque. */
  | { type: "saveAsset"; req: number; mime: string; data: string }
  /** Lire les images du document (chemins relatifs). */
  | { type: "loadAssets"; paths: string[] }
  /** Lire (et surveiller) les sources Verilog liées aux blocs du document. */
  | { type: "readSources"; files: string[] }
  /** Polices du document (meta.fonts) différentes de celles chargées : l'hôte envoie leurs octets. */
  | { type: "needFonts"; sans: string; mono: string; extra?: string[] }
  /** Enregistre un composant dans la bibliothèque personnelle ou d'espace de travail. */
  | { type: "saveComponent"; scope: "personal" | "workspace"; def: ComponentDef }
  /** Retire un composant de sa bibliothèque ; l'hôte propose d'annuler. */
  | { type: "removeComponent"; scope: "personal" | "workspace"; id: string };
