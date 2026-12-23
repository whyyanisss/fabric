import { createDocument, parseDocument, serializeDocument, type SpecDocument } from "../../core/model/index.ts";
import { Tracker, type Patch } from "../../core/model/history.ts";
import { repairDocument, type Repair } from "../../core/model/repair.ts";
import type { WebviewMessage } from "../../shared/protocol.ts";

export type SyncState =
  | { kind: "loading" }
  | { kind: "ready"; migratedFrom: number | null }
  | { kind: "locked"; reason: "invalid-json" | "invalid" | "newer"; detail: string };

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: h => clearTimeout(h as ReturnType<typeof setTimeout>)
};

/**
 * Synchronisation webview ↔ fichier. Sans DOM : testée sous Node avec des minuteries simulées.
 *
 * - `receive(text)` : contenu du fichier envoyé par l'hôte. Une modification externe l'emporte toujours sur une
 *   modification locale pas encore envoyée (sinon on écraserait silencieusement un changement fait ailleurs).
 * - `update(fn)` : modifie le document, puis envoie le texte complet après `delay` ms (les rafales sont regroupées).
 * - Un fichier illisible ou d'une version future verrouille l'édition : aucune écriture n'est alors possible.
 * - Historique annuler / rétablir PAR DIFFÉRENCES (core/model/history.ts) : une étape par écriture envoyée (une
 *   rafale regroupée = une étape), qui ne contient que ce qui a changé. Une modification externe le réinitialise
 *   (son propre historique est celui de VS Code).
 */
export class DocSync {
  doc: SpecDocument | null = null;
  state: SyncState = { kind: "loading" };
  /** Dernier texte reçu ou envoyé, tel quel (détection de l'écho de nos propres écritures). */
  private lastText: string | null = null;
  /** Forme canonique (sérialisée par SPEC) du contenu actuel du fichier : base des comparaisons et de l'historique. */
  private saved: string | null = null;
  private pending: unknown = null;
  private mergeKey: string | null = null;
  /** Normalisation appliquée à chaque chargement (p. ex. hauteurs de texte recalculées) : ni étape ni écriture. */
  private normalizer: ((doc: SpecDocument) => void) | null = null;
  /** Conséquences d'une modification (tracé des connexions), dans la MÊME étape d'annulation. */
  private afterEdit: ((doc: SpecDocument) => void) | null = null;
  private tracker: Tracker | null = null;
  private undos: Patch[] = [];
  private redos: Patch[] = [];
  static readonly HISTORY_MAX = 200;
  private readonly post: (m: WebviewMessage) => void;
  private readonly onChange: () => void;
  private readonly delay: number;
  private readonly timers: Timers;
  private readonly now: () => string;

  constructor(
    post: (m: WebviewMessage) => void,
    onChange: () => void,
    delay = 200,
    timers: Timers = realTimers,
    now: () => string = () => new Date().toISOString()
  ) {
    this.post = post;
    this.onChange = onChange;
    this.delay = delay;
    this.timers = timers;
    this.now = now;
  }

  get editable(): boolean {
    return this.state.kind === "ready" && this.doc !== null;
  }

  get dirty(): boolean {
    return this.pending !== null;
  }

  /** Texte déjà connu (écho de notre propre écriture, enregistrement sous un autre nom) ? */
  knows(text: string): boolean {
    return text === this.lastText;
  }

  receive(text: string, fileName: string): void {
    if (this.knows(text)) return;
    this.cancelPending();
    this.lastText = text;
    const r = parseDocument(text);
    switch (r.status) {
      case "empty":
        this.doc = createDocument(titleFrom(fileName), this.now());
        this.state = { kind: "ready", migratedFrom: null };
        this.resetHistory();
        this.flush();
        break;
      case "ok":
        this.doc = r.doc;
        this.state = { kind: "ready", migratedFrom: r.migratedFrom };
        this.normalizer?.(r.doc);
        // L'historique part de la forme canonique : un fichier écrit à la main ou par un autre outil (autre mise
        // en forme JSON) ne doit pas créer d'étape fantôme au premier « annuler ».
        this.saved = serializeDocument(r.doc);
        this.resetHistory();
        break;
      case "invalid-json":
        this.lock("invalid-json", r.error);
        break;
      case "invalid":
        this.lock("invalid", r.errors.slice(0, 20).join("\n") + (r.errors.length > 20 ? `\n… et ${r.errors.length - 20} autres erreurs` : ""));
        break;
      case "newer":
        this.lock("newer", `Version du fichier : ${r.version}. Mets à jour l'extension SPEC pour l'éditer.`);
        break;
    }
    this.onChange();
  }

