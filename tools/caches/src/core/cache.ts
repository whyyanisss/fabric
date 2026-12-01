/** Un cache : ensembles, voies, lignes ; remplacement et politique d'écriture ; classement des défauts. */

export type Replacement = "lru" | "fifo" | "random";

export interface CacheConfig {
  /** Nombre d'ensembles (puissance de 2). 1 : cache totalement associatif. */
  sets: number;
  /** Nombre de voies par ensemble. 1 : correspondance directe. */
  ways: number;
  /** Octets par ligne (puissance de 2, au moins un mot). */
  lineBytes: number;
  replacement: Replacement;
  /** Écriture immédiate (« through ») ou différée (« back »). */
  write: "through" | "back";
  /** Sur un défaut d'écriture, la ligne est chargée (allocation en écriture). */
  allocate: boolean;
}

export interface Line {
  valid: boolean;
  dirty: boolean;
  tag: number;
  /** Adresse du premier octet de la ligne. */
  base: number;
  /** Instants du chargement et du dernier accès. */
  loaded: number;
  used: number;
}

/** Les « trois C » : jamais chargée ; trop de données pour la capacité ; trop de lignes sur le même ensemble. */
export type MissKind = "obligatoire" | "capacité" | "conflit";

export interface CacheResult {
  hit: boolean;
  tag: number;
  set: number;
  offset: number;
  /** Voie lue, écrite ou remplie ; null : l'écriture a contourné le cache. */
  way: number | null;
  miss: MissKind | null;
  /** La ligne a été chargée depuis la mémoire. */
  filled: boolean;
  /** Ligne remplacée. */
  evicted: { base: number; dirty: boolean } | null;
  /** Écriture vers la mémoire : le mot écrit (immédiate) ou la ligne modifiée remplacée (différée). */
  memoryWrite: "word" | "line" | null;
}

export interface CacheStats {
  reads: number;
  writes: number;
  hits: number;
  misses: Record<MissKind, number>;
  fills: number;
  /** Mots écrits en mémoire (écriture immédiate ou non allouée). */
  wordWrites: number;
  /** Lignes modifiées réécrites en mémoire (écriture différée). */
  lineWrites: number;
}

export const missCount = (s: CacheStats): number => s.misses.obligatoire + s.misses["capacité"] + s.misses.conflit;
export const accessCount = (s: CacheStats): number => s.reads + s.writes;

export const isPowerOfTwo = (n: number): boolean => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
export const log2 = (n: number): number => Math.round(Math.log2(n));

/** Largeurs des champs d'une adresse de 32 bits. */
export function addressBits(c: Pick<CacheConfig, "sets" | "lineBytes">): { tag: number; set: number; offset: number } {
  const offset = log2(c.lineBytes), set = log2(c.sets);
  return { tag: 32 - offset - set, set, offset };
}

export const capacity = (c: CacheConfig): number => c.sets * c.ways * c.lineBytes;

/** Générateur pseudo-aléatoire reproductible : rejouer la trace redonne les mêmes remplacements. */
export function randomSource(seed = 1): (n: number) => number {
  let s = seed;
  return n => {
    s = (s * 48271) % 2147483647;
    return s % n;
  };
}

export class Cache {
  readonly config: CacheConfig;
  readonly lines: Line[][];
  readonly stats: CacheStats = { reads: 0, writes: 0, hits: 0, misses: { obligatoire: 0, "capacité": 0, conflit: 0 }, fills: 0, wordWrites: 0, lineWrites: 0 };
  private clock = 0;
  private random = randomSource();
  /** Lignes déjà chargées au moins une fois. */
  private seen = new Set<number>();
  /** Cache témoin totalement associatif LRU de même capacité (l'ordre d'insertion est l'ordre d'usage). */
  private shadow = new Set<number>();

  constructor(config: CacheConfig) {
    this.config = config;
    this.lines = Array.from({ length: config.sets }, () =>
      Array.from({ length: config.ways }, () => ({ valid: false, dirty: false, tag: 0, base: 0, loaded: 0, used: 0 })));
  }

  split(addr: number): { tag: number; set: number; offset: number; base: number } {
    const { sets, lineBytes } = this.config, a = addr >>> 0;
    const number = Math.floor(a / lineBytes);
    return { tag: Math.floor(number / sets), set: number % sets, offset: a % lineBytes, base: number * lineBytes };
  }

  access(addr: number, write: boolean): CacheResult {
    const { tag, set, offset, base } = this.split(addr);
    const { config, stats } = this;
    const ways = this.lines[set]!;
    const now = ++this.clock;
    if (write) stats.writes++; else stats.reads++;
    const allocates = !write || config.allocate;

    let way = ways.findIndex(l => l.valid && l.tag === tag);
    const result: CacheResult = { hit: way >= 0, tag, set, offset, way: way >= 0 ? way : null, miss: null, filled: false, evicted: null, memoryWrite: null };
    const shadowHit = this.touchShadow(base, allocates);

    if (result.hit) {
      stats.hits++;
      ways[way]!.used = now;
    } else {
      // Un cache totalement associatif n'a pas de conflit : ce qui lui manque est un manque de place.
      result.miss = !this.seen.has(base) ? "obligatoire" : !shadowHit || config.sets === 1 ? "capacité" : "conflit";
      stats.misses[result.miss]++;
      if (allocates) {
        way = this.victim(ways);
        const line = ways[way]!;
        if (line.valid) {
          result.evicted = { base: line.base, dirty: line.dirty };
          if (line.dirty) {
            stats.lineWrites++;
            result.memoryWrite = "line";
          }
        }
        Object.assign(line, { valid: true, dirty: false, tag, base, loaded: now, used: now });
        this.seen.add(base);
        stats.fills++;
        result.filled = true;
        result.way = way;
      }
    }

    if (write) {
      if (config.write === "back" && result.way !== null) ways[result.way]!.dirty = true;
      else {
        stats.wordWrites++;
        result.memoryWrite ??= "word";
      }
    }
    return result;
  }

  /**
   * Retire les lignes d'une zone dont le contenu va changer (case physique réattribuée) ; les lignes modifiées sont
   * d'abord réécrites en mémoire. Renvoie leur nombre.
   */
  invalidate(from: number, length: number): { lines: number; written: number } {
    let lines = 0, written = 0;
    for (const set of this.lines) for (const line of set) {
      if (!line.valid || line.base < from || line.base >= from + length) continue;
      if (line.dirty) written++;
      line.valid = line.dirty = false;
      lines++;
    }
    // La zone contiendra d'autres données : leur premier chargement sera de nouveau obligatoire.
    for (const known of [this.seen, this.shadow]) for (const base of known) if (base >= from && base < from + length) known.delete(base);
    this.stats.lineWrites += written;
    return { lines, written };
  }

  private victim(ways: Line[]): number {
    const free = ways.findIndex(l => !l.valid);
    if (free >= 0) return free;
    if (this.config.replacement === "random") return this.random(ways.length);
    const key = this.config.replacement === "lru" ? "used" : "loaded";
    return ways.reduce((best, l, i) => (l[key] < ways[best]![key] ? i : best), 0);
  }

  /** Fait vivre le cache témoin ; renvoie true s'il contenait la ligne. */
  private touchShadow(base: number, allocates: boolean): boolean {
    const had = this.shadow.delete(base);
    if (had || allocates) {
      this.shadow.add(base);
      if (this.shadow.size > this.config.sets * this.config.ways) this.shadow.delete(this.shadow.values().next().value!);
    }
    return had;
  }
}
