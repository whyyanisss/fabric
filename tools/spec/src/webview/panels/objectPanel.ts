import { DEFAULT_ROW, fileTreeProps } from "../../core/filetree/filetree.ts";
import { DEFAULT_MATH_SIZE, mathProps } from "../../core/math/math.ts";
import { EMPTY } from "../../core/math/tree.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { CURVE_COLORS, PLOT_STYLES, SAMPLE_PLOT, SERIES_STYLES, plotIssues, plotProps, type Curve, type PlotProps } from "../../core/plot/plot.ts";

/**
 * Formule, graphique et arborescence dans le panneau : pas de fenêtre, et rien à valider. Chaque frappe s'applique
 * aussitôt à l'objet ; la formule et l'arborescence s'écrivent sur la page (features/mathEdit.ts, treeEdit.ts).
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const input = (key: string, value: unknown, hint: string, dis: string, cls = "") =>
  `<input class="op-in ${cls}" data-x="${key}" value="${esc(String(value ?? ""))}" placeholder="${hint}" title="${hint}" spellcheck="false"${dis}>`;
const btn = (act: string, label: string, title: string, dis: string) => `<button type="button" data-act="${act}" title="${title}"${dis}>${label}</button>`;

/* ---------- Formule ---------- */

/** « Source TeX » reste ouverte quand le panneau se redessine. */
let sourceOpen = false;

function mathSection(o: SpecObject, dis: string): string {
  const p = mathProps(o);
  return `<section><h5>Formule</h5>
    <button type="button" class="pp-add op-write" data-act="edit" title="Double-clic sur la formule, ou Entrée"${dis}>Écrire sur la page</button>
    <label class="pp-line"><span>Corps</span><input data-x="size" type="number" min="4" max="72" step="0.5" value="${p.size ?? DEFAULT_MATH_SIZE}"${dis}><i>pt</i></label>
    <label class="pp-chk2" title="Fractions et sommes en grand, bornes au-dessus et au-dessous"><input type="checkbox" data-x="display"${p.display ? " checked" : ""}${dis}> Grande taille</label>
    <details class="op-more"${sourceOpen ? " open" : ""}><summary>Source TeX</summary>
      <textarea class="op-in" data-x="tex" rows="3" spellcheck="false"${dis}>${esc(isEmptyTex(p.tex) ? "" : p.tex)}</textarea>
    </details>
    <div class="pp-warn" data-err${p.error ? "" : " hidden"}>${esc(p.error ?? "")}</div>
  </section>`;
}

const isEmptyTex = (tex: string) => tex.trim() === EMPTY;

/* ---------- Graphique ---------- */

const EXAMPLES: [string, PlotProps][] = [
  ["Sinus", SAMPLE_PLOT],
  ["Réponse indicielle", { curves: [{ expr: "u(t)", label: "entrée", style: "dash" }, { expr: "(1 - exp(-t)) u(t)", label: "sortie" }], xmin: -1, xmax: 6, xlabel: "t/τ", grid: true }],
  ["Bode (gain)", { curves: [{ expr: "20 log(1/sqrt(1 + x^2))", label: "1/(1+jω)" }], xmin: 0.01, xmax: 100, logx: true, xlabel: "ω (rad/s)", ylabel: "dB", grid: true }],
  ["Échantillons", { curves: [{ expr: "sin(2 pi n/12)", label: "x[n]", style: "stem" }], xmin: 0, xmax: 24, xlabel: "n", grid: true }],
  ["Par morceaux", { curves: [{ expr: "0", from: -2, to: 0, color: CURVE_COLORS[0]! }, { expr: "x", from: 0, to: 1, color: CURVE_COLORS[0]! }, { expr: "1", from: 1, to: 3, color: CURVE_COLORS[0]! }], xmin: -2, xmax: 3, ymin: -0.5, ymax: 1.5, grid: true }]
];

