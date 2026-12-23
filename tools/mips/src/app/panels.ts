/** Panneaux latéraux : référence des instructions (à gauche) ; registres, mémoire, code machine, console (à droite). */

import { INSTR_DOC } from "../core/doc.ts";
import { decode } from "../core/decode.ts";
import { DATA_BASE, hex8, REG_NAMES, REG_ROLES, STACK_TOP, TEXT_BASE } from "../core/isa.ts";
import type { InputKind } from "../core/simulator.ts";
import type { Runner, Terminal, Tone } from "./runner.ts";
import type { Store } from "./store.ts";

export const esc = (s: string): string => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/* ---------- Instructions ---------- */

export class Reference {
  private list: HTMLElement;
  private filter: HTMLInputElement;

  constructor(host: HTMLElement, insert: (mnemonic: string) => void) {
    host.innerHTML = `<div class="ref-head"><h3>Instructions</h3><input type="search" placeholder="Filtrer…" aria-label="Filtrer les instructions" spellcheck="false"><p class="hint">Double-clic : insère dans la colonne Opcode de la ligne courante.</p></div><div class="ref-list"></div>`;
    this.list = host.querySelector(".ref-list")!;
    this.filter = host.querySelector("input")!;
    this.filter.addEventListener("input", () => this.render());
    const pick = (target: EventTarget | null) => {
      const mn = (target as HTMLElement).closest<HTMLElement>("[data-mn]")?.dataset.mn;
      if (mn) insert(mn);
    };
    this.list.addEventListener("dblclick", e => pick(e.target));
    this.list.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); pick(e.target); } });
    this.render();
  }

  private render(): void {
    const needle = this.filter.value.trim().toLowerCase();
    let last = "", html = "";
    for (const d of INSTR_DOC) {
      if (needle && !`${d.category} ${d.mnemonic} ${d.syntax} ${d.description}`.toLowerCase().includes(needle)) continue;
      if (d.category !== last) html += `<h4>${esc(last = d.category)}</h4>`;
      const named = d.mnemonic && d.syntax.startsWith(d.mnemonic);
      const syntax = named ? `<b>${esc(d.mnemonic)}</b>${esc(d.syntax.slice(d.mnemonic.length))}` : `<b>${esc(d.syntax)}</b>`;
      html += `<div class="ins"${d.mnemonic ? ` tabindex="0" data-mn="${esc(d.mnemonic)}"` : ""}><code>${syntax}</code><small>${esc(d.description)}</small></div>`;
    }
    this.list.innerHTML = html || `<p class="hint">Aucun résultat.</p>`;
  }
}

/* ---------- Registres, mémoire, code machine ---------- */

export type Tab = "regs" | "mem" | "code";
const TABS: [Tab, string][] = [["regs", "Registres"], ["mem", "Mémoire"], ["code", "Code machine"]];
const MEM_ROWS = 30;

export class Inspector {
  private tab: Tab = "regs";
  private body: HTMLElement;
  private base = DATA_BASE;
  private codeFor: object | null = null;
  private readonly runner: Runner;
  private readonly store: Store;

