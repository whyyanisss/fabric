import { fileTreeProps, normalize, subtreeEnd, type TreeNode } from "../../core/filetree/filetree.ts";
import { DEFAULT_MATH_SIZE, mathProps } from "../../core/math/math.ts";
import { HOLE, SNIPPETS, casesTex, matrixTex, parseCases, parseMatrix, type Matrix } from "../../core/math/templates.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { CURVE_COLORS, PLOT_STYLES, SAMPLE_PLOT, plotIssues, plotProps, type PlotProps } from "../../core/plot/plot.ts";

/**
 * Formule, graphique et arborescence modifiés directement dans le panneau : pas de fenêtre, chaque champ validé
 * (Entrée ou sortie du champ) se voit aussitôt sur la page.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const input = (key: string, value: unknown, hint: string, dis: string, cls = "") =>
  `<input class="op-in ${cls}" data-x="${key}" value="${esc(String(value ?? ""))}" placeholder="${hint}" title="${hint}" spellcheck="false"${dis}>`;
const btn = (act: string, label: string, title: string, dis: string) => `<button type="button" data-act="${act}" title="${title}"${dis}>${label}</button>`;

/* ---------- Formule ---------- */

/** Les cases vides des raccourcis s'écrivent ▢ à l'écran et \square dans la formule. */
const toTex = (s: string) => s.split(HOLE).join("{\\square}");
const fromTex = (s: string) => s.split("{\\square}").join(HOLE);

/** « Grec et symboles » reste ouvert quand le panneau se redessine. */
let moreOpen = false;

function mathSection(o: SpecObject, dis: string): string {
  const p = mathProps(o), tex = fromTex(p.tex), c = parseCases(tex), m = parseMatrix(tex);
  const mode = c ? "cases" : m ? "matrix" : "free";
  const fields = c
    ? `<div class="op-row">${input("lhs", c.lhs, "f(x)", dis)}<b>= {</b></div>
      ${c.rows.map(([v, w], i) => `<div class="op-row">${input(`v${i}`, v, "valeur", dis)}${input(`c${i}`, w, "si x > 0, sinon", dis)}${btn(`row-:${i}`, "×", "Retirer la ligne", dis)}</div>`).join("")}
      <div class="op-row">${btn("row+", "+ Ligne", "Ajouter une ligne", dis)}</div>`
    : m
      ? `<div class="op-row">${input("lhs", m.lhs, "A", dis)}<b>=</b><select data-x="kind"${dis}>${([["b", "[ ]"], ["p", "( )"], ["v", "| |"], ["B", "{ }"]] as const).map(([v, l]) => `<option value="${v}"${v === m.kind ? " selected" : ""}>${l}</option>`).join("")}</select></div>
      ${m.cells.map((row, i) => `<div class="op-row">${row.map((v, j) => input(`m${i}_${j}`, v, "", dis)).join("")}</div>`).join("")}
      <div class="op-row">${btn("row+", "+ Ligne", "", dis)}${btn("row-", "− Ligne", "", dis)}${btn("col+", "+ Col.", "", dis)}${btn("col-", "− Col.", "", dis)}</div>`
      : `<textarea class="op-in" data-x="tex" rows="3" spellcheck="false" title="Ctrl+Entrée pour appliquer"${dis}>${esc(tex)}</textarea>`;
  const snips = (row: number) => `<div class="op-snips">${SNIPPETS[row]!.map(([l, t, h]) => `<button type="button" data-snip="${esc(t)}" title="${h}"${dis}>${l}</button>`).join("")}</div>`;
  return `<section><h5>Formule</h5>
    <div class="op-row op-seg">${([["free", "Libre"], ["cases", "Morceaux {"], ["matrix", "Matrice"]] as const).map(([v, l]) => `<button type="button" data-act="mode:${v}" aria-pressed="${v === mode}"${dis}>${l}</button>`).join("")}</div>
    ${snips(0)}${snips(1)}
    <details class="op-more"${moreOpen ? " open" : ""}><summary>Grec et symboles</summary>${snips(2)}${snips(3)}</details>
    ${fields}
    ${p.error ? `<div class="pp-warn">⚠ ${esc(p.error)}</div>` : ""}
    <div class="pp-grid2">
      <label class="pp-chk2"><input type="checkbox" data-x="display"${p.display ? " checked" : ""}${dis}> Centrée</label>
      <label class="pp-line"><span>Corps</span><input data-x="size" type="number" min="4" max="72" step="0.5" value="${p.size ?? DEFAULT_MATH_SIZE}"${dis}><i>pt</i></label>
    </div>
  </section>`;
}

