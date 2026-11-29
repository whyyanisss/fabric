import { ParamError } from "../core/cell.ts";
import { cellName, minTransistorW, validateParams } from "../core/params.ts";
import { LAYER_STYLE } from "../core/svg.ts";
import { CELL_TYPES, LAYERS, type CellParams, type CellType, type Layer } from "../core/types.ts";
import { ui } from "../../../../sdk/index.ts";
import type { Store } from "./store.ts";

/** Panneaux latéraux : paramètres (gauche), couches (gauche), propriétés / DRC / netlist / rapport (droite). */

const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/* ---------- Paramètres ---------- */

export class ParamsPanel {
  private draft: CellParams;
  private readonly el: HTMLElement;
  private readonly store: Store;

  constructor(el: HTMLElement, store: Store) {
    this.el = el;
    this.store = store;
    this.draft = { ...store.cell.params };
    el.innerHTML = `
      <h3>Paramètres</h3>
      <label>Type<select name="type">${CELL_TYPES.map(t => `<option>${t}</option>`).join("")}</select></label>
      <label data-n>Entrées N<select name="inputs"><option>2</option><option>3</option><option>4</option></select></label>
      <div class="row2">
        <label><span>W<sub>n</sub> (λ)</span><input name="wn" type="number" step="1"></label>
        <label><span>W<sub>p</sub> (λ)</span><input name="wp" type="number" step="1"></label>
      </div>
      <label>L (λ)<input name="l" type="number" step="1"></label>
      <label class="check"><input name="seriesCompensation" type="checkbox"> Compensation série (W × N dans les piles)</label>
      <label>Nom du sous-circuit<input name="name" type="text" spellcheck="false"></label>
      <div class="row2">
        <label>Bulk NMOS<input name="bulkN" type="text" spellcheck="false"></label>
        <label>Bulk PMOS<input name="bulkP" type="text" spellcheck="false"></label>
      </div>
      <div class="errors" hidden></div>
      <button class="primary" data-a="generate">Générer le layout</button>
      <p class="hint" data-edited hidden>Layout retouché à la main : générer à nouveau remplace les retouches.</p>
      <h3>Règles</h3>
      <p class="rules"></p>
      <button data-a="rules">Charger des règles…</button>`;
    el.addEventListener("input", () => this.read());
    el.addEventListener("change", () => this.read(true));
    this.sync();
  }

  /** Recopie les paramètres de la cellule dans le formulaire (chargement, annulation). */
  sync(): void {
    this.draft = { ...this.store.cell.params };
    for (const [k, v] of Object.entries(this.draft)) {
      const i = this.el.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${k}"]`);
      if (!i) continue;
      if (i instanceof HTMLInputElement && i.type === "checkbox") i.checked = !!v;
      else i.value = String(v);
    }
    this.refresh();
  }

  private read(commit = false): void {
    const v = (n: string) => this.el.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${n}"]`)!;
    this.draft = {
      type: v("type").value as CellType,
      inputs: Number(v("inputs").value),
      wn: v("wn").value === "" ? NaN : Number(v("wn").value),
      wp: v("wp").value === "" ? NaN : Number(v("wp").value),
      l: v("l").value === "" ? NaN : Number(v("l").value),
      seriesCompensation: (v("seriesCompensation") as HTMLInputElement).checked,
      name: v("name").value,
      bulkN: v("bulkN").value,
      bulkP: v("bulkP").value
    };
    const errs = this.refresh();
    // Layout non retouché : la cellule suit les paramètres en direct.
    if (commit && !errs.length && !this.store.cell.edited && JSON.stringify(this.draft) !== JSON.stringify(this.store.cell.params)) this.generate(false);
  }

