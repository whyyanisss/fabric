/** Tiroir sous le tableau : aperçu du fichier tel qu'il sera enregistré, ou chronogramme du pipeline. */

import { bufferAt, droppedAt, jumpText, note, PLACES, receivedAt, rowsOf, totals } from "../core/chart.ts";
import { cellAt, DEPTHS, stageNames, type Depth, type PipelineStats, type Slot } from "../core/pipeline.ts";
import { schedule } from "../core/schedule.ts";
import type { Buffered } from "../core/ss2.ts";
import { formatLines, type Line } from "../core/source.ts";
import { esc } from "./panels.ts";
import type { Runner } from "./runner.ts";
import type { Store } from "./store.ts";

export type DrawerTab = "preview" | "pipeline";
export type Ways = 1 | 2;
/** « run » : le programme exécuté ; sinon le code tel qu'il est écrit, branchements non pris ou pris. */
export type Branches = "run" | "nottaken" | "taken";

/** Réglages du chronogramme gardés d'une fois sur l'autre. */
export interface Shape { depth: Depth; ways: Ways; branches: Branches }

/** Dernières instructions montrées dans le chronogramme. */
const SHOWN = 60;
/** Intervalle minimal entre deux dessins pendant une exécution continue. */
const REFRESH_MS = 200;

export class Drawer {
  tab: DrawerTab = "preview";
  /** Chronogramme avec bypass (sinon : sans). */
  forwarding = true;
  /** Nombre d'étages du pipeline montré. */
  depth: Depth;
  /** 1 : scalaire ; 2 : superscalaire à 2 voies (toujours 5 étages). */
  ways: Ways;
  branches: Branches;
  private preview: HTMLElement;
  private pipeline: HTMLElement;
  private grid: HTMLElement;
  private stats: HTMLElement;
  private drawnAt = 0;
  private drawn: Branches | null = null;
  private readonly host: HTMLElement;
  private readonly store: Store;
  private readonly runner: Runner;

