/** Conduite de l'exécution : (ré)assemblage, exécution continue, pas à pas, points d'arrêt, saisies. */

import { assemble, rowAt, type Program } from "../core/assembler.ts";
import { AsmError } from "../core/expr.ts";
import { hex8 } from "../core/isa.ts";
import { MAX_BACK, Simulator, type Executed, type InputKind } from "../core/simulator.ts";
import { tracePipelines, type Traces } from "../core/trace.ts";
import type { Store } from "./store.ts";

export type Tone = "out" | "err" | "inp" | "info";

export interface Terminal {
  clear(): void;
  write(text: string, tone: Tone): void;
  /** Retire la fin de ce qui est affiché : messages, dernière saisie (`input`), puis `chars` caractères du programme. */
  rewind(chars: number, input: boolean): void;
  /** Affiche (ou retire, avec null) le champ de saisie. */
  ask(kind: InputKind | null): void;
}

export interface RunnerHooks {
  /** L'état a changé ; `running` : l'exécution continue (affichage allégé). */
  changed(running: boolean): void;
  /** Montre la ligne fautive d'une erreur d'assemblage. */
  failed(row: number): void;
}

/** Durée d'une tranche d'exécution avant de rendre la main à l'interface. */
const SLICE_MS = 12;
const MAX_OUTPUT_LINES = 5000, MAX_OUTPUT_CHARS = 100_000;

export class Runner {
  program: Program | null = null;
  sim: Simulator | null = null;
  pipes: Traces | null = null;
  /** Registres avant la dernière commande, pour montrer ce qui a changé. */
  previous: Uint32Array | null = null;
  running = false;
  delaySlot = false;
  status = { text: "Prêt : F5 exécuter, F7 pas à pas", error: false };
  /** Instructions exécutées, pour refaire le chronogramme après un retour en arrière. */
  private past: Executed[] = [];
  private stamp = "";
  private lines = 0;
  private chars = 0;
  /** Reprendre l'exécution continue après la saisie en cours. */
  private resume = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly store: Store;
  private readonly out: Terminal;
  private readonly hooks: RunnerHooks;

  constructor(store: Store, out: Terminal, hooks: RunnerHooks) {
    this.store = store;
    this.out = out;
    this.hooks = hooks;
  }

  /** Ligne de l'instruction suivante, ou fautive. */
  get line(): number | null {
    if (!this.sim || !this.program) return null;
    const pc = this.sim.error !== null ? this.sim.errorPc! : this.sim.pc;
    return rowAt(this.program, pc) ?? null;
  }

  private say(text: string, error = false): void {
    this.status = { text, error };
  }

  private halt(): void {
    this.running = false;
    this.resume = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.out.ask(null);
  }

  private discard(): void {
    this.halt();
    this.program = this.sim = this.pipes = this.previous = null;
  }

  /** Le tableau a changé : le programme assemblé n'est plus le bon. */
  sourceChanged(): void {
    if (!this.sim || this.store.signature() === this.stamp) return;
    this.discard();
    this.say("Code modifié : il sera réassemblé à la prochaine exécution");
    this.hooks.changed(false);
  }

  /** (Ré)assemble si nécessaire ; false en cas d'erreur d'assemblage. */
  ensure(force = false): boolean {
    const stamp = this.store.signature();
    if (this.sim && stamp === this.stamp && !force) return true;
    this.discard();
    let program: Program;
    try { program = assemble(this.store.rows); }
    catch (e) {
      if (!(e instanceof AsmError)) throw e;
      const where = e.row === null ? "" : ` (ligne ${e.row + 1})`;
      const text = `Erreur d'assemblage${where} : ${e.message}`;
      this.out.clear();
      this.out.write(`${text}\n`, "err");
      this.say(text, true);
      this.hooks.changed(false);
      if (e.row !== null) this.hooks.failed(e.row);
      return false;
    }
    this.program = program;
    this.stamp = stamp;
    this.sim = new Simulator(program, { delaySlot: this.delaySlot });
    this.past = [];
    this.trace();
    this.lines = this.chars = 0;
    this.out.clear();
    this.say(`Assemblé : ${program.words.length} mots de code, ${program.data.length} octets de données`);
    this.hooks.changed(false);
    return true;
  }

  /** Branche des chronogrammes neufs, qui rejouent ce qui est déjà exécuté. */
  private trace(): void {
    const sim = this.sim!;
    this.pipes = tracePipelines(sim, 400, this.past);
    const feed = sim.onExecute!;
    sim.onExecute = e => {
      if (sim.steps <= MAX_BACK) this.past.push({ ...e });
      feed(e);
    };
  }

  get canBack(): boolean { return !this.running && !!this.sim?.canBack && this.store.signature() === this.stamp; }