  /** Erreurs et état des boutons ; renvoie les erreurs. */
  refresh(): string[] {
    const rules = this.store.cell.rules;
    const errs = validateParams(this.draft, rules);
    const box = $(".errors", this.el);
    box.hidden = !errs.length;
    box.innerHTML = errs.map(e => `<div>${esc(e)}</div>`).join("");
    $("[data-n]", this.el).hidden = !(this.draft.type === "NAND" || this.draft.type === "NOR");
    $("[data-edited]", this.el).hidden = !this.store.cell.edited;
    $<HTMLInputElement>('[name="name"]', this.el).placeholder = cellName({ ...this.draft, name: "" });
    for (const n of ["wn", "wp"]) $<HTMLInputElement>(`[name="${n}"]`, this.el).min = String(minTransistorW(rules));
    $<HTMLInputElement>('[name="l"]', this.el).min = String(rules.transistor.minL);
    $(".rules", this.el).textContent = `${rules.name} — λ = ${rules.lambda_um} µm`;
    return errs;
  }

  /** Régénère le layout (confirmation si des retouches seraient perdues). */
  async generate(confirm = true): Promise<void> {
    if (confirm && this.store.cell.edited) {
      const r = await ui.choose({
        title: "Générer à nouveau ?",
        message: "Le layout a été retouché à la main. Le générer à nouveau remplace toutes les retouches (Ctrl+Z pour revenir en arrière).",
        buttons: [{ id: "cancel", label: "Annuler" }, { id: "go", label: "Générer", primary: true, danger: true }]
      });
      if (r !== "go") return;
    }
    try { this.store.regenerate({ ...this.draft, name: this.draft.name.trim(), bulkN: this.draft.bulkN.trim(), bulkP: this.draft.bulkP.trim() }); }
    catch (e) {
      if (e instanceof ParamError) ui.toast(`Paramètres refusés :\n${e.errors.join("\n")}`, { kind: "error" });
      else throw e;
    }
  }
}

/* ---------- Couches ---------- */

export function layersPanel(el: HTMLElement, store: Store): () => void {
  const render = () => {
    el.innerHTML = `<h3>Couches</h3>` + LAYERS.map(l => {
      const st = LAYER_STYLE[l];
      return `<div class="layer${store.activeLayer === l ? " active" : ""}" data-layer="${l}" title="Clic : couche des rectangles dessinés">
        <i style="background:${st.fill};border-color:${st.stroke}"></i><span>${st.label}</span>
        <small>${store.cell.layout.shapes.filter(s => s.layer === l).length}</small>
        <button class="eye" data-eye="${l}" title="Afficher / masquer">${store.hidden.has(l) ? "○" : "●"}</button></div>`;
    }).join("");
  };
  el.addEventListener("click", e => {
    const t = e.target as HTMLElement;
    const eye = t.closest<HTMLElement>("[data-eye]")?.dataset.eye as Layer | undefined;
    if (eye) { if (store.hidden.has(eye)) store.hidden.delete(eye); else store.hidden.add(eye); store.changed(); return; }
    const l = t.closest<HTMLElement>("[data-layer]")?.dataset.layer as Layer | undefined;
    if (l) { store.activeLayer = l; store.changed(); }
  });
  render();
  return render;
}

/* ---------- Propriétés, DRC, netlist, rapport ---------- */

export class SidePanel {
  tab: "props" | "drc" | "netlist" | "report" = "props";
  private readonly el: HTMLElement;
  private readonly store: Store;

  constructor(el: HTMLElement, store: Store) {
    this.el = el;
    this.store = store;
    el.innerHTML = `<nav class="tabs">
        <button data-tab="props">Forme</button><button data-tab="drc">DRC</button>
        <button data-tab="netlist">Netlist</button><button data-tab="report">Rapport</button>
      </nav><div class="body"></div>`;
    el.addEventListener("click", e => {
      const t = e.target as HTMLElement;
      const tab = t.closest<HTMLElement>("[data-tab]")?.dataset.tab;
      if (tab) { this.tab = tab as SidePanel["tab"]; this.render(); return; }
      const err = t.closest<HTMLElement>("[data-err]");
      if (err) {
        const e2 = this.store.analysis.drc[Number(err.dataset.err)];
        if (e2) { this.store.selection = new Set(e2.shapes); this.store.changed(); }
        return;
      }
      if (t.closest("[data-a=copy]")) void navigator.clipboard.writeText(this.tab === "netlist" ? this.store.analysis.netlist : this.store.analysis.report.text).then(() => ui.toast("Copié.", { kind: "ok", ms: 1500 }));
      if (t.closest("[data-a=delete]")) deleteSelection(this.store);
    });
    el.addEventListener("change", e => {
      const i = e.target as HTMLInputElement | HTMLSelectElement;
      const k = i.name as "layer" | "x" | "y" | "w" | "h";
      const sel = this.store.selected[0];
      if (!sel || !k) return;
      if (k === "layer") { this.store.editLayout(sh => { sh.find(s => s.id === sel.id)!.layer = i.value as Layer; }); return; }
      const v = Math.round(Number(i.value));
      if (!Number.isFinite(v) || ((k === "w" || k === "h") && v < 1)) { this.render(); return; }
      this.store.editLayout(sh => { sh.find(s => s.id === sel.id)![k] = v; });
    });
  }

