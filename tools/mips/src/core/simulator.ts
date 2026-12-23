/**
 * Simulateur MIPS32 instruction par instruction. Les appels système qui lisent une entrée suspendent l'exécution
 * (`pending`) jusqu'à `answer(...)` : l'interface reste libre pendant la saisie.
 */

import type { Program } from "./assembler.ts";
import { AsmError, parseNumber } from "./expr.ts";
import { DATA_BASE, GP_INIT, hex8, STACK_TOP, TEXT_BASE } from "./isa.ts";

export class SimError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimError";
  }
}

export type InputKind = "entier" | "chaîne" | "caractère";

/** Une instruction exécutée jusqu'au bout. */
export interface Executed {
  pc: number;
  word: number;
  /** Saut ou branchement pris. */
  taken: boolean;
  /** Valeur de r2 avant l'instruction (numéro de l'appel système). */
  v0: number;
  /** Accès à la mémoire des données (chargement ou rangement). */
  access: { addr: number; size: 1 | 2 | 4; write: boolean } | null;
}

/** Ce qu'il faut pour défaire une instruction. */
interface Undo {
  pc: number; hi: number; lo: number; steps: number; delayTarget: number | null;
  regs: [number, number][];
  bytes: [number, number][];
  /** L'instruction est allée jusqu'au bout (elle a été signalée à `onExecute`). */
  retired: boolean;
  /** Caractères affichés. */
  printed: number;
  /** Une saisie a été lue. */
  asked: boolean;
}
/** Ce que l'instruction défaite avait produit. */
export interface Undone { retired: boolean; printed: number; asked: boolean }

/** On peut revenir en arrière tant que le programme n'a pas exécuté plus d'instructions que cela. */
export const MAX_BACK = 20_000;

const PAGE = 4096;

/** Taille et sens de l'accès des instructions mémoire (code opération). */
const ACCESS: ReadonlyMap<number, [1 | 2 | 4, boolean]> = new Map([
  [0x20, [1, false]], [0x21, [2, false]], [0x23, [4, false]], [0x24, [1, false]], [0x25, [2, false]],
  [0x28, [1, true]], [0x29, [2, true]], [0x2b, [4, true]]
]);

/** Calculé avant l'exécution : le chargement peut écraser son registre de base. */
function dataAccess(w: number, reg: Uint32Array): Executed["access"] {
  const kind = ACCESS.get(w >>> 26);
  return kind ? { addr: (reg[(w >>> 21) & 31]! + ((w << 16) >> 16)) >>> 0, size: kind[0], write: kind[1] } : null;
}

export class Simulator {
  readonly program: Program;
  readonly delaySlot: boolean;
  readonly reg = new Uint32Array(32);
  hi = 0;
  lo = 0;
  pc = 0;
  halted = false;
  error: string | null = null;
  errorPc: number | null = null;
  /** Raison d'un arrêt normal. */
  reason: string | null = null;
  exitCode: number | null = null;
  steps = 0;
  /** Cible d'un saut en attente pendant l'exécution du delay slot. */
  delayTarget: number | null = null;
  /** Saisie attendue par l'appel système en cours. */
  pending: InputKind | null = null;
  onExecute: ((e: Executed) => void) | null = null;
  private pages = new Map<number, Uint8Array>();
  private out: string[] = [];
  private journal: Undo[] = [];
  private undo: Undo | null = null;
  private current: Executed = { pc: 0, word: 0, taken: false, v0: 0, access: null };

  constructor(program: Program, options: { delaySlot?: boolean } = {}) {
    this.program = program;
    this.delaySlot = options.delaySlot ?? false;
    this.reset();
  }

  reset(): void {
    this.reg.fill(0);
    this.reg[29] = STACK_TOP;
    this.reg[28] = GP_INIT;
    this.hi = this.lo = 0;
    this.pages.clear();
    this.undo = null;
    this.journal = [];
    this.program.words.forEach((w, i) => this.write(TEXT_BASE + 4 * i, 4, w));
    this.program.data.forEach((b, i) => this.poke(DATA_BASE + i, b));
    this.pc = this.program.entry >>> 0;
    this.halted = false;
    this.error = this.errorPc = this.reason = this.exitCode = null;
    this.steps = 0;
    this.delayTarget = null;
    this.pending = null;
    this.out = [];
  }