  constructor(host: HTMLElement, store: Store, runner: Runner, shape: { value: Shape; changed: (shape: Shape) => void }) {
    this.depth = shape.value.depth;
    this.ways = shape.value.ways;
    this.branches = shape.value.branches;
    this.host = host;
    this.store = store;
    this.runner = runner;
    host.innerHTML = `<div class="tabs" role="tablist"><button role="tab" data-drawer="preview">Aperçu assembleur</button><button role="tab" data-drawer="pipeline">Pipeline</button>
        <span class="pipe-tools"><select class="ways" aria-label="Type de processeur"><option value="1">Scalaire</option><option value="2">Superscalaire ×2</option></select>
        <select class="depth" aria-label="Nombre d'étages du pipeline">${DEPTHS.map(d => `<option value="${d}"${d === this.depth ? " selected" : ""}>${d} étages</option>`).join("")}</select>
        <select class="branches" aria-label="Branchements"><option value="run">Branchements exécutés</option><option value="nottaken">Branchements non pris</option><option value="taken">Branchements pris</option></select>
        <label class="check"><input type="checkbox" checked> Bypass</label></span></div>
      <pre class="preview"></pre><div class="pipeline"><div class="stats"></div><div class="grid"></div></div>`;
    this.preview = host.querySelector(".preview")!;
    this.pipeline = host.querySelector(".pipeline")!;
    this.grid = host.querySelector(".grid")!;
    this.stats = host.querySelector(".stats")!;
    host.querySelector("input")!.addEventListener("change", e => {
      this.forwarding = (e.target as HTMLInputElement).checked;
      this.drawPipeline();
    });
    const ways = host.querySelector<HTMLSelectElement>("select.ways")!, depth = host.querySelector<HTMLSelectElement>("select.depth")!;
    const branches = host.querySelector<HTMLSelectElement>("select.branches")!;
    const sync = () => {
      depth.disabled = this.ways === 2;
      depth.value = String(this.ways === 2 ? 5 : this.depth);
      depth.title = this.ways === 2 ? "Le superscalaire du cours (SS2) a 5 étages" : "";
    };
    ways.value = String(this.ways);
    branches.value = this.branches;
    sync();
    for (const select of [ways, depth, branches]) select.addEventListener("change", () => {
      if (select === ways) this.ways = Number(ways.value) as Ways;
      else if (select === branches) this.branches = branches.value as Branches;
      else this.depth = Number(depth.value) as Depth;
      sync();
      shape.changed({ depth: this.depth, ways: this.ways, branches: this.branches });
      this.drawPipeline();
    });
    host.addEventListener("click", e => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-drawer]")?.dataset.drawer;
      if (tab) this.show(tab as DrawerTab);
    });
  }

  show(tab: DrawerTab): void {
    this.tab = tab;
    for (const b of this.host.querySelectorAll<HTMLElement>("[data-drawer]")) {
      b.classList.toggle("on", b.dataset.drawer === tab);
      b.setAttribute("aria-selected", String(b.dataset.drawer === tab));
    }
    this.preview.hidden = tab !== "preview";
    this.pipeline.hidden = tab !== "pipeline";
    this.host.querySelector<HTMLElement>(".pipe-tools")!.hidden = tab !== "pipeline";
    if (tab === "preview") this.drawPreview(); else this.drawPipeline();
  }

  drawPreview(): void {
    if (this.tab !== "preview") return;
    const lines: readonly Line[] = this.store.rows;
    this.preview.innerHTML = formatLines(lines, this.store.aligned)
      .map(l => `<div>${l.map(s => `<span class="c-${s.kind}">${esc(s.text)}</span>`).join("") || " "}</div>`).join("");
    this.highlight();
  }

  /** Surligne la ligne courante dans l'aperçu. */
  highlight(): void {
    if (this.tab !== "preview") return;
    this.preview.querySelector(".cur")?.classList.remove("cur");
    const line = this.preview.children[this.store.cursor.row];
    line?.classList.add("cur");
    line?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /** `running` : exécution en cours, on espace les dessins. */
  drawPipeline(running = false): void {
    if (this.tab !== "pipeline") return;
    if (running && performance.now() - this.drawnAt < REFRESH_MS) return;
    this.drawnAt = performance.now();
    const { branches, forwarding } = this, all = this.runner.pipes;
    const wide = this.ways === 2, depth: Depth = wide ? 5 : this.depth;
    const run = (bypass: boolean, ways: Ways, depth: Depth): { slots: Slot[]; stats: PipelineStats; buffer?: Buffered[]; note?: string | null } | null => {
      if (branches !== "run") {
        const s = schedule(this.store.rows, { depth, ways, forwarding: bypass, taken: branches === "taken", delaySlot: this.runner.delaySlot });
        return { slots: s.slots, stats: s, buffer: s.buffer, note: s.note };
      }
      const kind = bypass ? "forwarded" : "plain";
      return all && (ways === 2 ? all.ss2[kind].view() : all[depth][kind]);
    };
    const model = run(forwarding, this.ways, depth);
    if (!model?.slots.length) {
      this.stats.textContent = "";
      this.grid.innerHTML = `<p class="hint">${branches === "run" ? "pas encore exécuté" : "aucune instruction"}</p>`;
      return;
    }
    const s = model.stats, without = run(!forwarding, this.ways, depth)!;
    // Le même programme sur l'autre pipeline, dans les mêmes conditions.
    const others = wide ? ` · en scalaire : ${run(forwarding, 1, 5)!.stats.cycles} cycles`
      : DEPTHS.filter(d => d !== depth).map(d => ` · à ${d} étages : ${run(forwarding, 1, d)!.stats.cycles} cycles`).join("");
    const sums = totals(s, this.ways).map(t => (t.strong ? `<b>${t.text}</b>` : t.text)).join("");
    this.stats.innerHTML = `${sums} · ${forwarding ? "sans" : "avec"} bypass : ${without.stats.cycles} cycles${others}${model.note ? ` · ${model.note}` : ""}`;

    const slots = branches === "run" ? model.slots.slice(-SHOWN) : model.slots, names = stageNames(depth);
    const first = slots[0]!.enter[0]!, last = s.span;
    const cycles = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    // Superscalaire : le buffer d'instructions, une ligne par place, au-dessus du chronogramme comme dans le cours.
    const held = wide ? cycles.map(c => bufferAt(model.buffer!, c)) : [];
    const places = Array.from({ length: wide ? PLACES : 0 }, (_, k) => {
      const cells = held.map((at, i) => (at[k] ? `<td class="${droppedAt(at[k], cycles[i]!) ? "cancelled" : ""}" title="${esc(at[k].text)}">${esc(at[k].op)}</td>` : "<td>-</td>"));
      return `<tr class="buffer"><th class="n">${k}</th><th class="asm">${k ? "" : "buffer"}</th>${cells.join("")}</tr>`;
    });
    const body = rowsOf(slots, this.ways).map(({ slot, jump }) => {
      const cells = cycles.map(c => {
        const cell = cellAt(slot, c, names);
        if (!cell) return jump !== null && c === slot.enter[0]! - 1 ? `<td class="jump"><span>${esc(jumpText(jump))}</span></td>` : "<td></td>";
        const forwards = slot.forwards.filter(f => c === receivedAt(slot, f));
        const title = forwards.map(f => `r${f.reg} : bypass ${f.from} → ${f.to}`).join("\n");
        // IFC1 et IFC2 partagent la couleur d'IFC, MEM1 et MEM2 celle de MEM.
        const tone = cell.stage.replace(/[0-9]/, "").toLowerCase();
        return `<td class="s-${tone}${cell.wait ? " wait" : ""}${forwards.length ? " fwd" : ""}"${title ? ` title="${title}"` : ""}>${cell.stage === "X" ? "✕" : cell.stage}</td>`;
      });
      return `<tr class="${slot.flushed ? "flushed" : slot.bubble ? "bubble" : jump !== null ? "jumped" : ""}"><th class="n">${slot.n || ""}</th><th class="asm" title="${esc(note(slot))}">${esc(slot.text)}</th>${cells.join("")}</tr>`;
    });
    this.grid.innerHTML = `<table><thead><tr><th class="n">#</th><th class="asm">instruction</th>${cycles.map(c => `<td>${c}</td>`).join("")}</tr>${places.join("")}</thead><tbody>${body.join("")}</tbody></table>`;
    // L'exécution se suit par la fin ; un code dessiné se lit depuis le début, et garde sa place pendant la frappe.
    if (branches === "run") this.grid.scrollTo(this.grid.scrollWidth, this.grid.scrollHeight);
    else if (this.drawn !== branches) this.grid.scrollTo(0, 0);
    this.drawn = branches;
  }
}