  /**
   * Modifie le document.
   * - `step = true` : action distincte (supprimer, renommer, déplacer…) — la modification en attente est d'abord
   *   écrite, pour que chaque action soit une étape d'annulation à part entière ;
   * - `step = "clé"` : action répétable (flèches du clavier) — fusionnée avec la précédente si elle porte la même
   *   clé et n'est pas encore écrite, sinon nouvelle étape ;
   * - `step = false` : regroupée avec ce qui est en attente.
   */
  update(mutate: (doc: SpecDocument) => void, step: boolean | string = false): boolean {
    if (!this.editable || !this.doc) return false;
    if (this.pending !== null && (step === true || (typeof step === "string" && step !== this.mergeKey))) this.flush();
    this.mergeKey = typeof step === "string" ? step : null;
    mutate(this.doc);
    this.afterEdit?.(this.doc);
    this.doc.meta.modified = this.now();
    this.cancelPending();
    this.pending = this.timers.set(() => this.flush(), this.delay);
    this.onChange();
    return true;
  }

  /** Envoie immédiatement la modification en attente (avant une commande, à la fermeture…). */
  flush(): void {
    const wasPending = this.pending !== null;
    this.cancelPending();
    if (!this.editable || !this.doc) return;
    const patch = this.tracker?.diff(this.doc);
    if (patch) {
      this.undos.push(patch);
      if (this.undos.length > DocSync.HISTORY_MAX) this.undos.shift();
      this.redos = []; // une nouvelle modification efface les états « à rétablir »
    }
    this.write();
    if (wasPending) this.onChange();
  }

  /**
   * Installe la normalisation et l'applique au document courant. Elle fait partie de l'état de départ : elle ne
   * crée pas d'étape d'annulation et n'écrit rien (le fichier sera corrigé à la prochaine modification).
   */
  setNormalizer(fn: (doc: SpecDocument) => void): void {
    this.normalizer = fn;
    if (!this.doc || !this.editable || this.pending !== null) return;
    fn(this.doc);
    this.saved = serializeDocument(this.doc);
    this.tracker?.reset(this.doc);
    this.onChange();
  }

  setAfterEdit(fn: (doc: SpecDocument) => void): void {
    this.afterEdit = fn;
  }

  get canUndo(): boolean {
    return this.editable && (this.undos.length > 0 || this.pending !== null);
  }

  get canRedo(): boolean {
    return this.editable && this.pending === null && this.redos.length > 0;
  }

  /** Nombre d'étapes annulables (tests, diagnostic). */
  get historyDepth(): number {
    return this.undos.length;
  }

  undo(): boolean {
    return this.step(this.undos, this.redos, "undo");
  }

  redo(): boolean {
    return this.step(this.redos, this.undos, "redo");
  }

  private step(from: Patch[], to: Patch[], dir: "undo" | "redo"): boolean {
    if (!this.editable || !this.doc || !this.tracker) return false;
    this.flush();
    const p = from.pop();
    if (!p) return false;
    this.tracker.apply(this.doc, p, dir);
    to.push(p);
    this.write();
    this.onChange();
    return true;
  }

  /** Écrit le document dans le fichier s'il diffère du contenu actuel. */
  private write(): void {
    if (!this.doc) return;
    const text = serializeDocument(this.doc);
    if (text === this.saved) return;
    this.lastText = this.saved = text;
    this.post({ type: "edit", text });
  }

  private resetHistory(): void {
    this.tracker = this.doc ? new Tracker(this.doc) : null;
    this.undos = [];
    this.redos = [];
  }

  /** Ce que « Réparer » changerait au document verrouillé ; null : rien à proposer. */
  proposedRepair(): Repair | null {
    return this.state.kind === "locked" && this.state.reason === "invalid" && this.lastText !== null ? repairDocument(this.lastText) : null;
  }

  /** Applique la réparation : le document redevient modifiable et le fichier est réécrit. */
  repair(): boolean {
    const r = this.proposedRepair();
    if (!r) return false;
    this.doc = r.doc;
    this.state = { kind: "ready", migratedFrom: null };
    this.normalizer?.(r.doc);
    this.saved = null;
    this.resetHistory();
    this.write();
    this.onChange();
    return true;
  }

  private lock(reason: "invalid-json" | "invalid" | "newer", detail: string): void {
    this.doc = null;
    this.saved = null;
    this.resetHistory();
    this.state = { kind: "locked", reason, detail };
    this.post({ type: "locked", reason, detail });
  }

  private cancelPending(): void {
    if (this.pending !== null) this.timers.clear(this.pending);
    this.pending = null;
  }
}

export function titleFrom(fileName: string): string {
  return fileName.replace(/\.spec\.json$/i, "").replace(/\.json$/i, "") || "Sans titre";
}
