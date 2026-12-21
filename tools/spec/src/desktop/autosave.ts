/**
 * Quand enregistrer tout seul : après une courte pause, ou au plus tard `max` ms après la première modification si la
 * frappe ne s'arrête pas. Une écriture ratée est retentée plus tard. Sans DOM : testé avec une horloge simulée.
 */
export interface Clock {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realClock: Clock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: h => clearTimeout(h as ReturnType<typeof setTimeout>)
};

export const AUTOSAVE = { pause: 1000, max: 8000, retry: 15000 };

export class Autosave {
  private timer: unknown = null;
  private since: number | null = null;
  private readonly save: () => Promise<boolean>;
  private readonly clock: Clock;

  /** `save` : false si l'écriture a échoué et doit être retentée. */
  constructor(save: () => Promise<boolean>, clock: Clock = realClock) {
    this.save = save;
    this.clock = clock;
  }

  /** Une modification vient d'avoir lieu. */
  touch(): void {
    const now = this.clock.now();
    this.since ??= now;
    this.arm(Math.max(0, Math.min(AUTOSAVE.pause, this.since + AUTOSAVE.max - now)));
  }

  /** Enregistre sans attendre la pause (fenêtre quittée). */
  async run(): Promise<void> {
    if (this.timer !== null) this.clock.clear(this.timer);
    this.timer = this.since = null;
    if (!(await this.save()) && this.timer === null) this.arm(AUTOSAVE.retry);
  }

  private arm(ms: number): void {
    if (this.timer !== null) this.clock.clear(this.timer);
    this.timer = this.clock.set(() => void this.run(), ms);
  }
}
