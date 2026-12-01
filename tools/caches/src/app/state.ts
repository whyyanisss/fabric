/** L'étude en cours : le document, la trace qui en découle et la machine qui la rejoue. */

import { cacheErrors, memoryErrors, trace, type CacheDocument } from "../core/document.ts";
import { Machine } from "../core/system.ts";
import type { Trace, TraceError } from "../core/trace.ts";

/** « source » : accès à rejouer ; « config » : machine ; « position » : on a avancé ou reculé. */
export type Change = "source" | "config" | "position";

const NOTHING: Trace = { accesses: [], instructions: 0, pipelineCycles: null, warning: null };

export class State {
  doc: CacheDocument;
  machine!: Machine;
  trace: Trace = NOTHING;
  /** Pourquoi la source ne donne pas de trace. */
  error: TraceError | null = null;
  private listeners = new Set<(change: Change) => void>();

  constructor(doc: CacheDocument) {
    this.doc = doc;
    this.rebuildTrace();
  }

  subscribe(fn: (change: Change) => void): void {
    this.listeners.add(fn);
  }

  private emit(change: Change): void {
    for (const fn of this.listeners) fn(change);
  }

  private rebuildTrace(): void {
    const t = trace(this.doc);
    this.error = "accesses" in t ? null : t;
    this.trace = "accesses" in t ? t : NOTHING;
    this.machine = new Machine(this.doc, this.trace);
  }

  /** La source a changé : la trace est recalculée et rejouée depuis le début. */
  setSource(change: Partial<CacheDocument>): void {
    Object.assign(this.doc, change);
    this.rebuildTrace();
    this.emit("source");
  }

  /** La machine a changé : on reste au même endroit de la trace. Renvoie les raisons d'un refus. */
  setConfig(change: Partial<CacheDocument>): string[] {
    const next = { ...this.doc, ...change };
    const errors = [
      ...next.data ? cacheErrors(next.data).map(e => `Cache de données — ${e}`) : [],
      ...next.instruction ? cacheErrors(next.instruction).map(e => `Cache d'instructions — ${e}`) : [],
      ...next.memory ? memoryErrors(next.memory) : []
    ];
    if (errors.length) return errors;
    this.doc = next;
    const position = this.machine.position;
    this.machine = new Machine(next, this.trace);
    this.machine.seek(position);
    this.emit("config");
    return [];
  }

  replace(doc: CacheDocument): void {
    this.doc = doc;
    this.rebuildTrace();
    this.emit("source");
  }

  move(fn: (machine: Machine) => unknown): void {
    fn(this.machine);
    this.emit("position");
  }
}