const styles = (i: number, c: Curve, dis: string) => `<select data-x="${i}.style" title="Aspect"${dis}>${(c.points ? SERIES_STYLES : PLOT_STYLES).map(([v, l]) => `<option value="${v}"${v === (c.style ?? "line") ? " selected" : ""}>${l}</option>`).join("")}</select>`;

/** Colonnes du tableau d'origine : l'abscisse, et celles qui ne sont pas encore tracées. */
function columnsRow(p: PlotProps, dis: string): string {
  if (!p.table) return "";
  const { cols, x } = p.table, name = (i: number) => esc(cols[i]!.name || `Colonne ${i + 1}`);
  const free = cols.flatMap((c, i) => (c.num && i !== x && !p.curves.some(k => k.col === i) ? [i] : []));
  return `<div class="op-row"><b>x</b><select data-x="xcol" title="Colonne de l'abscisse"${dis}><option value="-1">Rang de la ligne</option>${cols.map((_, i) => `<option value="${i}"${i === x ? " selected" : ""}>${name(i)}</option>`).join("")}</select>${free.length ? `<select data-x="addcol" title="Tracer une autre colonne"${dis}><option value="">+ Colonne…</option>${free.map(i => `<option value="${i}">${name(i)}</option>`).join("")}</select>` : ""}</div>`;
}

function plotSection(o: SpecObject, dis: string): string {
  const p = plotProps(o), issue = plotIssues(p)[0];
  return `<section><h5>Courbes</h5>
    ${columnsRow(p, dis)}
    ${p.curves.map((c, i) => c.points ? `<div class="op-card">
      <div class="op-row"><input type="color" data-x="${i}.color" value="${c.color ?? CURVE_COLORS[i % CURVE_COLORS.length]}" title="Couleur"${dis}>${input(`${i}.label`, c.label, "légende", dis)}${styles(i, c, dis)}${btn(`curve-:${i}`, "×", "Retirer la série", dis)}</div>
    </div>` : `<div class="op-card">
      <div class="op-row"><input type="color" data-x="${i}.color" value="${c.color ?? CURVE_COLORS[i % CURVE_COLORS.length]}" title="Couleur"${dis}>${input(`${i}.expr`, c.expr, "y = sin(x), exp(-x) u(x)…", dis)}${btn(`curve-:${i}`, "×", "Retirer la courbe", dis)}</div>
      <div class="op-row">${input(`${i}.label`, c.label, "légende", dis)}${input(`${i}.from`, c.from, "de", dis, "op-num")}${input(`${i}.to`, c.to, "à", dis, "op-num")}${styles(i, c, dis)}</div>
    </div>`).join("")}
    <div class="op-row">${btn("curve+", "+ Courbe", "Ajouter une courbe", dis)}<select data-x="example"${dis}><option value="">Exemple…</option>${EXAMPLES.map(([l], i) => `<option value="${i}">${l}</option>`).join("")}</select></div>
    ${issue ? `<div class="pp-warn">⚠ ${esc(issue)}</div>` : ""}
  </section>
  <section><h5>Axes</h5>
    <div class="op-row"><b>x</b>${p.categories ? "" : input("xmin", p.xmin, "min", dis, "op-num") + input("xmax", p.xmax, "max", dis, "op-num")}${input("xlabel", p.xlabel, "nom de l'axe", dis)}</div>
    <div class="op-row"><b>y</b>${input("ymin", p.ymin, "auto", dis, "op-num")}${input("ymax", p.ymax, "auto", dis, "op-num")}${input("ylabel", p.ylabel, "nom de l'axe", dis)}</div>
    <div class="op-row">${input("title", p.title, "titre", dis)}</div>
    <div class="pp-grid2">
      <label class="pp-chk2"><input type="checkbox" data-x="grid"${p.grid !== false ? " checked" : ""}${dis}> Grille</label>
      ${p.categories ? "" : `<label class="pp-chk2"><input type="checkbox" data-x="logx"${p.logx ? " checked" : ""}${dis}> x logarithmique</label>`}
    </div>
  </section>`;
}

const NUMERIC = ["from", "to", "xmin", "xmax", "ymin", "ymax"];

