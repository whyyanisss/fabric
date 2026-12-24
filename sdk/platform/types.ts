/**
 * Tout ce que Fabric attend de la machine. Deux réalisations : `desktop.ts` (commandes Tauri, ou leur simulation par
 * `npm start`) et `web/` (navigateur seul, pour GitHub Pages). Les outils ne voient que le SDK : ils ne savent pas
 * laquelle tourne.
 *
 * Un « chemin » est une chaîne : chemin du système sur le bureau, chemin virtuel (`web:/<volume>/…`) dans le
 * navigateur. `sdk/path.ts` manipule les deux.
 */

export interface Filter { name: string; extensions: string[] }

export interface OpenOptions {
  title?: string;
  /** Dossier (ou fichier) à partir duquel choisir ; dans le navigateur, il désigne aussi le document concerné. */
  defaultPath?: string;
  filters?: Filter[];
  multiple?: boolean;
  /** Choisir un dossier (bureau seulement). */
  directory?: boolean;
}

export interface SaveOptions {
  title?: string;
  defaultPath?: string;
  filters?: Filter[];
  /** Suffixe imposé au nom choisi, ex. `.spec.json`. */
  suffix?: string;
  /** Un document qu'on rouvrira (et non un export). */
  document?: boolean;
}

/** Plusieurs fichiers d'une même série (`<stem><suffixe>.<ext>`), ex. une image par page. */
export interface SeriesOptions {
  dir: string;
  stem: string;
  suffixes: string[];
  ext: string;
  filters?: Filter[];
}

export interface FaceFile {
  path: string;
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  mono: boolean;
  variable: boolean;
}

/** Envoi de photos depuis le téléphone, par une page que Fabric sert sur le réseau local. */
export interface PhoneSession { id: string; url: string; qr: { size: number; d: string } }

export interface ShellAction { label: string; run: () => void }

export interface Platform {
  kind: "desktop" | "web";
  /** Limite à signaler à l'utilisateur (hub), ou null. */
  notice: string | null;
  fs: {
    readText(path: string): Promise<string>;
    /** Écriture atomique : jamais de fichier à moitié écrit. */
    writeText(path: string, text: string): Promise<void>;
    readBytes(path: string): Promise<Uint8Array>;
    writeBytes(path: string, bytes: Uint8Array): Promise<void>;
    exists(path: string): Promise<boolean>;
    mkdir(path: string): Promise<void>;
    /** Renomme ou déplace un fichier ou un dossier, sans rien écraser (bureau seulement). */
    rename(from: string, to: string): Promise<void>;
    listDir(path: string): Promise<{ name: string; dir: boolean }[]>;
    /** Dates de modification en ms (null : fichier absent). */
    mtimes(paths: string[]): Promise<(number | null)[]>;
  };
  dialogs: {
    open(o: OpenOptions): Promise<string | string[] | null>;
    save(o: SaveOptions): Promise<string | null>;
    saveSeries(o: SeriesOptions): Promise<string[] | null>;
  };
  files: {
    /** Dossier des données de l'application. */
    appDir(): Promise<string>;
    /** Dossier des documents de l'utilisateur dans Fabric (`data/`, dans les sources de Fabric). */
    dataDir(): Promise<string>;
    /** Supprime définitivement le contenu du bin de `dataDir` (bureau seulement). */
    emptyBin(): Promise<void>;
    /** Où se trouve un fichier, en clair (liste des récents). */
    location(path: string): string;
    /** Les fichiers voisins de `path` (images, sources) sont-ils hors de portée sans autorisation ? */
    needsFolder(path: string): Promise<boolean>;
    /** Obtient l'accès au dossier de `path` ; false si refusé. Toujours vrai sur le bureau. */
    ensureFolder(path: string): Promise<boolean>;
    /** Fichiers passés au lancement. */
    startup(): Promise<string[]>;
    /** Fichiers déposés sur la fenêtre. */
    onDrop(drop: (paths: string[]) => void, hover: (on: boolean) => void): void;
  };
  shell: {
    /** Ce qu'on peut proposer après avoir écrit un fichier (« Ouvrir », « Dossier »). */
    actions(path: string): ShellAction[];
    open(path: string): Promise<void>;
    /** VS Code sur un fichier ou un dossier (bureau seulement). */
    vscode(path: string): Promise<void>;
  };
  fonts: {
    systemDirs(): Promise<string[]>;
    scan(dirs: string[]): Promise<FaceFile[]>;
  };
  phone: {
    /** Vrai avec `npm start` seulement : ni la coque Tauri ni le navigateur seul n'ont ce serveur. */
    available(): Promise<boolean>;
    start(): Promise<PhoneSession>;
    /** Photos arrivées depuis l'appel précédent ; attend un moment s'il n'y en a pas. */
    next(id: string): Promise<{ open: boolean; photos: { mime: string; data: string }[] }>;
    stop(id: string): Promise<void>;
  };
  /** Signaux entre fenêtres (la fenêtre émettrice le reçoit aussi). */
  bus: {
    emit(name: string): Promise<void>;
    listen(name: string, fn: () => void): Promise<void>;
  };
  window: {
    setTitle(title: string): Promise<void>;
    /** `canClose` est appelé à la fermeture ; false l'annule (le navigateur, lui, se contente d'avertir). */
    guardClose(canClose: () => Promise<boolean>): Promise<void>;
    /** Redimensionne et centre la fenêtre (sans effet dans un onglet de navigateur). */
    fit(width: number, height: number): Promise<void>;
    /** Ouvre `url` dans une nouvelle fenêtre, sans toucher à celle-ci. */
    open(url: string, width: number, height: number): Promise<void>;
  };
}