/** Nouvelle source TeX après une saisie ou un bouton. */
function mathEdit(o: SpecObject, key: string, value: string): string {
  const tex = fromTex(mathProps(o).tex), c = parseCases(tex), m = parseMatrix(tex);
  if (key.startsWith("mode:")) {
    const mode = key.slice(5);
    // Ce qui est déjà écrit reste en tête de la nouvelle forme ; « Libre » garde la source telle quelle.
    const lhs = c?.lhs ?? m?.lhs ?? (/^([^=\\]{1,12})=/.exec(tex)?.[1]?.trim() || (mode === "matrix" ? "A" : "f(x)"));
    if (mode === "cases") return toTex(c ? tex : casesTex({ lhs, rows: [[HOLE, HOLE], [HOLE, "sinon"]] }));
    if (mode === "matrix") return toTex(m ? tex : matrixTex({ lhs, kind: "b", cells: [[HOLE, HOLE], [HOLE, HOLE]] }));
    return toTex(tex.replace(/\\begin\{(cases|[pbvB]matrix)\}|\\end\{(cases|[pbvB]matrix)\}/g, ""));
  }
  if (key === "tex") return toTex(value);
  if (c) {
    if (key === "lhs") c.lhs = value;
    else if (key === "row+") c.rows.push([HOLE, HOLE]);
    else if (key.startsWith("row-:")) { if (c.rows.length > 1) c.rows.splice(Number(key.slice(5)), 1); }
    else { const row = c.rows[Number(key.slice(1))]; if (row) row[key[0] === "v" ? 0 : 1] = value; }
    return toTex(casesTex(c));
  }
  if (m) {
    if (key === "lhs") m.lhs = value;
    else if (key === "kind") m.kind = value as Matrix["kind"];
    else if (key === "row+") m.cells.push(m.cells[0]!.map(() => HOLE));
    else if (key === "row-") { if (m.cells.length > 1) m.cells.pop(); }
    else if (key === "col+") for (const r of m.cells) r.push(HOLE);
    else if (key === "col-") { if (m.cells[0]!.length > 1) for (const r of m.cells) r.pop(); }
    else { const [i, j] = key.slice(1).split("_").map(Number); m.cells[i!]![j!] = value; }
    return toTex(matrixTex(m));
  }
  return toTex(tex);
}

/* ---------- Graphique ---------- */

const EXAMPLES: [string, PlotProps][] = [
  ["Sinus", SAMPLE_PLOT],
  ["Réponse indicielle", { curves: [{ expr: "u(t)", label: "entrée", style: "dash" }, { expr: "(1 - exp(-t)) u(t)", label: "sortie" }], xmin: -1, xmax: 6, xlabel: "t/τ", grid: true }],
  ["Bode (gain)", { curves: [{ expr: "20 log(1/sqrt(1 + x^2))", label: "1/(1+jω)" }], xmin: 0.01, xmax: 100, logx: true, xlabel: "ω (rad/s)", ylabel: "dB", grid: true }],
  ["Échantillons", { curves: [{ expr: "sin(2 pi n/12)", label: "x[n]", style: "stem" }], xmin: 0, xmax: 24, xlabel: "n", grid: true }],
  ["Par morceaux", { curves: [{ expr: "0", from: -2, to: 0, color: CURVE_COLORS[0]! }, { expr: "x", from: 0, to: 1, color: CURVE_COLORS[0]! }, { expr: "1", from: 1, to: 3, color: CURVE_COLORS[0]! }], xmin: -2, xmax: 3, ymin: -0.5, ymax: 1.5, grid: true }]
];

