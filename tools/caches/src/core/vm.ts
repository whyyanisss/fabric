/** Mémoire virtuelle paginée : TLB, table des pages (un ou deux niveaux), cases physiques et remplacement. */

import { log2, randomSource, type Replacement } from "./cache.ts";

export interface VmConfig {
  /** Octets par page (puissance de 2). */
  pageBytes: number;
  levels: 1 | 2;
  tlbEntries: number;
  /** Voies de la TLB ; égal au nombre d'entrées : totalement associative. */
  tlbWays: number;
  tlbReplacement: Replacement;
  /** Nombre de cases de la mémoire physique. */
  frames: number;
  /** « clock » : seconde chance sur le bit de référence (approximation NRU de LRU). */
  pageReplacement: "lru" | "fifo" | "clock";
}

export interface TlbEntry { valid: boolean; vpn: number; frame: number; loaded: number; used: number }

export interface Frame {
  /** Page présente dans la case ; null : case libre. */
  vpn: number | null;
  dirty: boolean;
  referenced: boolean;
  loaded: number;
  used: number;
}

export interface VmResult {
  vpn: number;
  offset: number;
  /** Index dans les tables, du premier niveau au dernier. */
  indexes: number[];
  tlbHit: boolean;
  tlbSet: number;
  tlbWay: number;
  pageFault: boolean;
  frame: number;
  physical: number;
  /** Page chassée de la mémoire physique ; « dirty » : elle doit être réécrite sur le disque. */
  evicted: { vpn: number; dirty: boolean } | null;
}

export interface VmStats {
  accesses: number;
  tlbHits: number;
  tlbMisses: number;
  pageFaults: number;
  /** Pages modifiées réécrites sur le disque. */
  pageWrites: number;
}

/** Largeurs des champs d'une adresse virtuelle de 32 bits : index de chaque niveau puis déplacement. */
export function virtualBits(c: Pick<VmConfig, "pageBytes" | "levels">): { indexes: number[]; offset: number } {
  const offset = log2(c.pageBytes), vpn = 32 - offset;
  return { indexes: c.levels === 1 ? [vpn] : [Math.ceil(vpn / 2), Math.floor(vpn / 2)], offset };
}

export class VirtualMemory {
  readonly config: VmConfig;
  readonly tlb: TlbEntry[][];
  readonly frames: Frame[];
  /** Pages présentes : numéro de page → case. */
  readonly pages = new Map<number, number>();
  readonly stats: VmStats = { accesses: 0, tlbHits: 0, tlbMisses: 0, pageFaults: 0, pageWrites: 0 };
  private clock = 0;
  private hand = 0;
  private used = 0;
  private random = randomSource(7);

  constructor(config: VmConfig) {
    this.config = config;
    this.tlb = Array.from({ length: config.tlbEntries / config.tlbWays }, () =>
      Array.from({ length: config.tlbWays }, () => ({ valid: false, vpn: 0, frame: 0, loaded: 0, used: 0 })));
    this.frames = Array.from({ length: config.frames }, () => ({ vpn: null, dirty: false, referenced: false, loaded: 0, used: 0 }));
  }

  translate(addr: number, write: boolean): VmResult {
    const a = addr >>> 0, { pageBytes } = this.config;
    const vpn = Math.floor(a / pageBytes), offset = a % pageBytes;
    const bits = virtualBits(this.config).indexes;
    const indexes = bits.length === 1 ? [vpn] : [Math.floor(vpn / 2 ** bits[1]!), vpn % 2 ** bits[1]!];
    const now = ++this.clock;
    this.stats.accesses++;

    const tlbSet = vpn % this.tlb.length, set = this.tlb[tlbSet]!;
    let tlbWay = set.findIndex(e => e.valid && e.vpn === vpn);
    const tlbHit = tlbWay >= 0;
    let pageFault = false, evicted: VmResult["evicted"] = null;
    let frame: number;

    if (tlbHit) {
      this.stats.tlbHits++;
      set[tlbWay]!.used = now;
      frame = set[tlbWay]!.frame;
    } else {
      this.stats.tlbMisses++;
      const present = this.pages.get(vpn);
      if (present !== undefined) frame = present;
      else {
        pageFault = true;
        this.stats.pageFaults++;
        frame = this.used < this.frames.length ? this.used++ : this.victim();
        const old = this.frames[frame]!;
        if (old.vpn !== null) {
          evicted = { vpn: old.vpn, dirty: old.dirty };
          if (old.dirty) this.stats.pageWrites++;
          this.pages.delete(old.vpn);
          this.invalidate(old.vpn);
        }
        Object.assign(old, { vpn, dirty: false, referenced: false, loaded: now, used: now });
        this.pages.set(vpn, frame);
      }
      tlbWay = this.tlbVictim(set);
      Object.assign(set[tlbWay]!, { valid: true, vpn, frame, loaded: now, used: now });
    }

    const f = this.frames[frame]!;
    f.referenced = true;
    f.used = now;
    if (write) f.dirty = true;
    return { vpn, offset, indexes, tlbHit, tlbSet, tlbWay, pageFault, frame, physical: frame * pageBytes + offset, evicted };
  }

  private invalidate(vpn: number): void {
    for (const e of this.tlb[vpn % this.tlb.length]!) if (e.valid && e.vpn === vpn) e.valid = false;
  }

  private tlbVictim(set: TlbEntry[]): number {
    const free = set.findIndex(e => !e.valid);
    if (free >= 0) return free;
    if (this.config.tlbReplacement === "random") return this.random(set.length);
    const key = this.config.tlbReplacement === "lru" ? "used" : "loaded";
    return set.reduce((best, e, i) => (e[key] < set[best]![key] ? i : best), 0);
  }

  private victim(): number {
    if (this.config.pageReplacement === "clock") {
      // L'aiguille efface les bits de référence jusqu'à trouver une page non référencée depuis son dernier passage.
      for (;;) {
        const i = this.hand, f = this.frames[i]!;
        this.hand = (i + 1) % this.frames.length;
        if (!f.referenced) return i;
        f.referenced = false;
      }
    }
    const key = this.config.pageReplacement === "lru" ? "used" : "loaded";
    return this.frames.reduce((best, f, i) => (f[key] < this.frames[best]![key] ? i : best), 0);
  }
}
