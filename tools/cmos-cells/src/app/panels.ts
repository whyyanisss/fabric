import { ParamError } from "../core/cell.ts";
import { expression, MAX_INPUTS, tableText, type Bit, type Expression, type Net } from "../core/logic.ts";
import { cellName, minTransistorW, validateParams } from "../core/params.ts";
import { terminals, type PinKind } from "../core/schematic.ts";
import { LAYER_STYLE } from "../core/svg.ts";
import { CELL_TYPES, LAYERS, type CellParams, type CellType, type Layer } from "../core/types.ts";
import { ui } from "../../../../sdk/index.ts";
import { CONDUCTORS, type LayoutView } from "./layoutView.ts";
import { LEVEL_COLOR, type SchematicView, type SchTool } from "./schematicView.ts";
import type { Store } from "./store.ts";

/** Panneau gauche (cellule, composants ou couches) et panneau droit (forme, ERC / DRC / LVS, netlist, rapport). */

const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export const SCH_TOOLS: [SchTool, string, string][] = [
  ["nmos", "Transistor NMOS", "N"], ["pmos", "Transistor PMOS", "P"], ["vdd", "VDD", "D"], ["gnd", "GND", "G"],
  ["input", "Entrée", "I"], ["output", "Sortie", "O"], ["label", "Nom de nœud", "T"]
];

/** Ne réécrit un bloc que s'il change : un champ en cours de saisie garde son curseur. */
function fill(el: HTMLElement, html: string): void {
  if (el.dataset.html === html) return;
  el.dataset.html = html;
  el.innerHTML = html;
}

/* ---------- Panneau gauche ---------- */

export class LeftPanel {
  private readonly el: HTMLElement;
  private readonly store: Store;
  private readonly sch: SchematicView;
  private readonly lay: LayoutView;
  private draft: CellParams | null = null;
  private shownTemplate = "";

  constructor(el: HTMLElement, store: Store, sch: SchematicView, lay: LayoutView) {
    this.el = el;
    this.store = store;
    this.sch = sch;
    this.lay = lay;
    el.innerHTML = `
      <section data-s="cell"><h3>Cellule</h3>
        <label>Nom du sous-circuit<input name="name" type="text" spellcheck="false"></label>
        <div class="row2"><label>Bulk NMOS<input name="bulkN" type="text" spellcheck="false"></label>
        <label>Bulk PMOS<input name="bulkP" type="text" spellcheck="false"></label></div></section>
      <section data-s="parts" data-mode="schematic"><h3>Composants</h3><div class="parts">${SCH_TOOLS.map(([t, label, key]) => `<button data-sch="${t}"><span>${label}</span><kbd>${key}</kbd></button>`).join("")}</div></section>
      <section data-s="template" data-mode="schematic"></section>
      <section data-s="place" data-mode="layout"></section>
      <section data-s="layers" data-mode="layout"></section>
      <section data-s="rules" data-mode="layout"></section>`;
    el.addEventListener("change", e => this.change(e.target as HTMLInputElement));
    el.addEventListener("input", e => { if ((e.target as Element).closest("[data-s=template]")) this.readTemplate(false); });
    el.addEventListener("click", e => {
      const t = e.target as HTMLElement;
      const part = t.closest<HTMLElement>("[data-sch]")?.dataset.sch as SchTool | undefined;
      if (part) this.sch.setTool(part);
      const eye = t.closest<HTMLElement>("[data-eye]")?.dataset.eye as Layer | undefined;
      if (eye) { if (store.hidden.has(eye)) store.hidden.delete(eye); else store.hidden.add(eye); store.changed(); return; }
      const l = t.closest<HTMLElement>("[data-layer]")?.dataset.layer as Layer | undefined;
      if (l) { store.activeLayer = l; store.changed(); }
    });
  }

