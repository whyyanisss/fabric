/**
 * Placement des instructions sur le processeur superscalaire SS2 du cours (UM4IN100, 5 étages, 2 voies, dans l'ordre) :
 *
 *   - les instructions sont lancées depuis DEC dans les voies libres, la première dans la voie 0 ; une voie libre qui
 *     ne reçoit rien à côté d'une instruction lancée reçoit une bulle « nop* », qui avance avec elle ;
 *   - deux instructions lancées ensemble sont indépendantes ; un branchement attend ses registres dans DEC ;
 *   - les autres attendent leurs registres devant EXE, chacune dans sa voie, sans jamais dépasser la précédente ;
 *   - le tampon a 4 places, alimenté par couples d'adresses alignées (un seul mot si la cible d'un saut ne l'est pas) ;
 *   - avec delay slot, un branchement n'est lancé que si celui-ci est dans le tampon ;
 *   - un branchement pris vide le tampon (sauf le delay slot) : la cible est chargée au cycle qui suit son DEC ;
 *   - un seul accès mémoire par cycle : le second attend devant MEM ;
 *   - deux écritures du même registre ne passent pas en WBK au même cycle : la seconde attend ;
 *   - avec bypass, un résultat est prêt après EXE, une donnée chargée après MEM ; sans bypass, au cycle WBK.
 *
 * Les instructions arrivent une à une, dans l'ordre d'exécution.
 */

import type { Decoded } from "./decode.ts";
import type { Forward, PipelineInput, PipelineStats, Slot, WrongPath } from "./pipeline.ts";

interface Writer { n: number; d: number; x: number; m: number; w: number; load: boolean }
interface Lane { x: number; m: number; w: number }

/** Instruction exécutée qui attend d'être lancée. */
interface Pending {
  pc: number;
  info: Decoded;
  taken: boolean;
  wrong: WrongPath;
  /** Couple chargé en une fois : son numéro, et celui de sa première instruction. */
  group: number;
  start: number;
  /** Cible d'un saut : elle n'est chargée qu'une fois celui-ci décidé. */
  target: boolean;
}

/** Instruction dans le buffer, du cycle `from` au cycle `to` compris (celui de son lancement ou de son annulation). */
export interface Buffered {
  text: string;
  from: number;
  to: number;
  /** Chargée à la suite d'un branchement pris, puis invalidée. */
  cancelled: boolean;
}

export interface SuperscalarView { slots: Slot[]; stats: PipelineStats; buffer: Buffered[] }

interface State {
  d: number;
  writers: Map<number, Writer>;
  lanes: Lane[];
  lastX: number;
  lastM: number;
  lastW: number;
  lastAccess: number;
  /** Cycle d'entrée dans DEC du lancement précédent. */
  previous: number;
  queue: Pending[];
  /** Instructions reçues et lancées. */
  received: number;
  launched: number;
  /** Cycles de DEC des derniers lancements (le dernier est celui de l'instruction `launched - 1`). */
  launches: number[];
  /** Cycle de chargement des derniers couples. */
  fetches: Map<number, number>;
  group: number;
  start: number;
  /** Instructions reçues avant la cible du saut pris en cours ; null : pas de saut en attente. */
  jump: number | null;
  /** Premier cycle possible pour charger la cible. */
  redirect: number;
  /** Cycle où l'instruction en tête a été retenue dans le tampon par une dépendance. */
  blocked: { reg: number; producer: number } | null;
  /** Saut pris lancé, dont les instructions chargées à tort restent à montrer. */
  cancel: { decode: number; wrong: WrongPath; after: number } | null;
  slots: Slot[];
  buffer: Buffered[];
  stalls: number;
  lost: number;
}

const start = (): State => ({
  d: 2, writers: new Map(), lanes: [{ x: 0, m: 0, w: 0 }, { x: 0, m: 0, w: 0 }],
  lastX: 0, lastM: 0, lastW: 0, lastAccess: 0, previous: 1, queue: [], received: 0, launched: 0, launches: [],
  fetches: new Map(), group: -1, start: 0, jump: null, redirect: 0, blocked: null, cancel: null, slots: [], buffer: [], stalls: 0, lost: 0
});

const clone = (s: State): State => ({
  ...s, writers: new Map(s.writers), lanes: s.lanes.map(l => ({ ...l })), queue: [...s.queue], launches: [...s.launches],
  fetches: new Map(s.fetches), slots: [...s.slots], buffer: [...s.buffer]
});

