import type { SpecObject } from "../../core/model/types.ts";
import type { VModule } from "../../core/verilog/parse.ts";
import { diffSummary, isInSync, sourceOf, type PortDiff } from "../../core/verilog/import.ts";
import { closePopover, popover } from "../dialogs/pageSetup.ts";

/**
 * Pont Verilog dans l'interface (jalon J13) : fenêtre d'import (module, éléments à créer) et section « Source
 * Verilog » du panneau d'un bloc lié (état de synchronisation, mise à jour, déliaison).
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

import type { ImportChoice } from "../../core/verilog/import.ts";
export type VerilogChoice = ImportChoice;

export function openVerilogDialog(anchor: HTMLElement, file: string, modules: VModule[], submit: (c: VerilogChoice) => void): void {
  const el = popover(anchor, "verilogdlg");
  let k = 0;
  const c = { block: true, io: true, params: true, fsm: true };
  const draw = () => {
    const m = modules[k]!, pub = m.params.filter(p => !p.local && !m.fsms.some(f => f.states.includes(p.name)));
    const chk = (key: keyof typeof c, label: string, n: number | null, hint: string) =>
      `<label class="pp-chk2${n === 0 ? " off" : ""}" title="${esc(hint)}"><input type="checkbox" data-v="${key}"${c[key] && n !== 0 ? " checked" : ""}${n === 0 ? " disabled" : ""}> ${label}${n ? ` <i>(${n})</i>` : n === 0 ? " <i>(aucun)</i>" : ""}</label>`;
    el.innerHTML = `<h6>Importer du Verilog</h6>
      <p class="cd-sub"><code>${esc(file)}</code> · ${modules.length} module${modules.length > 1 ? "s" : ""}</p>
      ${modules.length > 1 ? `<div class="cd-row"><span>Module</span><select data-m>${modules.map((x, i) => `<option value="${i}"${i === k ? " selected" : ""}>${esc(x.name)} (ligne ${x.line})</option>`).join("")}</select></div>` : ""}
      ${chk("block", "Bloc", m.ports.length, "Vrais ports et largeurs ; lié au fichier : signalé quand le code change")}
      ${chk("io", "Tableau des entrées / sorties", m.ports.length, "Signal, sens, largeur, description (commentaire de fin de ligne)")}
      ${chk("params", "Tableau des paramètres", pub.length, "Paramètres du module (hors localparam et codes d'états)")}
      ${chk("fsm", "Machine à états", m.fsms.length, "États du case, transitions et conditions, état de reset initial")}
      <div class="actions"><button data-go="cancel">Annuler</button><button class="p" data-go="ok">Insérer</button></div>`;
  };
  draw();
  el.addEventListener("change", e => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.matches("[data-m]")) { k = Number(t.value); draw(); return; }
    const key = (t as HTMLInputElement).dataset.v as keyof typeof c | undefined;
    if (key) c[key] = (t as HTMLInputElement).checked;
  });
  el.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.dataset.go === "cancel") { closePopover(); return; }
    if (b.dataset.go === "ok") {
      const m = modules[k]!;
      closePopover();
      submit({ module: m, block: c.block && m.ports.length > 0, io: c.io && m.ports.length > 0, params: c.params, fsm: c.fsm && m.fsms.length > 0 });
    }
  });
}

/** État d'un bloc lié : différences avec son module, ou raison de ne pas pouvoir comparer. */
export type SourceStatus = { kind: "ok"; diff: PortDiff } | { kind: "missing-file" } | { kind: "missing-module" } | { kind: "pending" };

export function verilogSection(o: SpecObject | null, status: SourceStatus | undefined, dis: string): string {
  const src = o ? sourceOf(o) : undefined;
  if (!o || !src) return "";
  const st = status ?? { kind: "pending" };
  const label = st.kind === "pending" ? "lecture…" : st.kind === "missing-file" ? "fichier introuvable" : st.kind === "missing-module" ? "module introuvable" : diffSummary(st.diff);
  const ok = st.kind === "ok" && isInSync(st.diff);
  let details = "";
  if (st.kind === "ok" && !ok) {
    const d = st.diff;
    details = `<ul class="vl-diff">${[
      ...d.added.map(p => `<li class="add">+ <code>${esc(p.name)}</code> ${p.dir === "in" ? "entrée" : p.dir === "out" ? "sortie" : "bidir."}${p.width > 1 ? `, ${p.width} bits` : ""}</li>`),
      ...d.removed.map(p => `<li class="del">− <code>${esc(p.name)}</code> (ses fils seront libérés)</li>`),
      ...d.changed.map(c => `<li class="chg">~ <code>${esc(c.port.name)}</code> : ${esc(c.what)}</li>`)
    ].join("")}</ul>`;
  }
  return `<section><h5>Source Verilog <span class="${ok ? "vl-ok" : "vl-warn"}">${esc(label)}</span></h5>
    <p class="pp-desc"><code>${esc(src.file)}</code> · module <code>${esc(src.module)}</code></p>
    ${details}
    <div class="pp-row">
      ${st.kind === "ok" && !ok ? `<button data-vsync class="pp-add p"${dis}>Mettre à jour les ports</button>` : ""}
      <button data-vunlink class="pp-add"${dis} title="Le bloc garde ses ports mais n'est plus comparé au fichier">Délier</button>
    </div>
  </section>`;
}
