/**
 * La machine rejouée accès par accès : traduction (facultative) puis cache d'instructions ou de données.
 *
 * Hypothèses du décompte des cycles :
 *   - chaque ligne chargée suspend le processeur pendant la pénalité de défaut ;
 *   - les écritures vers la mémoire passent par un tampon et ne le suspendent pas ;
 *   - chaque défaut de TLB coûte sa pénalité ; les défauts de page (disque) sont comptés à part ;
 *   - une seule TLB, partagée ; les accès aux tables des pages ne passent pas par les caches ;
 *   - les instructions ne sont suivies que si le cache d'instructions est activé ;
 *   - les caches sont adressés avec les adresses physiques ; quand une page est chassée, les lignes de sa case sont
 *     retirées des caches (les lignes modifiées sont réécrites en mémoire avant).
 */

import { accessCount, Cache, capacity, missCount, type CacheConfig, type CacheResult, type Replacement } from "./cache.ts";
import type { Access, Trace } from "./trace.ts";
import { VirtualMemory, type VmConfig, type VmResult } from "./vm.ts";

export interface MachineConfig {
  instruction: CacheConfig | null;
  data: CacheConfig | null;
  memory: VmConfig | null;
  penalties: { cache: number; tlb: number };
}

export interface Event {
  index: number;
  access: Access;
  translation: VmResult | null;
  cache: CacheResult | null;
  /** Lignes retirées des caches parce que leur case physique change de page. */
  invalidated: { lines: number; written: number };
}

export class Machine {
  readonly config: MachineConfig;
  readonly trace: Trace;
  instruction: Cache | null = null;
  data: Cache | null = null;
  memory: VirtualMemory | null = null;
  /** Nombre d'accès de la trace déjà rejoués. */
  position = 0;
  /** Dernier accès simulé (les instructions non suivies sont ignorées). */
  last: Event | null = null;
  /** Résultat de chaque accès rejoué : "hit", "miss" ou "-" (instruction non suivie). */
  outcomes: ("hit" | "miss" | "-")[] = [];

  constructor(config: MachineConfig, trace: Trace) {
    this.config = config;
    this.trace = trace;
    this.reset();
  }

  reset(): void {
    const { instruction, data, memory } = this.config;
    this.instruction = instruction && new Cache(instruction);
    this.data = data && new Cache(data);
    this.memory = memory && new VirtualMemory(memory);
    this.position = 0;
    this.last = null;
    this.outcomes = [];
  }

  step(): Event | null {
    const access = this.trace.accesses[this.position];
    if (!access) return null;
    const index = this.position++;
    const fetch = access.kind === "I";
    const cache = fetch ? this.instruction : this.data;
    let translation: VmResult | null = null, result: CacheResult | null = null;
    const invalidated = { lines: 0, written: 0 };
    if (!fetch || cache) {
      translation = this.memory?.translate(access.addr, access.kind === "E") ?? null;
      if (translation?.evicted) {
        const { pageBytes } = this.memory!.config;
        for (const c of [this.instruction, this.data]) {
          const removed = c?.invalidate(translation.frame * pageBytes, pageBytes);
          invalidated.lines += removed?.lines ?? 0;
          invalidated.written += removed?.written ?? 0;
        }
      }
      result = cache?.access(translation ? translation.physical : access.addr, access.kind === "E") ?? null;
    }
    this.outcomes.push(result ? (result.hit ? "hit" : "miss") : translation ? (translation.tlbHit ? "hit" : "miss") : "-");
    const event = { index, access, translation, cache: result, invalidated };
    if (this.visible(access)) this.last = event;
    return event;
  }

  /** Rejoue jusqu'à ce que `position` accès aient été traités (en repartant du début s'il faut reculer). */
  seek(position: number): void {
    const target = Math.max(0, Math.min(position, this.trace.accesses.length));
    if (target < this.position) this.reset();
    while (this.position < target) this.step();
  }

  /** Un accès non suivi (instruction sans cache d'instructions) ne mérite pas qu'on s'y arrête. */
  private visible(a: Access): boolean {
    return a.kind !== "I" || !!this.instruction;
  }

  next(): void {
    for (let e = this.step(); e && !this.visible(e.access); e = this.step());
  }