export interface SuperscalarOptions {
  forwarding: boolean;
  delaySlot: boolean;
  /** Dernières lignes du chronogramme à garder. */
  keep?: number;
}

export class Superscalar {
  readonly forwarding: boolean;
  readonly delaySlot: boolean;
  private readonly keep: number;
  private state = start();
  private shown: SuperscalarView | null = null;

  constructor(options: SuperscalarOptions) {
    this.forwarding = options.forwarding;
    this.delaySlot = options.delaySlot;
    this.keep = options.keep ?? 2000;
  }

  /** Ajoute l'instruction exécutée suivante ; `wrong` ne sert que si elle est un branchement pris. */
  push(input: PipelineInput, wrong: WrongPath = []): void {
    const s = this.state, i = s.received++, target = s.jump === i;
    if (target) s.jump = null;
    const before = s.queue.at(-1);
    // Deux instructions d'un même couple aligné sont chargées ensemble, sauf de part et d'autre d'un saut.
    if (target || s.group < 0 || input.pc % 8 !== 4 || (before && before.pc !== input.pc - 4)) {
      s.group++;
      s.start = i;
    }
    s.queue.push({ pc: input.pc, info: input.info, taken: input.taken, wrong, group: s.group, start: s.start, target });
    if (input.taken) s.jump = i + (this.delaySlot ? 2 : 1);
    this.shown = null;
    // Un lancement a besoin de voir les deux instructions qu'il prend et celle qui les suit.
    while (s.queue.length >= 3) this.cycle(s);
  }

  /** Chronogramme tel qu'il serait si rien ne suivait les instructions reçues. */
  view(): SuperscalarView {
    if (!this.shown) {
      const s = clone(this.state);
      while (s.queue.length) this.cycle(s);
      // Premier DEC possible pour l'instruction suivante : une voie libre et, après un saut pris, la cible chargée.
      const next = Math.max(Math.min(...s.lanes.map(l => l.x)), s.jump === null ? 0 : s.redirect + 1);
      this.shown = { slots: s.slots, buffer: s.buffer, stats: { instructions: s.launched, cycles: s.launched ? next - 2 : 0, span: s.lastW, stalls: s.stalls, flushes: s.lost } };
    }
    return this.shown;
  }

  private launch(s: State, i: number): number {
    return s.launches[s.launches.length - (s.launched - i)] ?? 0;
  }

  private fetched(s: State, p: Pending): number {
    let cycle = s.fetches.get(p.group);
    if (cycle === undefined) {
      // Un couple par cycle, dès que deux places du tampon se libèrent.
      cycle = Math.max((s.fetches.get(p.group - 1) ?? 0) + 1, this.launch(s, p.start - 3), p.target ? s.redirect : 0);
      s.fetches.set(p.group, cycle);
      s.fetches.delete(p.group - 8);
    }
    return cycle;
  }

  private add(s: State, slot: Slot): void {
    s.slots.push(slot);
    if (s.slots.length > this.keep * 1.5) s.slots.splice(0, s.slots.length - this.keep);
  }

  private hold(s: State, text: string, from: number, to: number, cancelled = false): void {
    if (from > to) return;
    s.buffer.push({ text, from, to, cancelled });
    if (s.buffer.length > this.keep * 1.5) s.buffer.splice(0, s.buffer.length - this.keep);
  }

