/** Le fichier `*.cache.json` : la machine étudiée et la source des accès (programme ou liste d'adresses). */

import { capacity, isPowerOfTwo, type CacheConfig } from "./cache.ts";
import type { MachineConfig } from "./system.ts";
import { listTrace, programTrace, type Trace, type TraceError } from "./trace.ts";
import type { VmConfig } from "./vm.ts";

export interface CacheDocument extends MachineConfig {
  source: "program" | "list";
  /** Programme assembleur MIPS. */
  program: string;
  /** Liste d'adresses. */
  list: string;
  /** Saisies données au programme, une par ligne. */
  inputs: string;
  delaySlot: boolean;
}

export const DEFAULT_CACHE: CacheConfig = { sets: 8, ways: 1, lineBytes: 16, replacement: "lru", write: "through", allocate: false };
export const DEFAULT_MEMORY: VmConfig = { pageBytes: 4096, levels: 2, tlbEntries: 4, tlbWays: 4, tlbReplacement: "lru", frames: 8, pageReplacement: "lru" };

export const emptyDocument = (): CacheDocument => ({
  source: "program", program: "", list: "", inputs: "", delaySlot: false,
  instruction: null, data: { ...DEFAULT_CACHE }, memory: null, penalties: { cache: 20, tlb: 30 }
});

export function trace(d: CacheDocument): Trace | TraceError {
  if (d.source === "list") return listTrace(d.list);
  if (!d.program.trim()) return { accesses: [], instructions: 0, pipelineCycles: null, warning: null };
  return programTrace(d.program, { delaySlot: d.delaySlot, inputs: d.inputs.split("\n").filter(s => s !== "") });
}

/* ---------- Contrôle ---------- */

const MAX_CAPACITY = 1 << 20;

export function cacheErrors(c: CacheConfig): string[] {
  const out: string[] = [];
  if (!isPowerOfTwo(c.sets) || c.sets > 4096) out.push("Nombre d'ensembles : une puissance de 2, au plus 4096.");
  if (!Number.isInteger(c.ways) || c.ways < 1 || c.ways > 64) out.push("Nombre de voies : de 1 à 64.");
  if (!isPowerOfTwo(c.lineBytes) || c.lineBytes < 4 || c.lineBytes > 256) out.push("Taille de ligne : une puissance de 2, de 4 à 256 octets.");
  if (!out.length && capacity(c) > MAX_CAPACITY) out.push("Capacité limitée à 1 Mo.");
  return out;
}

export function memoryErrors(m: VmConfig): string[] {
  const out: string[] = [];
  if (!isPowerOfTwo(m.pageBytes) || m.pageBytes < 256 || m.pageBytes > 1 << 22) out.push("Taille de page : une puissance de 2, de 256 octets à 4 Mo.");
  if (!Number.isInteger(m.tlbEntries) || m.tlbEntries < 1 || m.tlbEntries > 256) out.push("TLB : de 1 à 256 entrées.");
  if (!Number.isInteger(m.tlbWays) || m.tlbWays < 1 || !isPowerOfTwo(m.tlbEntries / m.tlbWays)) out.push("TLB : le nombre d'entrées divisé par le nombre de voies doit être une puissance de 2.");
  if (!Number.isInteger(m.frames) || m.frames < 1 || m.frames > 4096) out.push("Mémoire physique : de 1 à 4096 cases.");
  return out;
}

/* ---------- Lecture et écriture ---------- */

type Raw = Record<string, unknown>;
const object = (v: unknown): Raw | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? v as Raw : null);

/** Reprend d'un objet lu les champs qui ont le bon type ; le reste garde la valeur par défaut. */
function merge<T extends object>(defaults: T, raw: unknown): T {
  const r = object(raw), out = { ...defaults } as Raw;
  if (r) for (const [k, v] of Object.entries(out)) if (typeof r[k] === typeof v) out[k] = r[k];
  return out as T;
}

const oneOf = <T>(value: T, allowed: readonly T[], fallback: T): T => (allowed.includes(value) ? value : fallback);

function readCache(raw: unknown): CacheConfig {
  const c = merge(DEFAULT_CACHE, raw);
  c.replacement = oneOf(c.replacement, ["lru", "fifo", "random"], "lru");
  c.write = oneOf(c.write, ["through", "back"], "through");
  const errors = cacheErrors(c);
  if (errors.length) throw new Error(errors.join("\n"));
  return c;
}

function readMemory(raw: unknown): VmConfig {
  const m = merge(DEFAULT_MEMORY, raw);
  m.levels = oneOf(m.levels, [1, 2], 2);
  m.tlbReplacement = oneOf(m.tlbReplacement, ["lru", "fifo", "random"], "lru");
  m.pageReplacement = oneOf(m.pageReplacement, ["lru", "fifo", "clock"], "lru");
  const errors = memoryErrors(m);
  if (errors.length) throw new Error(errors.join("\n"));
  return m;
}

export function parseDocument(text: string): CacheDocument {
  const raw = object(JSON.parse(text));
  if (!raw || raw.format !== "fabric-cache") throw new Error("Ce n'est pas un fichier de l'outil Caches et mémoire.");
  const base = emptyDocument();
  const d = merge(base, raw);
  d.source = oneOf(d.source, ["program", "list"], "program");
  d.instruction = raw.instruction ? readCache(raw.instruction) : null;
  d.data = raw.data ? readCache(raw.data) : null;
  d.memory = raw.memory ? readMemory(raw.memory) : null;
  d.penalties = merge(base.penalties, raw.penalties);
  return d;
}

export function serializeDocument(d: CacheDocument): string {
  const { source, delaySlot, instruction, data, memory, penalties, inputs, program, list } = d;
  return `${JSON.stringify({ format: "fabric-cache", version: 1, source, delaySlot, instruction, data, memory, penalties, inputs, program, list }, null, 2)}\n`;
}
