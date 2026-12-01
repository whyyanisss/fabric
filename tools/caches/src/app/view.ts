/** Plan de travail : l'accès en cours expliqué, le contenu des caches, de la TLB et de la mémoire, la comparaison. */

import { addressBits, type Cache } from "../core/cache.ts";
import { bytes, sweep, type Event, type SweepParameter, type SweepRow } from "../core/system.ts";
import { virtualBits } from "../core/vm.ts";
import { addr, esc, hex, KIND, number, percent } from "./format.ts";
import type { Change, State } from "./state.ts";

type Tab = "data" | "instruction" | "tlb" | "frames" | "compare";
/** Nombre d'ensembles ou de cases affichés au plus, autour de celui qui sert. */
const WINDOW = 128;

/** Un champ d'adresse : son nom, ses bits et sa valeur. */
function field(kind: string, label: string, value: number, bits: number): string {
  if (!bits) return "";
  const binary = value.toString(2).padStart(bits, "0").replace(/\B(?=(.{4})+(?!.))/g, " ");
  return `<div class="field f-${kind}"><small>${label} · ${bits} bit${bits > 1 ? "s" : ""}</small><code>${binary}</code><b>${hex(value)}</b></div>`;
}

const range = (count: number, around: number): number[] => {
  const from = Math.max(0, Math.min(around - WINDOW / 2, count - WINDOW));
  return Array.from({ length: Math.min(count, WINDOW) }, (_, i) => from + i);
};

export class View {
  private host: HTMLElement;
  private state: State;
  private tab: Tab = "data";
  private target: "data" | "instruction" = "data";
  private parameter: SweepParameter = "ways";
  private compared: SweepRow[] | null = null;