  previous(): void {
    let i = this.position - 2;
    while (i >= 0 && !this.visible(this.trace.accesses[i]!)) i--;
    this.seek(i + 1);
  }

  /** Avance jusqu'au prochain défaut (de cache, de TLB ou de page) ; false s'il n'y en a plus. */
  nextMiss(): boolean {
    for (let e = this.step(); e; e = this.step()) {
      if (e.cache && !e.cache.hit || e.translation && !e.translation.tlbHit) return true;
    }
    return false;
  }

  /** Cycles estimés pour la partie rejouée ; la base est celle du pipeline quand toute la trace l'est. */
  cycles(): { base: number; cacheStalls: number; tlbStalls: number; total: number } {
    const whole = this.position === this.trace.accesses.length;
    const base = whole && this.trace.pipelineCycles !== null ? this.trace.pipelineCycles : this.position;
    const fills = (this.instruction?.stats.fills ?? 0) + (this.data?.stats.fills ?? 0);
    // Sans cache, une écriture ou une lecture ne coûte rien de plus ici : seul ce qui est simulé est compté.
    const cacheStalls = fills * this.config.penalties.cache;
    const tlbStalls = (this.memory?.stats.tlbMisses ?? 0) * this.config.penalties.tlb;
    return { base, cacheStalls, tlbStalls, total: base + cacheStalls + tlbStalls };
  }
}

/* ---------- Comparaison de configurations ---------- */

export type SweepParameter = "ways" | "line" | "size" | "replacement";

export interface SweepRow {
  label: string;
  config: CacheConfig;
  current: boolean;
  accesses: number;
  misses: number;
  /** Taux de défauts, de 0 à 1. */
  rate: number;
  cycles: number;
}

export const bytes = (n: number): string => (n >= 1024 && n % 1024 === 0 ? `${n / 1024} Ko` : `${n} o`);
const REPLACEMENTS: [Replacement, string][] = [["lru", "LRU"], ["fifo", "FIFO"], ["random", "Aléatoire"]];

/** Les variantes d'un cache quand on fait varier un seul paramètre, le reste (dont la capacité) restant fixe. */
export function variants(base: CacheConfig, parameter: SweepParameter): { label: string; config: CacheConfig }[] {
  const lines = base.sets * base.ways;
  if (parameter === "ways") {
    const list = [1, 2, 4, 8, 16, lines].filter(w => w <= lines && w <= 64 && Number.isInteger(Math.log2(lines / w)));
    return [...new Set(list)].map(ways => ({
      label: ways === lines ? `${ways} voies (totalement associatif)` : ways === 1 ? "1 voie (direct)" : `${ways} voies`,
      config: { ...base, ways, sets: lines / ways }
    }));
  }
  if (parameter === "line") {
    return [4, 8, 16, 32, 64, 128].filter(l => capacity(base) % (l * base.ways) === 0 && Number.isInteger(Math.log2(capacity(base) / (l * base.ways))))
      .map(lineBytes => ({ label: `lignes de ${bytes(lineBytes)}`, config: { ...base, lineBytes, sets: capacity(base) / (lineBytes * base.ways) } }));
  }
  if (parameter === "size") {
    return [0.25, 0.5, 1, 2, 4, 8].map(k => base.sets * k).filter(s => Number.isInteger(s) && s >= 1 && s <= 4096)
      .map(sets => ({ label: bytes(sets * base.ways * base.lineBytes), config: { ...base, sets } }));
  }
  return REPLACEMENTS.map(([replacement, label]) => ({ label, config: { ...base, replacement } }));
}

/** Rejoue toute la trace pour chaque variante du cache de données (ou d'instructions). */
export function sweep(config: MachineConfig, trace: Trace, target: "data" | "instruction", parameter: SweepParameter): SweepRow[] {
  const base = config[target];
  if (!base) return [];
  return variants(base, parameter).map(v => {
    const machine = new Machine({ ...config, [target]: v.config }, trace);
    machine.seek(trace.accesses.length);
    const stats = machine[target]!.stats, accesses = accessCount(stats), misses = missCount(stats);
    const current = (["sets", "ways", "lineBytes", "replacement"] as const).every(k => v.config[k] === base[k]);
    return { ...v, current, accesses, misses, rate: accesses ? misses / accesses : 0, cycles: machine.cycles().total };
  });
}