  /** Revient avant la dernière instruction : registres, mémoire, console et chronogramme. */
  back(): void {
    const sim = this.sim;
    if (this.running || !sim || this.store.signature() !== this.stamp) return;
    if (!sim.canBack) {
      this.say(sim.steps > MAX_BACK ? `Retour impossible après ${MAX_BACK.toLocaleString("fr-FR")} instructions : F6 pour repartir du début` : "Déjà au début du programme");
      this.hooks.changed(false);
      return;
    }
    const before = sim.reg.slice();
    this.halt();
    const undone = sim.back()!;
    this.previous = before;
    this.out.rewind(undone.printed, undone.asked);
    if (undone.retired) { this.past.pop(); this.trace(); }
    this.settle(false);
  }

  reset(): void {
    this.ensure(true);
  }

  run(): void {
    if (this.running || this.sim?.pending && this.store.signature() === this.stamp) return;
    if (!this.ensure()) return;
    if (this.sim!.halted && !this.ensure(true)) return;
    this.previous = this.sim!.reg.slice();
    this.running = true;
    this.say("Exécution… (Échap pour arrêter)");
    this.slice();
  }

  step(): void {
    if (this.running || this.sim?.pending && this.store.signature() === this.stamp) return;
    if (!this.ensure()) return;
    const sim = this.sim!;
    if (sim.halted) { this.reset(); return; }
    this.previous = sim.reg.slice();
    sim.step();
    this.drain();
    this.settle(false);
  }

  stop(): boolean {
    if (!this.running) return false;
    this.halt();
    this.say("Arrêté par l'utilisateur");
    this.hooks.changed(false);
    return true;
  }

  /** Réponse au champ de saisie ; null : annulée. */
  answer(text: string | null): void {
    const sim = this.sim;
    if (!sim?.pending) return;
    const resume = this.resume;
    this.resume = false;
    this.out.ask(null);
    if (text !== null) this.out.write(`${text}\n`, "inp");
    sim.answer(text);
    this.drain();
    if (resume && !sim.halted && !this.atBreakpoint()) {
      this.running = true;
      this.say("Exécution… (Échap pour arrêter)");
      this.slice();
    } else this.settle(resume);
  }

  /** La prochaine instruction ouvre une ligne marquée d'un point d'arrêt. */
  private atBreakpoint(): boolean {
    const sim = this.sim!, program = this.program!;
    const row = rowAt(program, sim.pc);
    if (row === undefined || rowAt(program, sim.pc - 4) === row) return false;
    return this.store.breakpoints.has(this.store.rows[row]!.id);
  }

  private slice(): void {
    this.timer = null;
    const sim = this.sim;
    if (!this.running || !sim) return;
    const end = performance.now() + SLICE_MS;
    let paused = false;
    for (let i = 1; ; i++) {
      if (!sim.step()) break;
      if (this.atBreakpoint()) { paused = true; break; }
      if (i % 500 === 0 && performance.now() > end) break;
    }
    this.drain();
    if (sim.halted || sim.pending || paused) {
      this.running = false;
      this.resume = !!sim.pending;
      this.settle(paused);
    } else if (this.lines > MAX_OUTPUT_LINES || this.chars > MAX_OUTPUT_CHARS) {
      this.running = false;
      this.out.write("\n[Sortie trop longue : exécution interrompue]\n", "err");
      this.say("Interrompu (sortie trop volumineuse)", true);
      // La reprise (F5) repart avec un compteur neuf.
      this.lines = this.chars = 0;
      this.hooks.changed(false);
    } else {
      this.hooks.changed(true);
      this.timer = setTimeout(() => this.slice());
    }
  }

  private drain(): void {
    const text = this.sim!.drainOutput();
    if (!text) return;
    this.chars += text.length;
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) this.lines++;
    this.out.write(text, "out");
  }

  /** Annonce l'état atteint après un pas, un arrêt ou une pause. */
  private settle(atBreakpoint: boolean): void {
    const sim = this.sim!, line = this.line;
    if (sim.halted) {
      if (sim.error !== null) {
        const where = line === null ? "" : ` (ligne ${line + 1})`;
        const text = `Erreur d'exécution à 0x${hex8(sim.errorPc!)}${where} : ${sim.error}`;
        this.out.write(`\n${text}\n`, "err");
        this.say(text, true);
      } else {
        this.out.write(`\n— ${sim.reason} — (${sim.steps} instructions)\n`, "info");
        this.say(`${sim.reason} : ${sim.steps} instructions`);
      }
    } else if (sim.pending) {
      this.say(`Le programme attend une saisie (${sim.pending})`);
      this.out.ask(sim.pending);
    } else if (atBreakpoint && line !== null && this.store.breakpoints.has(this.store.rows[line]!.id)) {
      this.say(`Pause : point d'arrêt (ligne ${line + 1})`);
    } else this.say(line === null ? "Pas à pas" : `Prochaine instruction : ligne ${line + 1}`);
    this.hooks.changed(false);
  }
}