  private change(i: HTMLInputElement): void {
    const section = i.closest<HTMLElement>("[data-s]")?.dataset.s;
    if (section === "cell") {
      const v = i.value.trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) { ui.toast(`« ${v} » : identifiant SPICE attendu (lettre ou _, puis lettres, chiffres, _).`, { kind: "warn" }); this.render(true); return; }
      this.store.setCell({ [i.name]: v });
    } else if (section === "template") this.readTemplate(true);
    else if (i.name === "guides") { this.store.guides = i.checked; this.store.changed(); }
    else if (i.name === "width") this.lay.setWidth(Number(i.value));
  }

  private readTemplate(commit: boolean): void {
    const box = $("[data-s=template]", this.el);
    const v = (n: string) => box.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${n}"]`);
    if (!v("type") || !this.store.cell.template) return;
    const num = (n: string) => (v(n)!.value === "" ? NaN : Number(v(n)!.value));
    this.draft = {
      type: v("type")!.value as CellType, inputs: Number(v("inputs")!.value), wn: num("wn"), wp: num("wp"), l: num("l"),
      seriesCompensation: (v("seriesCompensation") as HTMLInputElement).checked,
      // Un nom resté par défaut suit le type ; un nom choisi est gardé.
      name: this.store.cell.template.name, bulkN: this.store.cell.bulkN, bulkP: this.store.cell.bulkP
    };
    const errors = validateParams(this.draft, this.store.cell.rules);
    const out = $(".errors", box);
    out.hidden = !errors.length;
    out.innerHTML = errors.map(e => `<div>${esc(e)}</div>`).join("");
    $("[data-n]", box).hidden = !(this.draft.type === "NAND" || this.draft.type === "NOR");
    if (commit && !errors.length && JSON.stringify(this.draft) !== JSON.stringify(this.store.cell.template)) void this.apply(this.draft);
  }

  /** Régénère le modèle ; confirmation si un layout retouché serait perdu. */
  async apply(p: CellParams): Promise<void> {
    if (this.store.cell.edited) {
      const r = await ui.choose({
        title: "Remplacer le layout ?",
        message: "Le layout a été retouché à la main. Appliquer ces paramètres le remplace (Ctrl+Z pour revenir).",
        buttons: [{ id: "cancel", label: "Annuler" }, { id: "go", label: "Remplacer", primary: true, danger: true }]
      });
      if (r !== "go") { this.shownTemplate = ""; this.render(); return; }
    }
    try { this.store.regenerate(p); }
    catch (e) {
      if (e instanceof ParamError) ui.toast(`Paramètres refusés :\n${e.errors.join("\n")}`, { kind: "error" });
      else throw e;
    }
  }

  render(force = false): void {
    const { cell, mode } = this.store;
    for (const s of this.el.querySelectorAll<HTMLElement>("[data-mode]")) s.hidden = s.dataset.mode !== mode;
    for (const k of ["name", "bulkN", "bulkP"] as const) {
      const i = $<HTMLInputElement>(`[name="${k}"]`, this.el);
      if (force || document.activeElement !== i) i.value = cell[k];
    }
    for (const b of this.el.querySelectorAll<HTMLElement>("[data-sch]")) b.setAttribute("aria-pressed", String(b.dataset.sch === this.sch.tool));
    this.template();
    if (mode !== "layout") return;
    const place = cell.layout.shapes.length ? "Replacer depuis le schéma" : "Placer depuis le schéma";
    fill($("[data-s=place]", this.el), `<h3>Layout</h3>
      <button class="p wide" data-a="place">${place}</button>
      <button class="wide" data-a="auto" title="Place les transistors et trace toutes les liaisons (métal 1, métal 2, vias)">Auto layout</button>
      ${cell.template ? `<button class="wide" data-a="routed">Layout routé du modèle</button>` : ""}
      <label class="check"><input type="checkbox" name="guides"${this.store.guides ? " checked" : ""}> Fils guides (liaisons manquantes)</label>`);
    const count = (l: Layer) => cell.layout.shapes.filter(s => s.layer === l).length;
    fill($("[data-s=layers]", this.el), `<h3>Couches</h3>${LAYERS.map(l => {
      const st = LAYER_STYLE[l];
      return `<div class="layer${this.store.activeLayer === l ? " active" : ""}" data-layer="${l}" title="Clic : couche des fils et rectangles dessinés">
        <i style="background:${st.fill};border-color:${st.stroke}"></i><span>${st.label}</span><small>${count(l)}</small>
        <button class="eye" data-eye="${l}" title="Afficher / masquer">${this.store.hidden.has(l) ? "○" : "●"}</button></div>`;
    }).join("")}
      ${CONDUCTORS.includes(this.store.activeLayer) ? `<label class="inline">Largeur du fil (λ)<input name="width" type="number" min="${cell.rules.layers[this.store.activeLayer].width}" step="1" value="${this.lay.width()}"></label>` : ""}`);
    fill($("[data-s=rules]", this.el), `<h3>Règles</h3><p class="hint">${esc(cell.rules.name)} — λ = ${cell.rules.lambda_um} µm</p><button class="wide" data-a="rules">Charger des règles…</button>`);
  }

  private template(): void {
    const box = $("[data-s=template]", this.el), t = this.store.cell.template, rules = this.store.cell.rules;
    const key = t ? JSON.stringify([t, rules.name]) : "none";
    if (key === this.shownTemplate) return;
    this.shownTemplate = key;
    this.draft = null;
    if (!t) { box.innerHTML = ""; return; }
    const num = (name: "wn" | "wp" | "l", label: string, min: number) => `<label><span>${label}</span><input name="${name}" type="number" step="1" min="${min}" value="${t[name]}"></label>`;
    box.innerHTML = `<h3>Modèle</h3>
      <label>Type<select name="type">${CELL_TYPES.map(x => `<option${x === t.type ? " selected" : ""}>${x}</option>`).join("")}</select></label>
      <label data-n${t.type === "NAND" || t.type === "NOR" ? "" : " hidden"}>Entrées N<select name="inputs">${[2, 3, 4].map(n => `<option${n === t.inputs ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <div class="row2">${num("wn", "W<sub>n</sub> (λ)", minTransistorW(rules))}${num("wp", "W<sub>p</sub> (λ)", minTransistorW(rules))}</div>
      ${num("l", "L (λ)", rules.transistor.minL)}
      <label class="check"><input name="seriesCompensation" type="checkbox"${t.seriesCompensation ? " checked" : ""}> Compensation série (W × N dans les piles)</label>
      <div class="errors" hidden></div>
      <p class="hint">Cellule ${esc(cellName(t))} : modifier le schéma à la main la détache du modèle.</p>`;
  }
}

/* ---------- Panneau droit ---------- */

type Tab = "props" | "logic" | "erc" | "drc" | "lvs" | "netlist" | "report";
const TABS: Record<Store["mode"], [Tab, string][]> = {
  schematic: [["props", "Forme"], ["logic", "Logique"], ["erc", "ERC"], ["netlist", "Netlist"], ["report", "Rapport"]],
  layout: [["props", "Forme"], ["drc", "DRC"], ["lvs", "LVS"], ["netlist", "Netlist"], ["report", "Rapport"]]
};

export class SidePanel {
  private tab: Record<Store["mode"], Tab> = { schematic: "props", layout: "props" };
  private readonly el: HTMLElement;
  private readonly store: Store;

  constructor(el: HTMLElement, store: Store, sch: SchematicView) {
    this.el = el;
    this.store = store;
    el.innerHTML = `<nav class="tabs"></nav><div class="body"></div>`;
    el.addEventListener("click", e => {
      const t = e.target as HTMLElement;
      const tab = t.closest<HTMLElement>("[data-tab]")?.dataset.tab as Tab | undefined;
      if (tab) { this.tab[store.mode] = tab; store.probing = this.tab.schematic === "logic"; store.changed(); return; }
      const input = t.closest<HTMLElement>("[data-in]")?.dataset.in;
      if (input !== undefined) { store.setInputs({ [input]: store.inputs[input] ? 0 : 1 }); return; }
      const line = t.closest<HTMLElement>("[data-row]")?.dataset.row, table = store.simulation.table;
      if (line !== undefined && table) { store.setInputs(Object.fromEntries(table.inputs.map((n, i) => [n, table.rows[Number(line)]!.inputs[i]!]))); return; }
      const row = t.closest<HTMLElement>("[data-shapes],[data-items]");
      if (row?.dataset.shapes !== undefined) { store.selection = new Set(row.dataset.shapes.split(" ").filter(Boolean)); store.changed(); return; }
      if (row?.dataset.items !== undefined) { store.picked = new Set(row.dataset.items.split(" ").filter(Boolean)); store.changed(); return; }
      switch (t.closest<HTMLElement>("[data-p]")?.dataset.p) {
        case "copy": void navigator.clipboard.writeText(this.tab[store.mode] === "netlist" ? store.analysis.netlist : store.analysis.report.text).then(() => ui.toast("Copié.", { kind: "ok", ms: 1500 })); break;
        case "table": if (store.simulation.table) void navigator.clipboard.writeText(tableText(store.simulation.table)).then(() => ui.toast("Table copiée : à coller dans un tableau.", { kind: "ok", ms: 2000 })); break;
        case "delete": if (store.mode === "layout") store.deleteShapes(); else sch.remove(); break;
        case "rotate": sch.orient("rotate"); break;
        case "mirror": sch.orient("mirror"); break;
      }
    });
    el.addEventListener("change", e => this.change(e.target as HTMLInputElement | HTMLSelectElement));
  }

  private change(i: HTMLInputElement | HTMLSelectElement): void {
    const k = i.name;
    if (this.store.mode === "layout") {
      const sel = this.store.selected[0];
      if (!sel) return;
      if (k === "layer") { this.store.editLayout(sh => { sh.find(s => s.id === sel.id)!.layer = i.value as Layer; }); return; }
      const v = Math.round(Number(i.value)), key = k as "x" | "y" | "w" | "h";
      if (!Number.isFinite(v) || ((key === "w" || key === "h") && v < 1)) { this.render(true); return; }
      this.store.editLayout(sh => { sh.find(s => s.id === sel.id)![key] = v; });
      return;
    }
    const id = [...this.store.picked][0];
    this.store.editSchematic(s => {
      const d = s.devices.find(x => x.id === id), p = s.pins.find(x => x.id === id);
      if (d && k === "name") d.name = i.value.trim() || d.name;
      if (d && k === "kind") d.kind = i.value as "nmos" | "pmos";
      if (d && (k === "w" || k === "l")) { const v = Number(i.value); if (Number.isInteger(v) && v > 0) d[k] = v; }
      if (p && k === "name") p.name = i.value.trim() || p.name;
      if (p && k === "kind") p.kind = i.value as PinKind;
      return s;
    });
    this.render(true);
  }

  render(force = false): void {
    const { mode, analysis: a } = this.store;
    const tab = this.tab[mode];
    const erc = a.circuit.erc.length;
    const badge = (t: Tab) => {
      const n = t === "erc" ? erc : t === "drc" ? a.drc.length : t === "lvs" ? (a.lvs.match ? 0 : a.lvs.issues.length) : -1;
      return n < 0 ? "" : n ? ` <b class="bad">${n}</b>` : ` <b class="ok">✓</b>`;
    };
    fill($(".tabs", this.el), TABS[mode].map(([id, label]) => `<button data-tab="${id}" class="${id === tab ? "on" : ""}">${label}${badge(id)}</button>`).join(""));
    const body = $(".body", this.el);
    if (force) delete body.dataset.html;
    if (tab === "props") fill(body, mode === "layout" ? this.shapeProps() : this.itemProps());
    else if (tab === "logic") fill(body, this.logic());
    else if (tab === "erc") fill(body, erc ? this.list(a.circuit.erc.map(e => ({ title: e.level === "error" ? "Erreur" : "Attention", text: e.message, attr: `data-items="${e.items.join(" ")}"` })), "Clic : sélectionne les éléments en cause.") : this.ok("Aucune erreur électrique", "Bornes reliées, noms cohérents."));
    else if (tab === "drc") fill(body, a.drc.length ? this.list(a.drc.map(e => ({ title: e.rule === "width" ? "Largeur" : "Espacement", text: e.message, attr: `data-shapes="${e.shapes.join(" ")}"` })), "Clic : sélectionne les formes en cause.") : this.ok("Aucune erreur DRC", "Largeur et espacement minimaux vérifiés sur toutes les couches."));
    else if (tab === "lvs") fill(body, a.lvs.match ? this.ok("Le layout correspond au schéma", "Mêmes transistors, mêmes dimensions, mêmes liaisons. Les prises de substrat ne sont pas vérifiées.") : this.list(a.lvs.issues.map(i => ({ title: LVS_TITLE[i.kind], text: i.message, attr: `data-shapes="${i.shapes.join(" ")}"` })), "Clic : montre les formes concernées."));
    else fill(body, `<div class="out-head"><button data-p="copy">Copier</button></div><pre>${esc(tab === "netlist" ? a.netlist : a.report.text)}</pre>`);
  }

  /** Simulation logique : valeurs des entrées, expression et table de vérité. */
  private logic(): string {
    const { circuit: c } = this.store.analysis, { table, state } = this.store.simulation;
    if (!c.transistors.length || !state) return `<p class="hint">Dessine une cellule (ou pars d'un modèle) : sa fonction logique et sa table de vérité apparaissent ici.</p>`;
    if (!c.inputs.length || !c.outputs.length) return `<p class="hint">Il faut au moins une entrée (I) et une sortie (O) pour en tirer une table.</p>`;
    const now = this.store.inputs;
    const level = (n: Net | undefined) => (n ? `<b class="lv" style="--lv:${LEVEL_COLOR[n.level]}"${n.weak ? ` title="Niveau dégradé : ${n.level ? "un 1 passé par un NMOS (VDD − Vt)" : "un 0 passé par un PMOS (Vt)"}"` : ""}>${n.level}${n.weak ? "~" : ""}</b>` : "—");
    const formulas = table ? c.outputs.flatMap((name, k) => {
      const e = expression(table, k);
      return e ? [`<p class="formula"><b>${esc(name)}</b> = ${formula(e)}${e.gate ? ` <small>${e.gate}</small>` : ""}</p>`] : [];
    }).join("") : "";
    const current = table?.rows.findIndex(r => r.inputs.every((b, i) => b === now[table.inputs[i]!])) ?? -1;
    const all = table?.rows.flatMap(r => r.outputs) ?? [];
    const notes = [
      state.fight ? `<p class="errors">Court-circuit : avec ces entrées, un chemin conducteur relie un 1 et un 0.</p>` : "",
      all.some(n => n.level === "Z") ? "Z : la sortie n'est reliée à rien (haute impédance)." : "",
      all.some(n => n.level === "X") ? "X : conflit, ou valeur qui dépend de l'état précédent (mémoire)." : "",
      all.some(n => n.weak) ? "~ : niveau dégradé (1 passé par un NMOS, 0 par un PMOS)." : ""
    ].filter(Boolean).map(n => (n.startsWith("<") ? n : `<p class="hint">${n}</p>`)).join("");
    return `<div class="bits">${c.inputs.map(n => `<button data-in="${esc(n)}" aria-pressed="${!!now[n]}" title="Changer la valeur"><span>${esc(n)}</span>${level(state.nets.get(n))}</button>`).join("")}</div>
      <div class="bits out">${c.outputs.map(n => `<span><span>${esc(n)}</span>${level(state.nets.get(n))}</span>`).join("")}</div>
      ${formulas}${notes}
      ${table ? `<table class="truth"><thead><tr>${[...table.inputs, ...table.outputs].map((n, i) => `<th${i === table.inputs.length ? ' class="first"' : ""}>${esc(n)}</th>`).join("")}</tr></thead><tbody>${table.rows.map((r, i) => `<tr data-row="${i}"${i === current ? ' class="cur"' : ""}>${r.inputs.map((b: Bit) => `<td>${b}</td>`).join("")}${r.outputs.map((o, k) => `<td${k ? "" : ' class="first"'}>${level(o)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <button data-p="table">Copier la table</button>` : `<p class="hint">Table non affichée au-delà de ${MAX_INPUTS} entrées.</p>`}
      <p class="hint">Clic sur une ligne, un bouton ou une entrée du schéma : changer les valeurs. Sur le schéma, 1 en rouge, 0 en bleu. W, L et délais ne comptent pas.</p>`;
  }

  private ok(title: string, detail: string): string { return `<p class="ok-big">✓ ${title}</p><p class="hint">${detail}</p>`; }

  private list(rows: { title: string; text: string; attr: string }[], hint: string): string {
    return `<p class="hint">${hint}</p><ul class="issues">${rows.map(r => `<li ${r.attr}><b>${r.title}</b> ${esc(r.text)}</li>`).join("")}</ul>`;
  }

  private keys(list: [string, string][]): string {
    return `<p class="hint">Rien de sélectionné.</p><dl class="keys">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
  }

  private itemProps(): string {
    const s = this.store.cell.schematic, ids = [...this.store.picked];
    if (!ids.length) return this.keys([["N P", "transistor NMOS / PMOS"], ["D G", "VDD / GND"], ["I O T", "entrée, sortie, nom de nœud"], ["Borne", "clic sur une borne puis une autre : le fil se trace seul"], ["W", "fil depuis n'importe où"], ["Retour", "retirer le dernier point du fil"], ["R X", "tourner, miroir"], ["Flèches", "déplacer d'un pas"], ["Suppr", "supprimer"], ["Ctrl+D", "dupliquer"], ["Ctrl+Z / Y", "annuler / rétablir"], ["F", "cadrer"]]);
    const actions = (turn: boolean) => `<div class="row2">${turn ? `<button data-p="rotate">Tourner (R)</button><button data-p="mirror">Miroir (X)</button>` : ""}</div><button data-p="delete">Supprimer</button>`;
    if (ids.length > 1) return `<p><b>${ids.length} éléments</b> sélectionnés.</p>${actions(s.devices.some(d => ids.includes(d.id)))}`;
    const d = s.devices.find(x => x.id === ids[0]), p = s.pins.find(x => x.id === ids[0]);
    if (d) {
      const c = this.store.analysis.circuit, t = terminals(d);
      return `<label>Nom<input name="name" type="text" value="${esc(d.name)}" spellcheck="false"></label>
        <label>Type<select name="kind"><option value="nmos"${d.kind === "nmos" ? " selected" : ""}>NMOS</option><option value="pmos"${d.kind === "pmos" ? " selected" : ""}>PMOS</option></select></label>
        <div class="row2"><label>W (λ)<input name="w" type="number" min="1" step="1" value="${d.w}"></label><label>L (λ)<input name="l" type="number" min="1" step="1" value="${d.l}"></label></div>
        <dl class="keys"><dt>Drain</dt><dd>${esc(c.netAt(t.d) ?? "—")}</dd><dt>Grille</dt><dd>${esc(c.netAt(t.g) ?? "—")}</dd><dt>Source</dt><dd>${esc(c.netAt(t.s) ?? "—")}</dd></dl>${actions(true)}`;
    }
    if (p) {
      const kinds: [PinKind, string][] = [["input", "Entrée"], ["output", "Sortie"], ["label", "Nom de nœud"], ["vdd", "VDD"], ["gnd", "GND"]];
      const supply = p.kind === "vdd" || p.kind === "gnd";
      return `<label>Genre<select name="kind">${kinds.map(([k, label]) => `<option value="${k}"${k === p.kind ? " selected" : ""}>${label}</option>`).join("")}</select></label>
        ${supply ? "" : `<label>Nom<input name="name" type="text" value="${esc(p.name)}" spellcheck="false"></label>`}${actions(false)}`;
    }
    const w = s.wires.find(x => x.id === ids[0]);
    const net = w ? this.store.analysis.circuit.netAt(w.points[0]!) : undefined;
    return `<p><b>Fil</b>${net ? ` <span class="net">nœud ${esc(net)}</span>` : ""}</p>${actions(false)}`;
  }

  private shapeProps(): string {
    const sel = this.store.selected;
    if (!sel.length) return this.keys([["V", "sélection (Alt : une seule forme)"], ["W", "fil sur la couche active (Maj : vertical d'abord)"], ["C", "contact métal 1 → poly / diffusion"], ["X", "via métal 1 ↔ métal 2"], ["R", "rectangle"], ["T", "étiquette de port"], ["Flèches", "décaler de 1 λ (Maj : 5 λ)"], ["Suppr", "supprimer"], ["Ctrl+D", "dupliquer"], ["Ctrl+Z / Y", "annuler / rétablir"], ["F", "cadrer"]]);
    if (sel.length > 1) {
      const device = this.store.cell.schematic.devices.find(d => sel.every(s => s.group === d.id));
      return `<p><b>${device ? `Transistor ${esc(device.name)}` : `${sel.length} formes`}</b>${device ? ` <span class="net">${device.w}/${device.l} λ</span>` : ""}</p><button data-p="delete">Supprimer</button>`;
    }
    const s = sel[0]!;
    const num = (k: "x" | "y" | "w" | "h", label: string) => `<label>${label}<input name="${k}" type="number" step="1" value="${s[k]}"></label>`;
    return `<p><b>${esc(s.id)}</b>${s.net ? ` <span class="net">prévu : ${esc(s.net)}</span>` : ""}</p>
      <label>Couche<select name="layer">${LAYERS.map(l => `<option value="${l}"${l === s.layer ? " selected" : ""}>${LAYER_STYLE[l].label}</option>`).join("")}</select></label>
      <div class="row2">${num("x", "x (λ)")}${num("y", "y (λ)")}</div>
      <div class="row2">${num("w", "largeur (λ)")}${num("h", "hauteur (λ)")}</div>
      <button data-p="delete">Supprimer</button>`;
  }
}

/** Expression avec des barres au-dessus des compléments. */
function formula(e: Expression): string {
  const sum = !e.terms.length ? "0" : e.terms.map(p => p.map(v => (v.not ? `<span class="bar">${esc(v.name)}</span>` : esc(v.name))).join("·") || "1").join(" + ");
  return e.not ? `<span class="bar">${sum}</span>` : sum;
}

const LVS_TITLE = { open: "À relier", short: "Court-circuit", device: "Transistor", port: "Port", fault: "Layout", structure: "Schéma" } as const;