  constructor(host: HTMLElement, state: State) {
    this.state = state;
    host.innerHTML = `<div class="access sheet"></div><div class="tables sheet"><div class="tabs" role="tablist"></div><div class="body"></div></div>`;
    this.host = host;
    host.addEventListener("click", e => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("button");
      if (t?.dataset.tab) { this.tab = t.dataset.tab as Tab; this.renderTables(); }
      else if (t?.dataset.apply !== undefined && this.compared) this.state.setConfig({ [this.target]: this.compared[Number(t.dataset.apply)]!.config });
    });
    host.addEventListener("change", e => {
      const s = e.target as HTMLSelectElement;
      if (s.name === "target") this.target = s.value as "data" | "instruction";
      else if (s.name === "parameter") this.parameter = s.value as SweepParameter;
      else return;
      this.compared = null;
      this.renderTables();
    });
  }

  render(change: Change): void {
    if (change !== "position") this.compared = null;
    this.follow(change);
    this.renderAccess();
    // La comparaison ne dépend pas de la position : inutile de la redessiner en avançant.
    if (change !== "position" || this.tab !== "compare") this.renderTables();
  }

  private available(): Tab[] {
    const d = this.state.doc;
    return [d.data && "data", d.instruction && "instruction", d.memory && "tlb", d.memory && "frames", (d.data || d.instruction) && "compare"].filter((t): t is Tab => !!t);
  }

  /** Sur un onglet de cache, montre le cache que concerne l'accès. */
  private follow(change: Change): void {
    const tabs = this.available(), e = this.state.machine.last;
    if (change === "position" && e?.cache && (this.tab === "data" || this.tab === "instruction")) this.tab = e.access.kind === "I" ? "instruction" : "data";
    if (!tabs.includes(this.tab)) this.tab = tabs[0] ?? "data";
  }

  /* ---------- Accès en cours ---------- */

  private renderAccess(): void {
    const box = this.host.querySelector(".access")!;
    const { machine, error, trace } = this.state;
    const e = machine.last;
    if (error) {
      box.innerHTML = `<p class="problem">${error.row === null ? "" : `Ligne ${error.row + 1} : `}${esc(error.message)}</p><p class="hint">Corrige la source dans le panneau de droite.</p>`;
    } else if (!trace.accesses.length) {
      box.innerHTML = `<p class="hint">Aucun accès à rejouer. Importe un programme .asm, ou écris des adresses dans l'onglet « Source ».</p>`;
    } else if (!e) {
      box.innerHTML = `<p class="hint"><b>${number(trace.accesses.length)}</b> accès prêts à être rejoués. <b>→</b> : accès suivant · <b>F8</b> : prochain défaut · <b>F5</b> : tout rejouer.</p>`;
    } else box.innerHTML = this.describe(e);
  }

  private source(row: number): string {
    const d = this.state.doc;
    return (d.source === "program" ? d.program : d.list).split(/\r\n|\r|\n/)[row]?.replace(/[;#].*/, "").trim() ?? "";
  }

  private describe(e: Event): string {
    const { access, translation: t, cache: c } = e, d = this.state.doc;
    const badge = (ok: boolean, text: string) => `<span class="badge ${ok ? "ok" : "bad"}">${text}</span>`;
    let html = `<header><b>Accès ${number(e.index + 1)}</b> <span>${KIND[access.kind]} à <code>${addr(access.addr)}</code></span>
      <span class="from">ligne ${access.row + 1} : <code>${esc(this.source(access.row))}</code></span></header>`;

    if (t && d.memory) {
      const bits = virtualBits(d.memory);
      const lines = [t.tlbHit
        ? `La TLB connaît la page ${hex(t.vpn)} : case ${t.frame}.`
        : `La TLB ne connaît pas la page ${hex(t.vpn)} : parcours de la table (${d.memory.levels} accès mémoire).`];
      if (t.pageFault) lines.push(`Défaut de page : la page est chargée dans la case ${t.frame}.`);
      if (t.evicted) lines.push(`La page ${hex(t.evicted.vpn)} est chassée${t.evicted.dirty ? " ; modifiée, elle est réécrite sur le disque" : ""}.`);
      const { lines: removed, written } = e.invalidated;
      if (removed) lines.push(`${removed} ligne(s) de cette case sont retirées des caches${written ? `, dont ${written} modifiée(s) réécrite(s) en mémoire` : ""}.`);
      html += `<div class="step"><h4>Traduction ${badge(t.tlbHit, t.tlbHit ? "TLB : succès" : "TLB : défaut")}${t.pageFault ? badge(false, "Défaut de page") : ""}</h4>
        <div class="fields">${t.indexes.map((v, i) => field("tag", t.indexes.length > 1 ? `index ${i + 1}` : "n° de page", v, bits.indexes[i]!)).join("")}${field("off", "déplacement", t.offset, bits.offset)}<span class="arrow">→</span><code class="phys">physique ${addr(t.physical)}</code></div>
        <p>${lines.join(" ")}</p></div>`;
    }

    if (c) {
      const config = (access.kind === "I" ? d.instruction : d.data)!;
      const bits = addressBits(config);
      const physical = t ? t.physical : access.addr;
      const where = config.sets > 1 ? `Ensemble ${c.set}` : "Cache totalement associatif";
      const lines: string[] = [];
      if (c.hit) lines.push(`${where} : l'étiquette ${hex(c.tag)} est dans la voie ${c.way}.`);
      else {
        lines.push(`${where} : aucune voie ne contient l'étiquette ${hex(c.tag)}.`);
        if (c.filled) lines.push(`La ligne ${addr(physical - c.offset)} (${bytes(config.lineBytes)}) est chargée dans la voie ${c.way}.`);
        else lines.push("Sans allocation en écriture, la ligne n'est pas chargée.");
        if (c.evicted) lines.push(`Elle remplace la ligne ${addr(c.evicted.base)}${c.evicted.dirty ? ", modifiée : celle-ci est réécrite en mémoire" : ""}.`);
      }
      if (access.kind === "E") {
        if (c.memoryWrite === "word") lines.push("Le mot est écrit en mémoire.");
        else if (c.way !== null && config.write === "back") lines.push("La ligne est marquée modifiée (D), la mémoire sera mise à jour plus tard.");
      }
      html += `<div class="step"><h4>${access.kind === "I" ? "Cache d'instructions" : "Cache de données"} ${badge(c.hit, c.hit ? "Succès" : `Défaut ${c.miss === "capacité" ? "de capacité" : c.miss === "conflit" ? "de conflit" : "obligatoire"}`)}</h4>
        <div class="fields">${field("tag", "étiquette", c.tag, bits.tag)}${field("set", "index", c.set, bits.set)}${field("off", "déplacement", c.offset, bits.offset)}</div>
        <p>${lines.join(" ")}</p></div>`;
    }
    if (!c && !t) html += `<p class="hint">Cet accès n'est pas simulé : active le cache qui le concerne.</p>`;
    return html;
  }

  /* ---------- Contenu ---------- */

  private renderTables(): void {
    const names: Record<Tab, string> = { data: "Cache de données", instruction: "Cache d'instructions", tlb: "TLB", frames: "Mémoire physique", compare: "Comparer" };
    const tabs = this.available();
    this.host.querySelector(".tabs")!.innerHTML = tabs.map(t => `<button role="tab" data-tab="${t}" aria-selected="${t === this.tab}" class="${t === this.tab ? "on" : ""}">${names[t]}</button>`).join("");
    const body = this.host.querySelector<HTMLElement>(".tables .body")!;
    const { machine } = this.state;
    if (!tabs.length) body.innerHTML = `<p class="hint">Active un cache ou la mémoire virtuelle dans le panneau de gauche.</p>`;
    else if (this.tab === "compare") body.innerHTML = this.compare();
    else if (this.tab === "tlb") body.innerHTML = this.tlb();
    else if (this.tab === "frames") body.innerHTML = this.frames();
    else body.innerHTML = this.cache(machine[this.tab]!, this.tab);
    body.querySelector(".now")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  private cache(cache: Cache, which: "data" | "instruction"): string {
    const e = this.state.machine.last;
    const current = e?.cache && (e.access.kind === "I") === (which === "instruction") ? e.cache : null;
    const { config } = cache, dirty = config.write === "back" && which === "data";
    const columns = dirty ? 4 : 3;
    const head = `<tr><th rowspan="2">ens.</th>${cache.lines[0]!.map((_, w) => `<th colspan="${columns}" class="way">voie ${w}</th>`).join("")}</tr>
      <tr>${cache.lines[0]!.map(() => `<th class="way">V</th>${dirty ? "<th>D</th>" : ""}<th>étiquette</th><th>adresses</th>`).join("")}</tr>`;
    const shown = range(config.sets, current?.set ?? 0);
    const rows = shown.map(s => {
      const cells = cache.lines[s]!.map((l, w) => {
        const now = current && current.set === s && current.way === w ? ` now ${current.hit ? "ok" : "bad"}` : "";
        const content = l.valid ? [`<code>${hex(l.tag)}</code>`, `<code>${addr(l.base)} … ${(l.base + config.lineBytes - 1).toString(16).slice(-2).padStart(2, "0")}</code>`] : ["", ""];
        return `<td class="way${now}">${l.valid ? 1 : 0}</td>${dirty ? `<td class="${now}">${l.valid ? Number(l.dirty) : ""}</td>` : ""}<td class="${now}">${content[0]}</td><td class="range${now}">${content[1]}</td>`;
      });
      return `<tr class="${current?.set === s ? "set" : ""}"><th>${s}</th>${cells.join("")}</tr>`;
    });
    const note = config.sets > shown.length ? `<p class="hint">Ensembles ${shown[0]} à ${shown.at(-1)} sur ${config.sets}.</p>` : "";
    return `${note}<table class="content"><thead>${head}</thead><tbody>${rows.join("")}</tbody></table>`;
  }

  private tlb(): string {
    const memory = this.state.machine.memory!, t = this.state.machine.last?.translation;
    const rows = memory.tlb.flatMap((set, s) => set.map((entry, w) => {
      const now = t && t.tlbSet === s && t.tlbWay === w ? ` class="now ${t.tlbHit ? "ok" : "bad"}"` : "";
      return `<tr${now}><th>${memory.tlb.length > 1 ? `${s} / ${w}` : w}</th><td>${Number(entry.valid)}</td><td>${entry.valid ? `<code>${hex(entry.vpn)}</code>` : ""}</td><td>${entry.valid ? entry.frame : ""}</td></tr>`;
    }));
    return `<table class="content narrow"><thead><tr><th>${memory.tlb.length > 1 ? "ens. / voie" : "entrée"}</th><th>V</th><th>page virtuelle</th><th>case</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }

  private frames(): string {
    const memory = this.state.machine.memory!, t = this.state.machine.last?.translation;
    const clock = memory.config.pageReplacement === "clock";
    const shown = range(memory.frames.length, t?.frame ?? 0);
    const rows = shown.map(i => {
      const f = memory.frames[i]!, now = t?.frame === i ? ` class="now ${t.pageFault ? "bad" : "ok"}"` : "";
      const used = f.vpn !== null;
      return `<tr${now}><th>${i}</th><td>${used ? `<code>${hex(f.vpn!)}</code>` : "libre"}</td><td>${used ? `<code>${addr(f.vpn! * memory.config.pageBytes)}</code>` : ""}</td><td>${used ? Number(f.dirty) : ""}</td>${clock ? `<td>${used ? Number(f.referenced) : ""}</td>` : ""}</tr>`;
    });
    return `<table class="content narrow"><thead><tr><th>case</th><th>page virtuelle</th><th>à partir de</th><th>modifiée</th>${clock ? "<th>référencée</th>" : ""}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }

  private compare(): string {
    const d = this.state.doc;
    if (!d[this.target]) this.target = d.data ? "data" : "instruction";
    this.compared ??= sweep(d, this.state.trace, this.target, this.parameter);
    const option = (value: string, label: string, selected: string) => `<option value="${value}"${value === selected ? " selected" : ""}>${label}</option>`;
    const worst = Math.max(...this.compared.map(r => r.rate), 0);
    const rows = this.compared.map((r, i) => `<tr class="${r.current ? "set" : ""}"><th>${esc(r.label)}${r.current ? " <small>(actuel)</small>" : ""}</th>
      <td class="num">${number(r.misses)} / ${number(r.accesses)}</td><td class="num">${percent(r.misses, r.accesses)}</td>
      <td class="bar"><i style="width:${worst ? 100 * r.rate / worst : 0}%"></i></td><td class="num">${number(r.cycles)}</td>
      <td>${r.current ? "" : `<button data-apply="${i}">Choisir</button>`}</td></tr>`);
    return `<div class="compare-head">
        <label>Cache<select name="target">${d.data ? option("data", "de données", this.target) : ""}${d.instruction ? option("instruction", "d'instructions", this.target) : ""}</select></label>
        <label>Faire varier<select name="parameter">${option("ways", "l'associativité (capacité constante)", this.parameter)}${option("line", "la taille de ligne (capacité constante)", this.parameter)}${option("size", "la capacité (nombre d'ensembles)", this.parameter)}${option("replacement", "le remplacement", this.parameter)}</select></label>
      </div>
      <table class="content compare"><thead><tr><th>configuration</th><th class="num">défauts</th><th class="num">taux</th><th></th><th class="num">cycles</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table>
      <p class="hint">Toute la trace est rejouée pour chaque ligne.</p>`;
  }
}