  constructor(host: HTMLElement, runner: Runner, store: Store, exportHex: (kind: "code" | "data") => void) {
    this.runner = runner;
    this.store = store;
    host.innerHTML = `<div class="tabs" role="tablist">${TABS.map(([id, name]) => `<button role="tab" data-tab="${id}">${name}</button>`).join("")}</div>
      <div class="membar" hidden><span>0x</span><input type="text" maxlength="10" spellcheck="false" aria-label="Adresse"><button data-mem="go">Aller</button><button data-mem="data">Data</button><button data-mem="stack">Pile</button><button data-mem="text">Texte</button></div>
      <div class="codebar" hidden><button data-hex="code">Exporter le code .hex</button><button data-hex="data">Exporter les données .hex</button></div>
      <div class="body"></div>`;
    this.body = host.querySelector(".body")!;
    const input = host.querySelector<HTMLInputElement>(".membar input")!;
    input.value = hex8(this.base);
    const go = (key: string) => {
      if (key === "data") this.base = DATA_BASE;
      else if (key === "text") this.base = TEXT_BASE;
      else if (key === "stack") this.base = this.runner.sim?.reg[29] ?? STACK_TOP;
      else {
        const v = input.value.trim().replace(/^0x/i, "");
        if (!/^[0-9a-f]{1,8}$/i.test(v)) return;
        this.base = parseInt(v, 16);
      }
      this.base = (this.base & ~0xf) >>> 0;
      input.value = hex8(this.base);
      this.render();
    };
    input.addEventListener("keydown", e => { if (e.key === "Enter") go("go"); });
    host.addEventListener("click", e => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("button");
      if (!t) return;
      if (t.dataset.tab) { this.tab = t.dataset.tab as Tab; this.codeFor = null; this.render(); }
      else if (t.dataset.mem) go(t.dataset.mem);
      else if (t.dataset.hex) exportHex(t.dataset.hex as "code" | "data");
    });
    this.render();
  }

  render(): void {
    const host = this.body.parentElement!;
    for (const b of host.querySelectorAll<HTMLElement>("[data-tab]")) {
      b.classList.toggle("on", b.dataset.tab === this.tab);
      b.setAttribute("aria-selected", String(b.dataset.tab === this.tab));
    }
    host.querySelector<HTMLElement>(".membar")!.hidden = this.tab !== "mem";
    host.querySelector<HTMLElement>(".codebar")!.hidden = this.tab !== "code";
    if (!this.runner.sim) {
      this.codeFor = null;
      this.body.innerHTML = `<p class="hint">Aucun programme assemblé.<br><br><b>F5</b> : exécuter · <b>F7</b> : pas à pas</p>`;
    } else if (this.tab === "regs") this.registers();
    else if (this.tab === "mem") this.memory();
    else this.code();
  }

  private registers(): void {
    const { sim, previous, line } = this.runner;
    const s = sim!;
    const rows = Array.from(s.reg, (v, i) =>
      `<tr${previous && previous[i] !== v ? ' class="chg"' : ""}><th title="${REG_NAMES[i]}">r${i}</th><td>0x${hex8(v)}</td><td class="num">${v | 0}</td><td class="role">${REG_ROLES[i]}</td></tr>`);
    const where = line === null || s.error !== null ? "" : ` <span title="Ligne ${line + 1} du programme">L${line + 1}</span>`;
    this.body.innerHTML = `<dl class="state"><dt>PC</dt><dd>0x${hex8(s.pc)}${where}</dd><dt>HI</dt><dd>0x${hex8(s.hi)}</dd><dt>LO</dt><dd>0x${hex8(s.lo)}</dd><dt>Instructions</dt><dd>${s.steps}</dd></dl>
      <table class="regs"><thead><tr><th>reg</th><td>hexa</td><td class="num">décimal</td><td>rôle</td></tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }

  private memory(): void {
    const s = this.runner.sim!;
    let html = "";
    for (let r = 0; r < MEM_ROWS; r++) {
      const addr = (this.base + 16 * r) >>> 0;
      const words = [0, 4, 8, 12].map(k => { const w = s.read(addr + k, 4); return `<td${w ? "" : ' class="zero"'}>${hex8(w)}</td>`; });
      html += `<tr><th>${hex8(addr)}</th>${words.join("")}</tr>`;
    }
    this.body.innerHTML = `<table class="mem"><tbody>${html}</tbody></table>`;
  }

  private code(): void {
    const program = this.runner.program!, s = this.runner.sim!;
    // La liste ne change qu'avec le programme ; seule l'instruction courante se déplace.
    if (this.codeFor !== program) {
      this.codeFor = program;
      const rows = program.words.map((w, i) => {
        const row = program.rows[i]!, src = this.store.rows[row]!;
        const first = program.rows[i - 1] !== row, addr = TEXT_BASE + 4 * i, text = decode(w, addr).text;
        const source = `${src.label.trim() ? `${src.label.trim()}: ` : ""}${`${src.op.trim()} ${src.params.trim()}`.trim()}`;
        // Une pseudo-instruction est rappelée à côté de la première instruction réelle ; les suivantes sont sa suite.
        const op = src.op.trim().toLowerCase();
        const from = !first ? "↳" : program.rows[i + 1] === row || !text.startsWith(`${op} `) && text !== op ? op : "";
        return `<tr title="${esc(`Ligne ${row + 1} : ${source}`)}"><th>${hex8(addr)}</th><td>${hex8(w)}</td><td class="ln">${first ? `L${row + 1}` : ""}</td><td class="asm">${esc(text)}</td><td class="sub">${esc(from)}</td></tr>`;
      });
      this.body.innerHTML = `<table class="code"><thead><tr><th>adresse</th><td>mot</td><td>ligne</td><td>instruction</td><td></td></tr></thead><tbody>${rows.join("")}</tbody></table>`;
    }
    const pc = s.error !== null ? s.errorPc! : s.pc;
    this.body.querySelector("tr.cur")?.classList.remove("cur");
    const current = this.body.querySelector("tbody")?.children[(pc - TEXT_BASE) / 4];
    current?.classList.add("cur");
    current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/* ---------- Console ---------- */

/** Au-delà, les plus anciens textes sortent de la console. */
const CONSOLE_CHARS = 200_000;

export class Console implements Terminal {
  private log: HTMLElement;
  private length = 0;
  private form: HTMLFormElement;
  private input: HTMLInputElement;
  /** Réponse saisie (null : annulée). */
  onAnswer: (text: string | null) => void = () => {};

  constructor(host: HTMLElement) {
    host.innerHTML = `<h3>Console</h3><div class="log" role="log"></div>
      <form hidden><label></label><input type="text" spellcheck="false" autocomplete="off"><button class="p" type="submit">OK</button><button type="button" data-cancel>Annuler</button></form>`;
    this.log = host.querySelector(".log")!;
    this.form = host.querySelector("form")!;
    this.input = host.querySelector("input")!;
    this.form.addEventListener("submit", e => { e.preventDefault(); this.onAnswer(this.input.value); });
    host.querySelector("[data-cancel]")!.addEventListener("click", () => this.onAnswer(null));
    this.input.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.onAnswer(null); }
    });
  }

  clear(): void {
    this.log.textContent = "";
    this.length = 0;
  }

  write(text: string, tone: Tone): void {
    const last = this.log.lastElementChild;
    if (last?.className === tone && last.textContent!.length < 20000) last.append(text);
    else this.log.append(Object.assign(document.createElement("span"), { className: tone, textContent: text }));
    this.length += text.length;
    while (this.log.childElementCount > 1 && this.length > CONSOLE_CHARS) {
      this.length -= this.log.firstElementChild!.textContent!.length;
      this.log.firstElementChild!.remove();
    }
    this.log.scrollTop = this.log.scrollHeight;
  }

  rewind(chars: number, input: boolean): void {
    const last = () => this.log.lastElementChild;
    const drop = () => { this.length -= last()!.textContent!.length; last()!.remove(); };
    while (last()?.className === "info" || last()?.className === "err") drop();
    if (input && last()?.className === "inp") {
      // Deux saisies de suite partagent le même bloc : seule la dernière ligne est retirée.
      const text = last()!.textContent!, cut = text.slice(0, -1).lastIndexOf("\n") + 1;
      if (cut) { last()!.textContent = text.slice(0, cut); this.length -= text.length - cut; } else drop();
    }
    while (chars > 0 && last()?.className === "out") {
      const text = last()!.textContent!;
      if (text.length <= chars) { chars -= text.length; drop(); }
      else { last()!.textContent = text.slice(0, -chars); this.length -= chars; chars = 0; }
    }
  }

  ask(kind: InputKind | null): void {
    this.form.hidden = !kind;
    if (!kind) return;
    this.form.querySelector("label")!.textContent = `Saisir ${kind === "entier" ? "un entier" : kind === "chaîne" ? "une chaîne" : "un caractère"} :`;
    this.input.value = "";
    this.input.focus();
    this.log.scrollTop = this.log.scrollHeight;
  }
}