function plotEdit(o: SpecObject, key: string, value: string, checked: boolean): Partial<PlotProps> {
  const p = structuredClone(plotProps(o));
  if (key === "curve+") return { curves: [...p.curves, { expr: "x" }] };
  if (key.startsWith("curve-:")) return { curves: p.curves.filter((_, i) => i !== Number(key.slice(7))) };
  if (key === "example") {
    const e = EXAMPLES[Number(value)]?.[1];
    // Un exemple remplace tout : les réglages absents de l'exemple sont effacés.
    return e ? { ymin: undefined, ymax: undefined, xlabel: undefined, ylabel: undefined, title: undefined, logx: undefined, categories: undefined, table: undefined, ...structuredClone(e) } : {};
  }
  if (p.table && key === "addcol") {
    const col = Number(value), like = p.curves.filter(c => c.points).at(-1)?.style;
    return value === "" ? {} : { curves: [...p.curves, { expr: "", col, points: [], label: p.table.cols[col]!.name, ...(like ? { style: like } : {}) }] };
  }
  if (p.table && key === "xcol") {
    // Les valeurs sont relues ensuite (refreshPlots) ; l'intervalle redevient automatique.
    const x = Number(value), rest = p.curves.filter(c => c.col !== x);
    return { table: { ...p.table, x }, xmin: p.table.auto[0], xmax: p.table.auto[1], logx: undefined, xlabel: p.table.cols[x]?.name || undefined, ...(rest.some(c => c.points) ? { curves: rest } : {}) };
  }
  if (key === "grid" || key === "logx") return { [key]: checked };
  const [a, b] = key.split(".");
  const name = b ?? a!, v = NUMERIC.includes(name) ? (value.trim() && Number.isFinite(Number(value.replace(",", "."))) ? Number(value.replace(",", ".")) : undefined) : value;
  if (b === undefined) return { [name]: v === "" || (v === undefined && (name === "xmin" || name === "xmax")) ? (name === "xmin" || name === "xmax" ? p[name] : undefined) : v } as Partial<PlotProps>;
  const curve = p.curves[Number(a)] as unknown as Record<string, unknown> | undefined;
  if (!curve) return {};
  if (v === undefined || (v === "" && name !== "expr")) delete curve[name];
  else curve[name] = v;
  return { curves: p.curves };
}

/* ---------- Arborescence ---------- */

const TREE_KEYS = [["Entrée", "ligne suivante"], ["Tab, Maj+Tab", "ranger, sortir"], ["nom/", "dossier"], ["Glisser", "déplacer"], ["Clic icône", "la choisir"], ["Ctrl+V", "coller un tree"]];

function treeSection(o: SpecObject, dis: string): string {
  const p = fileTreeProps(o);
  return `<section><h5>Arborescence <span>${p.nodes?.length ?? 0}</span></h5>
    <button type="button" class="pp-add op-write" data-act="edit" title="Double-clic sur une ligne, ou Entrée"${dis}>Écrire sur la page</button>
    <label class="pp-line"><span>Ligne</span><input data-x="row" type="number" min="3" max="14" step="0.2" value="${p.row ?? DEFAULT_ROW}"${dis}><i>mm</i></label>
    <div class="pp-grid2">
      <label class="pp-chk2"><input type="checkbox" data-x="light"${p.theme === "light" ? " checked" : ""}${dis}> Fond clair</label>
      <label class="pp-chk2"><input type="checkbox" data-x="guides"${p.guides !== false ? " checked" : ""}${dis}> Guides</label>
    </div>
    <dl class="op-keys">${TREE_KEYS.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join("")}</dl>
  </section>`;
}

/* ---------- Panneau ---------- */

export function objectSection(o: SpecObject | null, dis: string): string {
  if (!o) return "";
  const html = o.type === "math" ? mathSection(o, dis) : o.type === "plot" ? plotSection(o, dis) : o.type === "filetree" ? treeSection(o, dis) : "";
  return html.replace(/<section>/g, `<section data-for="${esc(o.id)}">`);
}