  /* ---------- Mémoire (petit-boutiste) ---------- */

  peek(addr: number): number {
    const a = addr >>> 0;
    return this.pages.get(Math.floor(a / PAGE))?.[a % PAGE] ?? 0;
  }

  private poke(addr: number, byte: number): void {
    const a = addr >>> 0, n = Math.floor(a / PAGE);
    let page = this.pages.get(n);
    if (!page) this.pages.set(n, page = new Uint8Array(PAGE));
    this.undo?.bytes.push([a, page[a % PAGE]!]);
    page[a % PAGE] = byte;
  }

  private checkAlign(addr: number, size: number): void {
    if (addr % size) throw new SimError(`Accès mémoire non aligné à 0x${hex8(addr)}`);
  }

  read(addr: number, size: 1 | 2 | 4, signed = false): number {
    const a = addr >>> 0;
    this.checkAlign(a, size);
    let v = 0;
    for (let i = size - 1; i >= 0; i--) v = v * 256 + this.peek(a + i);
    if (signed) v = size === 1 ? (v << 24) >> 24 : size === 2 ? (v << 16) >> 16 : v;
    return v >>> 0;
  }

  write(addr: number, size: 1 | 2 | 4, value: number): void {
    const a = addr >>> 0;
    this.checkAlign(a, size);
    for (let i = 0; i < size; i++) this.poke(a + i, (value >>> (8 * i)) & 0xff);
  }

  /** Chaîne terminée par un octet nul. */
  cstring(addr: number, limit = 100000): string {
    const bytes: number[] = [];
    for (let i = 0; i < limit; i++) {
      const b = this.peek(addr + i);
      if (!b) break;
      bytes.push(b);
    }
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(Uint8Array.from(bytes));
  }

  /** Texte écrit par le programme depuis le dernier appel. */
  drainOutput(): string {
    const s = this.out.join("");
    this.out = [];
    return s;
  }

  /* ---------- Exécution ---------- */

  /** Exécute une instruction. false : arrêt, erreur ou saisie attendue. */
  step(): boolean {
    if (this.halted || this.pending) return false;
    const pc = this.pc;
    if (this.steps < MAX_BACK) {
      this.undo = { pc, hi: this.hi, lo: this.lo, steps: this.steps, delayTarget: this.delayTarget, regs: [], bytes: [], retired: false, printed: 0, asked: false };
      this.journal.push(this.undo);
    } else if (this.undo) { this.undo = null; this.journal = []; }
    return this.guard(pc, () => {
      if (pc === this.program.textEnd && this.delayTarget === null) {
        this.halted = true;
        this.reason = "Fin du programme (le code se termine sans syscall exit)";
        return;
      }
      if (pc % 4 || pc < TEXT_BASE || pc >= this.program.textEnd) throw new SimError(`PC invalide : 0x${hex8(pc)} (en dehors du code)`);
      const word = this.read(pc, 4);
      this.current = { pc, word, taken: false, v0: this.reg[2]!, access: dataAccess(word, this.reg) };
      const jump = this.execute(word, pc);
      if (!this.pending) this.retire(jump);
    });
  }

  /** Peut-on défaire la dernière instruction ? */
  get canBack(): boolean { return this.journal.length > 0; }

  /** Défait la dernière instruction exécutée (ou en attente d'une saisie, ou en erreur) ; null s'il n'y en a pas. */
  back(): Undone | null {
    const u = this.journal.pop();
    if (!u) return null;
    this.undo = null;
    // À rebours : la même case a pu être écrite deux fois.
    for (const [i, v] of u.regs.reverse()) this.reg[i] = v;
    for (const [a, b] of u.bytes.reverse()) this.poke(a, b);
    this.pc = u.pc;
    this.hi = u.hi;
    this.lo = u.lo;
    this.steps = u.steps;
    this.delayTarget = u.delayTarget;
    this.halted = false;
    this.error = this.errorPc = this.reason = this.exitCode = null;
    this.pending = null;
    this.out = [];
    return { retired: u.retired, printed: u.printed, asked: u.asked };
  }

