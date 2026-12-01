/** Panneau de gauche : d'où viennent les accès, et la machine qui les reçoit. */

import { addressBits, capacity, type CacheConfig } from "../core/cache.ts";
import { DEFAULT_CACHE, DEFAULT_MEMORY } from "../core/document.ts";
import { bytes } from "../core/system.ts";
import { virtualBits, type VmConfig } from "../core/vm.ts";
import { esc } from "./format.ts";
import type { State } from "./state.ts";

type Option = [value: string | number, label: string];

const powers = (from: number, to: number): number[] => {
  const out: number[] = [];
  for (let n = from; n <= to; n *= 2) out.push(n);
  return out;
};
const select = (name: string, label: string, value: string | number, options: Option[]): string => {
  // Une valeur lue dans le fichier reste proposée même si la liste ne la prévoit pas.
  const all = options.some(o => o[0] === value) ? options : [...options, [value, String(value)] as Option];
  return `<label>${label}<select name="${name}">${all.map(([v, l]) => `<option value="${v}"${v === value ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
};
const numbers = (list: number[], label: (n: number) => string = String): Option[] => list.map(n => [n, label(n)]);

const REPLACEMENT: Option[] = [["lru", "LRU"], ["fifo", "FIFO"], ["random", "Aléatoire"]];

function cacheSection(key: "data" | "instruction", title: string, c: CacheConfig | null): string {
  let body = "";
  if (c) {
    const bits = addressBits(c);
    body = `<div class="row2">${select("sets", "Ensembles", c.sets, numbers(powers(1, 1024)))}${select("ways", "Voies", c.ways, numbers([1, 2, 3, 4, 8, 16, 32, 64]))}</div>
      <div class="row2">${select("lineBytes", "Ligne", c.lineBytes, numbers(powers(4, 128), n => `${n} octets`))}${select("replacement", "Remplacement", c.replacement, REPLACEMENT)}</div>
      ${key === "data" ? `${select("write", "Écriture", c.write, [["through", "Immédiate (write-through)"], ["back", "Différée (write-back)"]])}
      <label class="check"><input type="checkbox" name="allocate"${c.allocate ? " checked" : ""}> Allocation sur défaut d'écriture</label>` : ""}
      <p class="summary"><b>${bytes(capacity(c))}</b> · adresse : <i class="f-tag">étiquette ${bits.tag}</i> <i class="f-set">index ${bits.set}</i> <i class="f-off">dépl. ${bits.offset}</i></p>`;
  }
  return `<section data-part="${key}"><label class="title"><input type="checkbox" name="enabled"${c ? " checked" : ""}> ${title}</label>${body}</section>`;
}

function memorySection(m: VmConfig | null): string {
  let body = "";
  if (m) {
    const bits = virtualBits(m);
    body = `<div class="row2">${select("pageBytes", "Page", m.pageBytes, numbers(powers(256, 65536), bytes))}${select("levels", "Table des pages", m.levels, [[1, "1 niveau"], [2, "2 niveaux"]])}</div>
      <div class="row2">${select("tlbEntries", "Entrées TLB", m.tlbEntries, numbers(powers(1, 64)))}${select("tlbWays", "Voies TLB", m.tlbWays, numbers(powers(1, 64)))}</div>
      <div class="row2">${select("tlbReplacement", "Rempl. TLB", m.tlbReplacement, REPLACEMENT)}<label>Cases physiques<input type="number" name="frames" min="1" max="4096" value="${m.frames}"></label></div>
      ${select("pageReplacement", "Remplacement des pages", m.pageReplacement, [["lru", "LRU"], ["fifo", "FIFO"], ["clock", "Horloge (NRU, seconde chance)"]])}
      <p class="summary">adresse virtuelle : ${bits.indexes.map((n, i) => `<i class="f-tag">index ${bits.indexes.length > 1 ? i + 1 : ""} : ${n}</i>`).join(" ")} <i class="f-off">dépl. ${bits.offset}</i></p>`;
  }
  return `<section data-part="memory"><label class="title"><input type="checkbox" name="enabled"${m ? " checked" : ""}> Mémoire virtuelle</label>${body}</section>`;
}

export class Form {
  private host: HTMLElement;
  private state: State;
  /** Dernier réglage de ce qu'on décoche, pour le retrouver en recochant. */
  private kept: { data: CacheConfig; instruction: CacheConfig; memory: VmConfig };

  constructor(host: HTMLElement, state: State, actions: { importProgram: () => void }) {
    this.host = host;
    this.state = state;
    const d = state.doc;
    this.kept = { data: d.data ?? { ...DEFAULT_CACHE }, instruction: d.instruction ?? { ...DEFAULT_CACHE, write: "through" }, memory: d.memory ?? { ...DEFAULT_MEMORY } };
    host.addEventListener("change", e => this.change(e.target as HTMLInputElement));
    host.addEventListener("click", e => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("button");
      if (t?.dataset.source) this.state.setSource({ source: t.dataset.source as "program" | "list" });
      else if (t?.dataset.import !== undefined) actions.importProgram();
    });
    this.render();
  }

  render(): void {
    const d = this.state.doc;
    if (d.data) this.kept.data = d.data;
    if (d.instruction) this.kept.instruction = d.instruction;
    if (d.memory) this.kept.memory = d.memory;
    const focused = this.host.contains(document.activeElement) ? document.activeElement as HTMLInputElement : null;
    const where = focused && `[data-part="${focused.closest<HTMLElement>("[data-part]")?.dataset.part}"] [name="${focused.name}"]`;
    const program = d.source === "program";
    this.host.innerHTML = `
      <section data-part="source"><h3>Accès à rejouer</h3>
        <div class="seg"><button data-source="program" class="${program ? "on" : ""}">Programme</button><button data-source="list" class="${program ? "" : "on"}">Adresses</button></div>
        ${program ? `<button class="wide" data-import>Importer un .asm…</button>
          <label class="check"><input type="checkbox" name="delaySlot"${d.delaySlot ? " checked" : ""}> Delay slot</label>
          <label>Saisies du programme (une par ligne)<textarea name="inputs" rows="2" spellcheck="false">${esc(d.inputs)}</textarea></label>`
        : `<p class="hint">Écris les accès dans l'onglet « Source », à droite.</p>`}
      </section>
      ${cacheSection("data", "Cache de données", d.data)}
      ${cacheSection("instruction", "Cache d'instructions", d.instruction)}
      ${memorySection(d.memory)}
      <section data-part="penalties"><h3>Pénalités (cycles)</h3>
        <div class="row2"><label>Défaut de cache<input type="number" name="cache" min="0" max="10000" value="${d.penalties.cache}"></label>
        <label>Défaut de TLB<input type="number" name="tlb" min="0" max="10000" value="${d.penalties.tlb}"></label></div>
      </section>`;
    if (where) this.host.querySelector<HTMLElement>(where)?.focus();
  }

  private change(input: HTMLInputElement): void {
    const part = input.closest<HTMLElement>("[data-part]")?.dataset.part;
    const { name } = input;
    if (!part || !name) return;
    const state = this.state, d = state.doc;
    if (part === "source") { state.setSource({ [name]: name === "delaySlot" ? input.checked : input.value }); return; }
    let errors: string[] = [];
    if (part === "penalties") {
      const v = Math.max(0, Math.min(10000, Math.round(Number(input.value) || 0)));
      errors = state.setConfig({ penalties: { ...d.penalties, [name]: v } });
    } else {
      const key = part as "data" | "instruction" | "memory";
      if (name === "enabled") errors = state.setConfig({ [key]: input.checked ? this.kept[key] : null });
      else {
        const current = d[key]!;
        const old = (current as unknown as Record<string, unknown>)[name];
        const value = typeof old === "boolean" ? input.checked : typeof old === "number" ? Number(input.value) : input.value;
        const next = { ...current, [name]: value } as CacheConfig & VmConfig;
        // La TLB reste cohérente quand on change son nombre d'entrées.
        if (name === "tlbEntries") next.tlbWays = d.memory!.tlbWays === d.memory!.tlbEntries ? next.tlbEntries : Math.min(next.tlbWays, next.tlbEntries);
        errors = state.setConfig({ [key]: next });
      }
    }
    // Réglage refusé : le formulaire revient à l'état réel.
    const message = this.host.querySelector(".errors");
    message?.remove();
    if (errors.length) {
      this.render();
      this.host.querySelector(`[data-part="${part}"]`)?.insertAdjacentHTML("beforeend", `<div class="errors">${errors.map(e => `<div>${esc(e)}</div>`).join("")}</div>`);
    }
  }
}