  /** Lance au cycle `s.d` ce qui peut l'être, puis passe au cycle suivant. */
  private cycle(s: State): void {
    const d = s.d++;
    // Une voie est libre quand l'instruction qu'elle tenait est entrée dans EXE.
    const free = s.lanes.filter(l => l.x <= d);
    const launched: Slot[] = [];
    let jumped: { wrong: WrongPath; pc: number } | null = null;
    for (const lane of free) {
      const item = s.queue[0];
      if (!item || d <= this.fetched(s, item)) break;
      const { info } = item;
      const producers = info.reads.flatMap(r => { const p = s.writers.get(r.reg); return p ? [{ ...r, p }] : []; });
      const ready = (p: Writer) => (p.load ? p.m : p.x) + 1;
      // Sinon l'instruction reste dans le tampon.
      const next = s.queue[1];
      if (this.delaySlot && info.branch && next && d <= this.fetched(s, next)) break;
      const hold = producers.find(({ stage, p }) => d < (!this.forwarding ? p.w : stage === "DEC" ? ready(p) : p.d + 1));
      if (hold) { s.blocked = { reg: hold.reg, producer: hold.p.n }; break; }

      let x = Math.max(d + 1, lane.m, s.lastX), cause = s.blocked;
      if (this.forwarding) {
        for (const { reg, p } of producers) if (ready(p) > x) { x = ready(p); cause = { reg, producer: p.n }; }
      }
      const m = Math.max(x + 1, lane.w, s.lastM, info.memory ? s.lastAccess + 1 : 0);
      const same = info.write === null ? undefined : s.writers.get(info.write);
      const w = Math.max(m + 1, s.lastW, same ? same.w + 1 : 0);
      const forwards: Forward[] = [];
      for (const { reg, stage, p } of this.forwarding ? producers : []) {
        // Lu dans le banc de registres : pas de bypass.
        if ((stage === "DEC" ? d : x - 1) >= p.w) continue;
        forwards.push({ reg, from: (stage === "DEC" ? d : x) > p.m ? "MEM" : "EXE", to: stage, producer: p.n });
      }
      s.queue.shift();
      const n = ++s.launched;
      // Dans le tampon, elle reste en IFC depuis le lancement précédent, ou depuis son chargement (cible d'un saut et sa voisine).
      const fetch = Math.max(this.fetched(s, item), s.previous);
      const stalls = w - d - 3;
      const slot: Slot = {
        n, pc: item.pc, text: info.text, enter: [fetch, d], x, after: [m, w], shared: launched.length > 0,
        flushed: false, stalls, cause: stalls ? cause : null, forwards
      };
      this.add(s, slot);
      this.hold(s, info.text, this.fetched(s, item) + 1, d);
      launched.push(slot);
      s.blocked = null;
      s.stalls += stalls;
      s.lastX = lane.x = x;
      s.lastM = lane.m = m;
      s.lastW = lane.w = w;
      s.launches.push(d);
      if (s.launches.length > 16) s.launches.shift();
      if (info.memory) s.lastAccess = m;
      if (info.write !== null) s.writers.set(info.write, { n, d, x, m, w, load: info.load });
      if (s.cancel && s.cancel.after-- === 1) jumped = { wrong: s.cancel.wrong, pc: item.pc };
      if (item.taken) {
        s.redirect = d + 1;
        s.cancel = { decode: d, wrong: item.wrong, after: this.delaySlot ? 1 : 0 };
        if (!this.delaySlot) jumped = { wrong: item.wrong, pc: item.pc };
      }
    }
    if (!launched.length) return;
    if (free.length === 2 && launched.length === 1) {
      const partner = launched[0]!;
      this.add(s, { ...partner, n: 0, text: "nop*", shared: true, bubble: true, stalls: 0, cause: null, forwards: [] });
      s.lanes[1] = { x: partner.x, m: partner.after![0]!, w: partner.after![1]! };
    }
    s.previous = d;
    if (jumped && s.cancel) {
      this.flush(s, jumped.wrong, jumped.pc, s.cancel.decode);
      s.cancel = null;
    }
  }

  /** Instructions qui suivaient en mémoire et se trouvaient dans le tampon quand le saut a été décidé. */
  private flush(s: State, wrong: WrongPath, last: number, decode: number): void {
    let fetch = s.fetches.get(this.lastGroup(s)) ?? 1, count = 0;
    // Le matériel charge aussi ce qui suit la fin du code : « x », « y », « z », comme dans le cours.
    for (let k = 0; k < 3; k++) {
      const known = wrong[k], instruction = known ?? { pc: last + 4 * (k + 1), text: "xyz"[k - wrong.length]! };
      // Nouveau couple : au cycle suivant, s'il reste deux places.
      if (instruction.pc % 8 !== 4 || instruction.pc !== last + 4 * (k + 1)) fetch = Math.max(fetch + 1, this.launch(s, s.launched + k - 3));
      if (fetch > decode) break;
      this.hold(s, instruction.text, fetch + 1, decode, true);
      if (!known) continue;
      this.add(s, { n: 0, ...instruction, enter: [fetch], x: decode + 1, flushed: true, stalls: 0, cause: null, forwards: [] });
      count++;
    }
    if (count) s.lost++;
  }

  /** Couple de la dernière instruction lancée. */
  private lastGroup(s: State): number {
    const head = s.queue[0];
    if (!head) return s.group;
    return head.start < s.launched ? head.group : head.group - 1;
  }
}