  private print(text: string): void {
    this.out.push(text);
    if (this.undo) this.undo.printed += text.length;
  }

  /** Réponse à la saisie attendue ; null : annulée. */
  answer(text: string | null): void {
    const kind = this.pending;
    if (!kind) return;
    this.pending = null;
    if (this.undo) this.undo.asked = text !== null;
    this.guard(this.pc, () => {
      if (text === null) throw new SimError("Entrée annulée par l'utilisateur");
      if (kind === "entier") {
        let v: number | null = null;
        try { v = parseNumber(text.trim()); }
        catch (e) { if (!(e instanceof AsmError)) throw e; }
        if (v === null) throw new SimError(`Entier invalide : '${text}'`);
        this.set(2, v % 0x100000000);
      } else if (kind === "caractère") {
        this.set(2, text.codePointAt(0) ?? 0);
      } else {
        const n = this.reg[5]! | 0, a0 = this.reg[4]!;
        if (n > 0) {
          const bytes = new TextEncoder().encode(`${text}\n`).subarray(0, n - 1);
          bytes.forEach((b, i) => this.poke(a0 + i, b));
          this.poke(a0 + bytes.length, 0);
        }
      }
      this.retire(null);
    });
  }

  private guard(pc: number, fn: () => void): boolean {
    try { fn(); }
    catch (e) {
      if (!(e instanceof SimError)) throw e;
      this.error = e.message;
      this.errorPc = pc;
      this.halted = true;
    }
    return !this.halted && !this.pending;
  }

  /** Compte l'instruction terminée et calcule le PC suivant (avec ou sans delay slot). */
  private retire(jump: number | null): void {
    this.steps++;
    if (this.undo) this.undo.retired = true;
    this.current.taken = jump !== null;
    this.onExecute?.(this.current);
    if (this.halted) return;
    const next = (this.pc + 4) >>> 0;
    if (!this.delaySlot) this.pc = jump ?? next;
    else if (this.delayTarget !== null) {
      this.pc = this.delayTarget;
      this.delayTarget = null;
    } else {
      if (jump !== null) this.delayTarget = jump;
      this.pc = next;
    }
  }

  private set(i: number, v: number): void {
    if (!i) return;
    this.undo?.regs.push([i, this.reg[i]!]);
    this.reg[i] = v;
  }

