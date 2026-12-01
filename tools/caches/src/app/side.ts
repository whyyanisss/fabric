/** Panneau de droite : la liste des accès ou la source à modifier, puis les statistiques. */

import { accessCount, missCount, type Cache } from "../core/cache.ts";
import { addr, esc, number, percent } from "./format.ts";
import type { Change, State } from "./state.ts";

/** Accès montrés avant et après la position courante. */
const AROUND = 60;
const TYPING_PAUSE = 500;

export class Side {
  private state: State;
  private tab: "trace" | "source" = "trace";
  private list: HTMLElement;
  private editor: HTMLElement;
  private text: HTMLTextAreaElement;
  private message: HTMLElement;
  private stats: HTMLElement;
  private host: HTMLElement;
  private typing: ReturnType<typeof setTimeout> | null = null;

  constructor(host: HTMLElement, state: State) {
    this.state = state;
    this.host = host;
    host.innerHTML = `<div class="tabs" role="tablist"><button role="tab" data-side="trace">Accès</button><button role="tab" data-side="source">Source</button></div>
      <div class="list"></div>
      <div class="editor"><textarea spellcheck="false" wrap="off" aria-label="Source des accès"></textarea><div class="message"></div></div>
      <div class="stats"></div>`;
    this.list = host.querySelector(".list")!;
    this.editor = host.querySelector(".editor")!;
    this.text = host.querySelector("textarea")!;
    this.message = host.querySelector(".message")!;
    this.stats = host.querySelector(".stats")!;
    host.addEventListener("click", e => {
      const t = e.target as HTMLElement;
      const tab = t.closest<HTMLElement>("[data-side]")?.dataset.side;
      if (tab) { this.tab = tab as "trace" | "source"; this.render("position"); }
      const row = t.closest<HTMLElement>("[data-index]")?.dataset.index;
      if (row !== undefined) this.state.move(m => m.seek(Number(row) + 1));
    });
    this.text.addEventListener("input", () => {
      if (this.typing !== null) clearTimeout(this.typing);
      this.typing = setTimeout(() => this.flush(), TYPING_PAUSE);
    });
    // Tabulation dans le code : elle indente au lieu de changer de champ.
    this.text.addEventListener("keydown", e => {
      if (e.key !== "Tab" || e.shiftKey || e.ctrlKey) return;
      e.preventDefault();
      this.text.setRangeText("\t", this.text.selectionStart, this.text.selectionEnd, "end");
      this.text.dispatchEvent(new Event("input"));
    });
  }

  /** Applique la saisie en attente. */
  flush(): void {
    if (this.typing === null) return;
    clearTimeout(this.typing);
    this.typing = null;
    const d = this.state.doc;
    this.state.setSource(d.source === "program" ? { program: this.text.value } : { list: this.text.value });
  }

  showSource(): void {
    this.tab = "source";
    this.render("position");
    this.text.focus();
  }

  render(change: Change): void {
    for (const b of this.host.querySelectorAll<HTMLElement>("[data-side]")) {
      b.classList.toggle("on", b.dataset.side === this.tab);
      b.setAttribute("aria-selected", String(b.dataset.side === this.tab));
    }
    this.list.hidden = this.tab !== "trace";
    this.editor.hidden = this.tab !== "source";
    const d = this.state.doc, value = d.source === "program" ? d.program : d.list;
    if (change !== "position" || this.typing === null) if (this.text.value !== value) this.text.value = value;
    this.text.placeholder = d.source === "program" ? "Programme assembleur MIPS (ou « Importer un .asm… »)" : "L 0x1000\nE 0x1004\n0 4 8 12";
    const { error, trace } = this.state;
    this.message.textContent = error ? `${error.row === null ? "" : `Ligne ${error.row + 1} : `}${error.message}` : trace.warning ?? "";
    this.message.hidden = !this.message.textContent;
    this.message.classList.toggle("error", !!error);
    if (this.tab === "trace") this.renderList();
    this.renderStats();
  }

  private renderList(): void {
    const { trace, machine } = this.state, at = machine.position - 1;
    const from = Math.max(0, at - AROUND), to = Math.min(trace.accesses.length, Math.max(at, 0) + AROUND);
    const rows: string[] = [];
    for (let i = from; i < to; i++) {
      const a = trace.accesses[i]!, outcome = machine.outcomes[i];
      const mark = outcome === "hit" ? `<td class="ok">succès</td>` : outcome === "miss" ? `<td class="bad">défaut</td>` : `<td>${outcome ?? ""}</td>`;
      rows.push(`<tr data-index="${i}" class="${i === at ? "now" : ""}${i > at ? " later" : ""}"><th>${i + 1}</th><td class="k-${a.kind}">${a.kind}</td><td><code>${addr(a.addr)}</code></td><td class="ln">L${a.row + 1}</td>${mark}</tr>`);
    }
    this.list.innerHTML = rows.length ? `<table><tbody>${rows.join("")}</tbody></table>` : `<p class="hint">${esc(this.state.error ? "La source contient une erreur." : "Aucun accès.")}</p>`;
    this.list.querySelector(".now")?.scrollIntoView({ block: "nearest" });
  }

  private renderStats(): void {
    const { machine, doc, trace } = this.state;
    const line = (label: string, value: string, tone = "") => `<dt>${label}</dt><dd class="${tone}">${value}</dd>`;
    const cache = (title: string, c: Cache, penalty: number, data: boolean) => {
      const s = c.stats, total = accessCount(s), misses = missCount(s);
      return `<h3>${title}</h3><dl>
        ${line("Accès", data ? `${number(total)} <small>${number(s.reads)} L · ${number(s.writes)} E</small>` : number(total))}
        ${line("Succès", `${number(s.hits)} <small>${percent(s.hits, total)}</small>`)}
        ${line("Défauts", `${number(misses)} <small>${percent(misses, total)}</small>`)}
        ${line("dont", `<small>${s.misses.obligatoire} obligatoires · ${s.misses["capacité"]} capacité · ${s.misses.conflit} conflit</small>`)}
        ${data ? line("Vers la mémoire", `<small>${s.wordWrites} mots · ${s.lineWrites} lignes</small>`) : ""}
        ${line("Temps moyen", total ? `${(1 + misses / total * penalty).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} <small>cycles : 1 + taux × ${penalty}</small>` : "—")}</dl>`;
    };
    let html = "";
    if (machine.data) html += cache("Données", machine.data, doc.penalties.cache, true);
    if (machine.instruction) html += cache("Instructions", machine.instruction, doc.penalties.cache, false);
    if (machine.memory) {
      const s = machine.memory.stats;
      html += `<h3>Mémoire virtuelle</h3><dl>
        ${line("Défauts de TLB", `${number(s.tlbMisses)} / ${number(s.accesses)} <small>${percent(s.tlbMisses, s.accesses)}</small>`)}
        ${line("Défauts de page", number(s.pageFaults))}
        ${line("Pages réécrites", number(s.pageWrites))}</dl>`;
    }
    const c = machine.cycles();
    const exact = machine.position === trace.accesses.length && trace.pipelineCycles !== null;
    html += `<h3>Cycles estimés</h3><dl>
      ${line(exact ? "Pipeline seul" : "Un par accès", number(c.base))}
      ${line("Attente des caches", number(c.cacheStalls))}
      ${machine.memory ? line("Attente de la TLB", number(c.tlbStalls)) : ""}
      ${line("Total", `<b>${number(c.total)}</b>`)}</dl>`;
    this.stats.innerHTML = html;
  }
}