function plotSection(o: SpecObject, dis: string): string {
  const p = plotProps(o), issue = plotIssues(p)[0];
  return `<section><h5>Courbes</h5>
    ${p.curves.map((c, i) => `<div class="op-card">
      <div class="op-row"><input type="color" data-x="${i}.color" value="${c.color ?? CURVE_COLORS[i % CURVE_COLORS.length]}" title="Couleur"${dis}>${input(`${i}.expr`, c.expr, "y = sin(x), exp(-x) u(x)…", dis)}${btn(`curve-:${i}`, "×", "Retirer la courbe", dis)}</div>
      <div class="op-row">${input(`${i}.label`, c.label, "légende", dis)}${input(`${i}.from`, c.from, "de", dis, "op-num")}${input(`${i}.to`, c.to, "à", dis, "op-num")}<select data-x="${i}.style"${dis}>${PLOT_STYLES.map(([v, l]) => `<option value="${v}"${v === (c.style ?? "line") ? " selected" : ""}>${l}</option>`).join("")}</select></div>
    </div>`).join("")}
    <div class="op-row">${btn("curve+", "+ Courbe", "Ajouter une courbe", dis)}<select data-x="example"${dis}><option value="">Exemple…</option>${EXAMPLES.map(([l], i) => `<option value="${i}">${l}</option>`).join("")}</select></div>
    ${issue ? `<div class="pp-warn">⚠ ${esc(issue)}</div>` : ""}
  </section>
  <section><h5>Axes</h5>
    <div class="op-row"><b>x</b>${input("xmin", p.xmin, "min", dis, "op-num")}${input("xmax", p.xmax, "max", dis, "op-num")}${input("xlabel", p.xlabel, "nom de l'axe", dis)}</div>
    <div class="op-row"><b>y</b>${input("ymin", p.ymin, "auto", dis, "op-num")}${input("ymax", p.ymax, "auto", dis, "op-num")}${input("ylabel", p.ylabel, "nom de l'axe", dis)}</div>
    <div class="op-row">${input("title", p.title, "titre", dis)}</div>
    <div class="pp-grid2">
      <label class="pp-chk2"><input type="checkbox" data-x="grid"${p.grid !== false ? " checked" : ""}${dis}> Grille</label>
      <label class="pp-chk2"><input type="checkbox" data-x="logx"${p.logx ? " checked" : ""}${dis}> x logarithmique</label>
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
    return e ? { ymin: undefined, ymax: undefined, xlabel: undefined, ylabel: undefined, title: undefined, logx: undefined, ...structuredClone(e) } : {};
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

function treeSection(o: SpecObject, dis: string): string {
  const p = fileTreeProps(o), nodes = p.nodes ?? [];
  return `<section><h5>Arborescence <span>${nodes.length}</span></h5>
    ${nodes.map((n, i) => `<div class="op-row op-tree" style="padding-left:${n.depth * 12}px">${btn(`folder:${i}`, n.folder ? "▾" : "·", n.folder ? "Dossier (clic : en faire un fichier)" : "Fichier (clic : en faire un dossier)", dis)}${input(`n${i}`, n.name, "nom", dis)}${btn(`out:${i}`, "←", "Sortir du dossier (Maj+Tab)", dis)}${btn(`in:${i}`, "→", "Mettre dans le dossier du dessus (Tab)", dis)}${btn(`del:${i}`, "×", "Supprimer", dis)}</div>`).join("")}
    <div class="op-row">${btn("add", "+ Ligne", "Entrée dans un nom : nouvelle ligne dessous", dis)}<button type="button" data-a="treeWindow" title="Icônes, coller une arborescence"${dis}>Icônes, coller…</button></div>
    <div class="pp-grid2">
      <label class="pp-chk2"><input type="checkbox" data-x="light"${p.theme === "light" ? " checked" : ""}${dis}> Fond clair</label>
      <label class="pp-chk2"><input type="checkbox" data-x="guides"${p.guides !== false ? " checked" : ""}${dis}> Guides</label>
    </div>
    <p class="pp-desc">Sur la page : double-clic sur une ligne pour la renommer, Tab passe à la suivante (et en ajoute une au bout).</p>
  </section>`;
}

export function treeEdit(nodes: TreeNode[], key: string, value = ""): TreeNode[] {
  const list = structuredClone(nodes), [act = "", at = ""] = key.split(":");
  const i = Number(at);
  if (act === "add") list.push({ name: "", depth: list.at(-1)?.depth ?? 0, folder: false });
  else if (act === "after") {
    const end = subtreeEnd(list, i), n = list[i]!;
    list.splice(end, 0, { name: "", depth: n.folder ? n.depth + 1 : n.depth, folder: false });
  } else if (act === "del") list.splice(i, subtreeEnd(list, i) - i);
  else if (act === "in" || act === "out") {
    // La ligne emporte son contenu.
    const end = subtreeEnd(list, i), d = act === "in" ? 1 : -1;
    if (d > 0 && i > 0 && list[i]!.depth <= list[i - 1]!.depth) { list[i - 1]!.folder = true; delete list[i - 1]!.open; }
    if (d < 0 ? list[i]!.depth > 0 : i > 0) for (let k = i; k < end; k++) list[k]!.depth += d;
  } else if (act === "folder") list[i]!.folder = !list[i]!.folder;
  else if (act.startsWith("n")) list[Number(act.slice(1))]!.name = value;
  return normalize(list);
}

/* ---------- Panneau ---------- */

export function objectSection(o: SpecObject | null, dis: string): string {
  return o?.type === "math" ? mathSection(o, dis) : o?.type === "plot" ? plotSection(o, dis) : o?.type === "filetree" ? treeSection(o, dis) : "";
}

export interface ObjectPanelContext {
  selection(): SpecObject[];
  editable(): boolean;
  richEdit(kind: "math", patch: Record<string, unknown>): void;
  setProps(patch: Record<string, unknown>): void;
}

/** Branche les champs de ces sections (une fois). */
export function installObjectPanel(root: HTMLElement, ctx: ObjectPanelContext): void {
  const target = () => (ctx.editable() ? ctx.selection()[0] : undefined);
  const apply = (key: string, value: string, checked: boolean) => {
    const o = target();
    if (!o) return;
    if (o.type === "math") {
      if (key === "display") ctx.richEdit("math", { display: checked });
      else if (key === "size") ctx.richEdit("math", { size: Math.max(4, Math.min(72, Number(value) || DEFAULT_MATH_SIZE)) });
      else { const tex = mathEdit(o, key, value); if (tex !== mathProps(o).tex) ctx.richEdit("math", { tex }); }
    } else if (o.type === "plot") ctx.setProps(plotEdit(o, key, value, checked) as Record<string, unknown>);
    else if (o.type === "filetree") {
      if (key === "light") ctx.setProps({ theme: checked ? "light" : "dark" });
      else if (key === "guides") ctx.setProps({ guides: checked });
      else ctx.setProps({ nodes: treeEdit(fileTreeProps(o).nodes ?? [], key, value) });
    }
  };
  // Après que le curseur a changé de champ : le panneau redessiné peut alors le remettre au même endroit.
  root.addEventListener("change", e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.x !== undefined) { const { x } = t.dataset, v = t.value, c = t.checked; setTimeout(() => apply(x!, v, c), 0); }
  });
  root.addEventListener("toggle", e => { const d = e.target as HTMLDetailsElement; if (d.classList.contains("op-more")) moreOpen = d.open; }, true);
  let field: HTMLInputElement | HTMLTextAreaElement | null = null;
  root.addEventListener("focusin", e => { const t = e.target as HTMLInputElement; if (t.dataset.x !== undefined && t.type !== "checkbox" && t.tagName !== "SELECT") field = t; });
  // Un raccourci ne doit pas faire perdre le curseur à la case en cours.
  root.addEventListener("mousedown", e => { if ((e.target as HTMLElement).closest("[data-snip]")) e.preventDefault(); });
  root.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button[data-act],button[data-snip]");
    if (!b || !target()) return;
    if (b.dataset.act !== undefined) { apply(b.dataset.act, "", false); return; }
    const el = field?.isConnected ? field : root.querySelector<HTMLInputElement>('textarea[data-x="tex"],[data-x="v0"],[data-x="m0_0"]');
    if (!el) return;
    const a = el.selectionStart ?? el.value.length, z = el.selectionEnd ?? a, picked = el.value.slice(a, z), snip = b.dataset.snip!;
    // Une case ▢ présente est remplie en premier ; le texte sélectionné va dans le raccourci.
    const text = picked && picked !== HOLE ? snip.replace(HOLE, picked) : snip;
    el.value = el.value.slice(0, a) + text + el.value.slice(z);
    el.focus();
    const hole = el.value.indexOf(HOLE, a);
    el.setSelectionRange(hole >= 0 ? hole : a + text.length, hole >= 0 ? hole + 1 : a + text.length);
    apply(el.dataset.x!, el.value, false);
  });
  root.addEventListener("keydown", e => {
    const t = e.target as HTMLInputElement, m = /^n(\d+)$/.exec(t.dataset.x ?? "");
    if (!m || target()?.type !== "filetree") return;
    const i = Number(m[1]), o = target()!;
    if (e.key !== "Enter" && e.key !== "Tab") return;
    e.preventDefault();
    const named = treeEdit(fileTreeProps(o).nodes ?? [], `n${i}`, t.value);
    ctx.setProps({ nodes: treeEdit(named, e.key === "Enter" ? `after:${i}` : `${e.shiftKey ? "out" : "in"}:${i}`) });
  });
}