  render(): void {
    for (const b of this.el.querySelectorAll<HTMLElement>("[data-tab]")) b.classList.toggle("on", b.dataset.tab === this.tab);
    const drcBtn = $('[data-tab="drc"]', this.el), n = this.store.analysis.drc.length;
    drcBtn.innerHTML = `DRC${n ? ` <b class="bad">${n}</b>` : ` <b class="ok">✓</b>`}`;
    const body = $(".body", this.el);
    const a = this.store.analysis;
    if (this.tab === "props") body.innerHTML = this.props();
    else if (this.tab === "drc") body.innerHTML = n
      ? `<p class="hint">Clic sur une erreur : sélectionne les formes en cause.</p><ul class="drc">${a.drc.map((e, i) => `<li data-err="${i}"><b>${e.rule === "width" ? "Largeur" : "Espacement"}</b> ${esc(e.message)}</li>`).join("")}</ul>`
      : `<p class="ok-big">✓ Aucune erreur DRC</p><p class="hint">Largeur et espacement minimaux vérifiés sur toutes les couches.</p>`;
    else body.innerHTML = `<div class="out-head"><button data-a="copy">Copier</button></div><pre>${esc(this.tab === "netlist" ? a.netlist : a.report.text)}</pre>`;
  }

  private props(): string {
    const sel = this.store.selected;
    if (!sel.length) return `<p class="hint">Aucune forme sélectionnée.</p>
      <dl class="keys"><dt>V</dt><dd>sélection</dd><dt>R</dt><dd>dessiner un rectangle (couche active)</dd>
      <dt>Glisser</dt><dd>déplacer (grille 1 λ)</dd><dt>Poignées</dt><dd>redimensionner</dd>
      <dt>Maj + clic</dt><dd>sélection multiple</dd><dt>Flèches</dt><dd>décaler de 1 λ (Maj : 5 λ)</dd>
      <dt>Suppr</dt><dd>supprimer</dd><dt>Ctrl+D</dt><dd>dupliquer</dd><dt>Ctrl+Z / Y</dt><dd>annuler / rétablir</dd>
      <dt>Ctrl+molette</dt><dd>zoom</dd><dt>Espace + glisser</dt><dd>déplacer la vue</dd><dt>F</dt><dd>cadrer la cellule</dd></dl>`;
    if (sel.length > 1) return `<p><b>${sel.length} formes</b> sélectionnées.</p><button data-a="delete">Supprimer</button>`;
    const s = sel[0]!;
    const num = (k: "x" | "y" | "w" | "h", label: string) => `<label>${label}<input name="${k}" type="number" step="1" value="${s[k]}"></label>`;
    return `<p><b>${esc(s.id)}</b>${s.net ? ` <span class="net">net ${esc(s.net)}</span>` : ""}</p>
      <label>Couche<select name="layer">${LAYERS.map(l => `<option value="${l}"${l === s.layer ? " selected" : ""}>${LAYER_STYLE[l].label}</option>`).join("")}</select></label>
      <div class="row2">${num("x", "x (λ)")}${num("y", "y (λ)")}</div>
      <div class="row2">${num("w", "largeur (λ)")}${num("h", "hauteur (λ)")}</div>
      <button data-a="delete">Supprimer</button>`;
  }
}

export function deleteSelection(store: Store): void {
  if (!store.selection.size) return;
  const ids = new Set(store.selection);
  store.editLayout(sh => sh.filter(s => !ids.has(s.id)));
}