  /** Effet d'une instruction ; renvoie la cible si elle saute. */
  private execute(w: number, pc: number): number | null {
    const op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31;
    const sa = (w >>> 6) & 31, fn = w & 63, imm = w & 0xffff, simm = (w << 16) >> 16;
    const a = this.reg[rs]!, b = this.reg[rt]!, sA = a | 0, sB = b | 0;
    const link = (pc + (this.delaySlot ? 8 : 4)) >>> 0;
    const branch = (taken: boolean) => (taken ? (pc + 4 + simm * 4) >>> 0 : null);
    const region = () => (((((pc + 4) & 0xf0000000) >>> 0) + (w & 0x3ffffff) * 4) >>> 0);
    const checked = (r: number) => {
      if (r < -0x80000000 || r > 0x7fffffff) throw new SimError("Dépassement arithmétique (overflow)");
      return r;
    };
    const illegal = () => new SimError(`Instruction illégale 0x${hex8(w)}`);
    const product = (p: bigint) => {
      this.lo = Number(BigInt.asUintN(32, p));
      this.hi = Number(BigInt.asUintN(32, p >> 32n));
    };

    switch (op) {
      case 0:
        switch (fn) {
          case 0x20: this.set(rd, checked(sA + sB)); break;
          case 0x21: this.set(rd, a + b); break;
          case 0x22: this.set(rd, checked(sA - sB)); break;
          case 0x23: this.set(rd, a - b); break;
          case 0x24: this.set(rd, a & b); break;
          case 0x25: this.set(rd, a | b); break;
          case 0x26: this.set(rd, a ^ b); break;
          case 0x27: this.set(rd, ~(a | b)); break;
          case 0x2a: this.set(rd, Number(sA < sB)); break;
          case 0x2b: this.set(rd, Number(a < b)); break;
          case 0x00: this.set(rd, b << sa); break;
          case 0x02: this.set(rd, b >>> sa); break;
          case 0x03: this.set(rd, sB >> sa); break;
          case 0x04: this.set(rd, b << (a & 31)); break;
          case 0x06: this.set(rd, b >>> (a & 31)); break;
          case 0x07: this.set(rd, sB >> (a & 31)); break;
          case 0x08: return a;
          case 0x09: this.set(rd, link); return a;
          case 0x0a: if (b === 0) this.set(rd, a); break;
          case 0x0b: if (b !== 0) this.set(rd, a); break;
          case 0x0c: this.syscall(); break;
          case 0x0d: throw new SimError("Instruction 'break' exécutée");
          case 0x10: this.set(rd, this.hi); break;
          case 0x11: this.hi = a; break;
          case 0x12: this.set(rd, this.lo); break;
          case 0x13: this.lo = a; break;
          case 0x18: product(BigInt(sA) * BigInt(sB)); break;
          case 0x19: product(BigInt(a) * BigInt(b)); break;
          case 0x1a: // Division par zéro : HI et LO inchangés.
            if (b) {
              const q = Math.trunc(sA / sB);
              this.lo = q >>> 0;
              this.hi = (sA - q * sB) >>> 0;
            }
            break;
          case 0x1b:
            if (b) {
              this.lo = Math.floor(a / b) >>> 0;
              this.hi = (a % b) >>> 0;
            }
            break;
          default: throw illegal();
        }
        return null;
      case 0x1c:
        if (fn !== 0x02) throw illegal();
        this.set(rd, Math.imul(a, b));
        return null;
      case 1:
        if (rt !== 0 && rt !== 1 && rt !== 16 && rt !== 17) throw illegal();
        if (rt >= 16) this.set(31, link);
        return branch(rt & 1 ? sA >= 0 : sA < 0);
      case 2: return region();
      case 3: this.set(31, link); return region();
      case 4: return branch(a === b);
      case 5: return branch(a !== b);
      case 6: return branch(sA <= 0);
      case 7: return branch(sA > 0);
      case 8: this.set(rt, checked(sA + simm)); break;
      case 9: this.set(rt, a + simm); break;
      case 0xa: this.set(rt, Number(sA < simm)); break;
      case 0xb: this.set(rt, Number(a < simm >>> 0)); break;
      case 0xc: this.set(rt, a & imm); break;
      case 0xd: this.set(rt, a | imm); break;
      case 0xe: this.set(rt, a ^ imm); break;
      case 0xf: this.set(rt, imm << 16); break;
      case 0x20: this.set(rt, this.read(a + simm, 1, true)); break;
      case 0x21: this.set(rt, this.read(a + simm, 2, true)); break;
      case 0x23: this.set(rt, this.read(a + simm, 4)); break;
      case 0x24: this.set(rt, this.read(a + simm, 1)); break;
      case 0x25: this.set(rt, this.read(a + simm, 2)); break;
      case 0x28: this.write(a + simm, 1, b); break;
      case 0x29: this.write(a + simm, 2, b); break;
      case 0x2b: this.write(a + simm, 4, b); break;
      default: throw illegal();
    }
    return null;
  }

  private syscall(): void {
    const v0 = this.reg[2]!, a0 = this.reg[4]!;
    switch (v0) {
      case 1: this.print(String(a0 | 0)); break;
      case 4: this.print(this.cstring(a0)); break;
      case 5: this.pending = "entier"; break;
      case 8: this.pending = "chaîne"; break;
      case 10:
        this.halted = true;
        this.exitCode = 0;
        this.reason = "Programme terminé (exit)";
        break;
      case 11: this.print(String.fromCharCode(a0 & 0xff)); break;
      case 12: this.pending = "caractère"; break;
      case 17:
        this.halted = true;
        this.exitCode = a0 | 0;
        this.reason = `Programme terminé (exit2, code ${this.exitCode})`;
        break;
      case 34: this.print(`0x${hex8(a0)}`); break;
      case 35: this.print(a0.toString(2).padStart(32, "0")); break;
      case 36: this.print(String(a0)); break;
      default: throw new SimError(`Syscall non supporté : $v0 = ${v0}`);
    }
  }
}