export interface ObjectPanelContext {
  selection(): SpecObject[];
  editable(): boolean;
  /** `step` : les frappes d'un même champ forment une étape d'annulation. */
  richEdit(kind: "math", patch: Record<string, unknown>, step?: string): void;
  setProps(patch: Record<string, unknown>, step?: string): void;
  /** Ouvre la saisie de la formule ou de l'arborescence sur la page. */
  editText(): void;
}

/** Branche les champs de ces sections (une fois). `typing` : modifie sans redessiner le champ en cours de frappe. */
export function installObjectPanel(root: HTMLElement, ctx: ObjectPanelContext, typing: (fn: () => void) => void, redraw: () => void): void {
  const target = () => (ctx.editable() ? ctx.selection()[0] : undefined);
  const apply = (key: string, value: string, checked: boolean, step?: string) => {
    const o = target();
    if (!o) return;
    if (o.type === "math") {
      if (key === "edit") ctx.editText();
      else if (key === "display") ctx.richEdit("math", { display: checked }, step);
      else if (key === "size") ctx.richEdit("math", { size: Math.max(4, Math.min(72, Number(value) || DEFAULT_MATH_SIZE)) }, step);
      else if (key === "tex") { const tex = value.trim() || EMPTY; if (tex !== mathProps(o).tex) ctx.richEdit("math", { tex }, step); }
    } else if (o.type === "plot") ctx.setProps(plotEdit(o, key, value, checked) as Record<string, unknown>, step);
    else if (o.type === "filetree") {
      if (key === "edit") ctx.editText();
      else if (key === "light") ctx.setProps({ theme: checked ? "light" : "dark" });
      else if (key === "guides") ctx.setProps({ guides: checked });
      else if (key === "row") ctx.setProps({ row: Math.max(3, Math.min(14, Number(value) || DEFAULT_ROW)) }, step);
    }
  };
  /** Le champ appartient-il encore à l'objet sélectionné ? (sinon sa valeur irait à un autre objet) */
  const owned = (t: HTMLElement) => t.closest<HTMLElement>("[data-for]")?.dataset.for === target()?.id;
  const isText = (t: HTMLInputElement) => t.tagName !== "SELECT" && t.type !== "checkbox";
  /** Champ modifié depuis son dernier redessin : son texte doit être remis en forme quand on le quitte. */
  let touched = false;
  // Le bouton de la souris est enfoncé dans le panneau : redessiner maintenant ferait perdre le clic en cours.
  let held = false, due = false;
  const tidy = () => { due = held; if (!held) redraw(); };
  root.addEventListener("pointerdown", () => { held = true; });
  for (const up of ["pointerup", "pointercancel"]) addEventListener(up, () => { held = false; if (due) setTimeout(tidy, 0); });
  root.addEventListener("input", e => {
    const t = e.target as HTMLInputElement, { x } = t.dataset;
    if (x === undefined || !isText(t) || !owned(t)) return;
    touched = true;
    typing(() => apply(x, t.value, t.checked, `panel:${target()!.id}:${x}`));
    const err = root.querySelector<HTMLElement>("[data-err]"), o = target();
    if (err && o?.type === "math") { err.textContent = mathProps(o).error ?? ""; err.hidden = !mathProps(o).error; }
  });
  root.addEventListener("change", e => {
    const t = e.target as HTMLInputElement, { x } = t.dataset;
    if (x === undefined || !owned(t)) return;
    if (!isText(t)) { apply(x, t.value, t.checked); return; }
    // Déjà appliqué à la frappe : reste à remettre le champ en forme, une fois le curseur arrivé dans le suivant.
    if (touched) { touched = false; setTimeout(tidy, 0); }
  });
  root.addEventListener("toggle", e => { const d = e.target as HTMLDetailsElement; if (d.classList.contains("op-more")) sourceOpen = d.open; }, true);
  root.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button[data-act]");
    if (b && target()) apply(b.dataset.act!, "", false);
  });
}
