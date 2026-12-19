/** Tiroir sous le tableau : aperçu du fichier tel qu'il sera enregistré, ou chronogramme du pipeline. */

import { cellAt, DEPTHS, stageNames, type Depth, type Slot } from "../core/pipeline.ts";
import { formatLines, type Line } from "../core/source.ts";
import { esc } from "./panels.ts";
import type { Runner } from "./runner.ts";
import type { Store } from "./store.ts";

export type DrawerTab = "preview" | "pipeline";
export type Ways = 1 | 2;

/** Réglages du chronogramme gardés d'une fois sur l'autre. */
export interface Shape { depth: Depth; ways: Ways }

/** Dernières instructions montrées dans le chronogramme. */
const SHOWN = 60;
/** Intervalle minimal entre deux dessins pendant une exécution continue. */
const REFRESH_MS = 200;

function note(s: Slot): { text: string; title: string } {
  if (s.flushed) return { text: "annulée", title: "Chargée après un branchement pris, puis annulée" };
  const parts: string[] = [], titles: string[] = [];
  if (s.stalls && s.cause) {
    parts.push(`attend r${s.cause.reg}`);
    titles.push(`${s.stalls} cycle(s) de suspension : r${s.cause.reg} est produit par l'instruction ${s.cause.producer}`);
  }
  for (const f of s.forwards) {
    parts.push(`r${f.reg} : ${f.from} → ${f.to}`);
    titles.push(`r${f.reg} : bypass ${f.from} → ${f.to} (instruction ${f.producer})`);
  }
  return { text: parts.join(" · "), title: titles.join("\n") };
}

export class Drawer {
  tab: DrawerTab = "preview";
  /** Chronogramme avec bypass (sinon : sans). */
  forwarding = true;
  /** Nombre d'étages du pipeline montré. */
  depth: Depth;
  /** 1 : scalaire ; 2 : superscalaire à 2 voies (toujours 5 étages). */
  ways: Ways;
  private preview: HTMLElement;
  private pipeline: HTMLElement;
  private grid: HTMLElement;
  private stats: HTMLElement;
  private drawnAt = 0;
  private readonly host: HTMLElement;
  private readonly store: Store;
  private readonly runner: Runner;

  constructor(host: HTMLElement, store: Store, runner: Runner, shape: { value: Shape; changed: (shape: Shape) => void }) {
    this.depth = shape.value.depth;
    this.ways = shape.value.ways;
    this.host = host;
    this.store = store;
    this.runner = runner;
    host.innerHTML = `<div class="tabs" role="tablist"><button role="tab" data-drawer="preview">Aperçu assembleur</button><button role="tab" data-drawer="pipeline">Pipeline</button>
        <span class="pipe-tools"><select class="ways" aria-label="Type de processeur"><option value="1">Scalaire</option><option value="2">Superscalaire ×2</option></select>
        <select class="depth" aria-label="Nombre d'étages du pipeline">${DEPTHS.map(d => `<option value="${d}"${d === this.depth ? " selected" : ""}>${d} étages</option>`).join("")}</select>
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
    const sync = () => {
      depth.disabled = this.ways === 2;
      depth.value = String(this.ways === 2 ? 5 : this.depth);
      depth.title = this.ways === 2 ? "Le superscalaire du cours (SS2) a 5 étages" : "";
    };
    ways.value = String(this.ways);
    sync();
    for (const select of [ways, depth]) select.addEventListener("change", () => {
      if (select === ways) this.ways = Number(ways.value) as Ways;
      else this.depth = Number(depth.value) as Depth;
      sync();
      shape.changed({ depth: this.depth, ways: this.ways });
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
    const all = this.runner.pipes;
    if (!all || !all[5].forwarded.slots.length) {
      this.stats.textContent = "";
      this.grid.innerHTML = `<p class="hint">Exécute le programme (F7 : une instruction à la fois) pour remplir le chronogramme.</p>`;
      return;
    }
    const kind = this.forwarding ? "forwarded" : "plain", other = this.forwarding ? "plain" : "forwarded";
    const wide = this.ways === 2, depth: Depth = wide ? 5 : this.depth;
    const run = (k: typeof kind) => (wide ? all.ss2[k].view() : all[depth][k]);
    const model = run(kind), without = run(other);
    const s = model.stats;
    // Le même programme sur l'autre pipeline, dans les mêmes conditions.
    const others = wide ? ` · en scalaire : ${all[5][kind].stats.cycles} cycles`
      : DEPTHS.filter(d => d !== depth).map(d => ` · à ${d} étages : ${all[d][kind].stats.cycles} cycles`).join("");
    const lost = wide ? "" : ` · ${s.stalls} suspension(s) · ${s.flushes} cycle(s) perdu(s) aux branchements`;
    this.stats.innerHTML = `<b>${s.cycles}</b> cycles · ${s.instructions} instructions · CPI <b>${(s.cycles / s.instructions).toFixed(2)}</b>${lost} · ${this.forwarding ? "sans" : "avec"} bypass : ${without.stats.cycles} cycles${others}`;

    const slots = model.slots.slice(-SHOWN), names = stageNames(depth);
    const first = slots[0]!.enter[0]!, last = s.cycles;
    const cycles = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const body = slots.map(slot => {
      const n = note(slot);
      const cells = cycles.map(c => {
        const cell = cellAt(slot, c, names);
        if (!cell) return "<td></td>";
        // Un bypass est reçu au début d'EXE, ou dans le dernier cycle de DEC.
        const forwards = slot.forwards.filter(f => c === (f.to === "EXE" ? slot.x : slot.after ? slot.enter.at(-1) : slot.x - 1));
        const title = forwards.map(f => `r${f.reg} : bypass ${f.from} → ${f.to}`).join("\n");
        // IFC1 et IFC2 partagent la couleur d'IFC, MEM1 et MEM2 celle de MEM.
        const tone = cell.stage.replace(/[0-9]/, "").toLowerCase();
        return `<td class="s-${tone}${cell.wait ? " wait" : ""}${forwards.length ? " fwd" : ""}"${title ? ` title="${title}"` : ""}>${cell.stage === "X" ? "✕" : cell.stage}</td>`;
      });
      return `<tr class="${slot.flushed ? "flushed" : slot.bubble ? "bubble" : ""}"><th class="n">${slot.n || ""}</th><th class="asm">${esc(slot.text)}</th><th class="why" title="${esc(n.title)}">${esc(n.text)}</th>${cells.join("")}</tr>`;
    });
    this.grid.innerHTML = `<table><thead><tr><th class="n">#</th><th class="asm">instruction</th><th class="why">dépendances</th>${cycles.map(c => `<td>${c}</td>`).join("")}</tr></thead><tbody>${body.join("")}</tbody></table>`;
    this.grid.scrollTo(this.grid.scrollWidth, this.grid.scrollHeight);
  }
}
