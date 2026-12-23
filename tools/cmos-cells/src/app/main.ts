import { blankCell, newCell, parseCell, serializeCell } from "../core/cell.ts";
import { serializeLayout } from "../core/layout.ts";
import { completeRules, defaultParams, validateRules } from "../core/params.ts";
import { schematicSvg } from "../core/schematicSvg.ts";
import { layoutSvg } from "../core/svg.ts";
import type { CellParams, Rules } from "../core/types.ts";
import { fs, openDialog, openDocument, path, saveDialog, shell, ui, type DocumentSession } from "../../../../sdk/index.ts";
import type { AutoReply, AutoRequest } from "./autoroute.worker.ts";
import { LayoutView, type LayoutTool } from "./layoutView.ts";
import { moveItems } from "../core/schematic.ts";
import { LeftPanel, SCH_TOOLS, SidePanel } from "./panels.ts";
import { SchematicView, type SchTool } from "./schematicView.ts";
import { Store, type Mode } from "./store.ts";
import { isTyping } from "./view.ts";

/**
 * Fenêtre « Cellules CMOS » dans Fabric : ouvre ou crée un fichier `*.cell.json`, puis branche l'éditeur de schéma
 * et l'éditeur de layout.
 */

const SUFFIX = ".cell.json";
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

async function demoRules(): Promise<Rules> {
  return (await fetch("rules/demo.rules.json")).json() as Promise<Rules>;
}

/** Nouvelle cellule : schéma vide, ou le modèle choisi dans le lanceur. */
async function create(template: string): Promise<{ text: string; name: string } | null> {
  const rules = await demoRules();
  const choices: { id: string; label: string; description: string; p?: Partial<CellParams> }[] = [
    { id: "blank", label: "Schéma vide", description: "Dessine ta cellule transistor par transistor, puis son layout" },
    { id: "INV", label: "Inverseur (INV)", description: "Modèle : schéma et layout routé", p: { type: "INV" } },
    { id: "NAND2", label: "NAND", description: "Modèle : NMOS en série, PMOS en parallèle (N réglable)", p: { type: "NAND", inputs: 2 } },
    { id: "NOR2", label: "NOR", description: "Modèle : NMOS en parallèle, PMOS en série (N réglable)", p: { type: "NOR", inputs: 2 } },
    { id: "TGATE", label: "Transmission gate (TGATE)", description: "Modèle : NMOS et PMOS en parallèle, commandés par CMD / CMD_bar", p: { type: "TGATE" } }
  ];
  const c = choices.find(x => x.id === template) ?? choices[0]!;
  const cell = c.p ? newCell(rules, { ...defaultParams(rules), ...c.p }) : blankCell(rules);
  return { text: serializeCell(cell), name: c.p ? c.id : "cellule" };
}

const LAYOUT_TOOLS: [LayoutTool, string, string][] = [
  ["select", "↖", "Sélection (V)"], ["wire", "Fil", "Fil sur la couche active (W)"], ["rect", "▭", "Rectangle (R)"],
  ["contact", "Contact", "Contact métal 1 → poly / diffusion (C)"], ["via", "Via", "Via métal 1 ↔ métal 2 (X)"], ["label", "Étiquette", "Étiquette de port (T)"]
];

function buildShell(): void {
  $("#app").innerHTML = `
    <header id="top">
      <span class="isle name"><span class="logo" role="link" tabindex="0" aria-label="Retour au lanceur"><i></i>CMOS</span><span class="doc" id="doc"></span></span>
      <div class="isle seg" role="tablist"><button data-mode-btn="schematic" role="tab">Schéma</button><button data-mode-btn="layout" role="tab">Layout</button></div>
      <div class="isle">
      <div class="group" data-tools="schematic"><button class="tool" data-sch="select" title="Sélection (V)">↖</button><button class="tool" data-sch="wire" title="Fil (W)">Fil</button></div>
      <div class="group" data-tools="layout">${LAYOUT_TOOLS.map(([t, label, title]) => `<button class="tool" data-lay="${t}" title="${title}">${label}</button>`).join("")}</div>
      <span class="sep"></span>
      <button class="icon" data-a="undo" title="Annuler (Ctrl+Z)">↶</button>
      <button class="icon" data-a="redo" title="Rétablir (Ctrl+Y)">↷</button>
      </div>
      <span class="grow"></span>
      <div class="isle">
      <button class="icon" data-a="zoom-" title="Zoom arrière">−</button><span id="zoom">100 %</span><button class="icon" data-a="zoom+" title="Zoom avant">+</button>
      <button data-a="fit" title="Cadrer (F)">Ajuster</button>
      </div>
      <div class="isle menu"><button class="p" data-a="export">Exporter ▾</button>
        <div class="ctxmenu" hidden>
          <button data-x="cir">Netlist SPICE (.cir)</button>
          <button data-x="spice">Netlist SPICE (.spice)</button>
          <button data-x="sch">Schéma SVG</button>
          <button data-x="json">Layout JSON (layout-lambda)</button>
          <button data-x="svg">Layout SVG</button>
          <button data-x="report">Rapport (.txt)</button>
        </div>
      </div>
    </header>
    <aside id="panel"></aside>
    <main id="ws"></main>
    <aside id="props"></aside>
    <footer id="status"><span id="st-pos">—</span><span id="st-erc"></span><span id="st-drc"></span><span id="st-lvs"></span><span class="grow" id="st-hint"></span><span id="st-size"></span></footer>`;
}

async function exportAs(kind: string, store: Store, doc: DocumentSession): Promise<void> {
  const a = store.analysis, cell = store.cell, name = cell.name;
  // F4 : jamais d'export d'une cellule en défaut sans avertissement.
  const layoutKind = kind === "json" || kind === "svg" || kind === "report";
  const problems = [
    ...a.circuit.erc.filter(e => e.level === "error").map(e => `ERC : ${e.message}`),
    ...(layoutKind ? a.drc.map(e => `DRC : ${e.message}`) : []),
    ...(layoutKind && !a.lvs.match ? a.lvs.issues.map(i => `LVS : ${i.message}`) : [])
  ];
  if (problems.length) {
    const r = await ui.choose({
      title: "La cellule a des défauts",
      message: `${problems.length} point(s) à corriger. Exporter quand même ?`,
      detail: problems.slice(0, 6).join("\n") + (problems.length > 6 ? "\n…" : ""),
      buttons: [{ id: "cancel", label: "Annuler" }, { id: "go", label: "Exporter malgré tout", primary: true, danger: true }]
    });
    if (r !== "go") return;
  }
  const spec = {
    json: { ext: "json", label: "Layout (layout-lambda)", file: `${name}.layout.json`, text: () => serializeLayout(cell.layout) },
    svg: { ext: "svg", label: "SVG", file: `${name}.svg`, text: () => layoutSvg(cell.layout) },
    sch: { ext: "svg", label: "SVG", file: `${name}-schema.svg`, text: () => schematicSvg(cell.schematic, name) },
    cir: { ext: "cir", label: "Netlist SPICE", file: `${name}.cir`, text: () => a.netlist },
    spice: { ext: "spice", label: "Netlist SPICE", file: `${name}.spice`, text: () => a.netlist },
    report: { ext: "txt", label: "Rapport", file: `${name}-rapport.txt`, text: () => a.report.text }
  }[kind];
  if (!spec) return;
  const target = await saveDialog({ defaultPath: path.join(doc.dir, spec.file), filters: [{ name: spec.label, extensions: [spec.ext] }] });
  if (!target) return;
  try {
    await fs.writeText(target, spec.text());
    ui.toast(`${path.basename(target)} exporté${problems.length ? " (cellule avec défauts)" : ""}.`, { kind: problems.length ? "warn" : "ok", actions: shell.actions(target) });
  } catch (e) {
    ui.toast(`Échec de l'export — ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

async function loadRules(store: Store): Promise<void> {
  const f = await openDialog({ filters: [{ name: "Règles de dessin (JSON)", extensions: ["json"] }] });
  if (!f) return;
  let rules: Rules;
  try { rules = completeRules(JSON.parse(await fs.readText(f)) as Rules); }
  catch (e) { ui.toast(`Fichier de règles illisible — ${(e as Error).message}`, { kind: "error" }); return; }
  const errors = validateRules(rules);
  if (errors.length) { await ui.alertBox("Règles refusées", `${path.basename(f)} n'est pas un fichier de règles valide.`, errors.join("\n")); return; }
  try {
    if (store.cell.template) store.regenerate(store.cell.template, rules);
    else store.setRules(rules);
    ui.toast(`Règles « ${rules.name} » appliquées.`, { kind: "ok" });
  } catch (e) { ui.toast(`Paramètres incompatibles avec ces règles :\n${(e as Error).message}`, { kind: "error" }); }
}

/** Un schéma sans erreur et non vide ; sinon, explique pourquoi on ne peut pas en faire un layout. */
async function ready(store: Store, title: string): Promise<boolean> {
  const errors = store.analysis.circuit.erc.filter(e => e.level === "error");
  if (store.analysis.circuit.transistors.length && !errors.length) return true;
  await ui.alertBox(title, errors.length ? "Le schéma a des erreurs à corriger d'abord." : "Le schéma ne contient aucun transistor.", errors.map(e => e.message).join("\n") || undefined);
  return false;
}

async function place(store: Store, view: LayoutView): Promise<void> {
  if (!(await ready(store, "Placement impossible"))) return;
  if (store.cell.layout.shapes.length) {
    const r = await ui.choose({ title: "Replacer les transistors ?", message: "Le layout actuel, câblage compris, sera remplacé par les transistors seuls (Ctrl+Z pour revenir).", buttons: [{ id: "cancel", label: "Annuler" }, { id: "go", label: "Replacer", primary: true, danger: true }] });
    if (r !== "go") return;
  }
  store.placeFromSchematic();
  view.fit();
}

let routing = false;

/** Layout automatique : placement et routage calculés dans un fil à part, abandonnables. */
async function autoLayout(store: Store, view: LayoutView): Promise<void> {
  if (routing || !(await ready(store, "Layout automatique impossible"))) return;
  if (store.cell.layout.shapes.length) {
    const r = await ui.choose({ title: "Remplacer le layout ?", message: "Le layout actuel, retouches comprises, sera remplacé par un layout automatique (Ctrl+Z pour revenir).", buttons: [{ id: "cancel", label: "Annuler" }, { id: "go", label: "Remplacer", primary: true, danger: true }] });
    if (r !== "go") return;
  }
  const { schematic, bulkN, bulkP, rules, name } = store.cell;
  const asked = JSON.stringify([schematic, bulkN, bulkP, rules, name]);
  routing = true;
  const worker = new Worker(new URL("autoroute.js", location.href), { type: "module" });
  const finish = () => { routing = false; worker.terminate(); progress.close(); };
  const progress = ui.toast("Layout automatique en cours…", { sticky: true, actions: [{ label: "Abandonner", run: () => finish() }] });
  worker.onerror = e => { finish(); ui.toast(`Layout automatique impossible — ${e.message}`, { kind: "error" }); };
  worker.onmessage = (e: MessageEvent<AutoReply>) => {
    finish();
    if ("error" in e.data) { ui.toast(`Layout automatique impossible — ${e.data.error}`, { kind: "error" }); return; }
    const now = store.cell;
    if (JSON.stringify([now.schematic, now.bulkN, now.bulkP, now.rules, now.name]) !== asked) {
      ui.toast("Le schéma a changé pendant le calcul : relance le layout automatique.", { kind: "warn" });
      return;
    }
    const { layout, complete, unrouted } = e.data.result;
    store.applyLayout(layout);
    if (store.mode === "layout") view.fit();
    if (complete) ui.toast("Layout automatique terminé : DRC et LVS au vert.", { kind: "ok" });
    else ui.toast(unrouted.length ? `Routage incomplet : termine à la main ${unrouted.join(", ")} (fils guides).` : "Layout automatique avec des défauts : vois les onglets DRC et LVS.", { kind: "warn" });
  };
  worker.postMessage({ schematic, bulk: { n: bulkN, p: bulkP }, rules, name } satisfies AutoRequest);
}

async function main(): Promise<void> {
  const doc = await openDocument({ tool: "cmos-cells", suffix: SUFFIX, label: "Cellule CMOS", create, autosave: true });
  if (!doc) return;
  let cell;
  try { cell = parseCell(doc.text); }
  catch (e) {
    await ui.alertBox("Fichier illisible", `${doc.name} n'est pas une cellule valide.`, (e as Error).message);
    return;
  }

  buildShell();
  const store = new Store(cell);
  const sch = new SchematicView($("#ws"), store);
  const lay = new LayoutView($("#ws"), store);
  const left = new LeftPanel($("#panel"), store, sch, lay);
  const side = new SidePanel($("#props"), store, sch);
  const view = () => (store.mode === "schematic" ? sch : lay);

  const chrome = () => {
    const a = store.analysis, errors = a.circuit.erc.length;
    $("#doc").textContent = doc.name;
    const status = (id: string, ok: boolean, good: string, bad: string) => { $(id).innerHTML = `<b class="${ok ? "ok" : "bad"}">${ok ? good : bad}</b>`; };
    status("#st-erc", !errors, "ERC ✓", `ERC : ${errors}`);
    status("#st-drc", !a.drc.length, "DRC ✓", `DRC : ${a.drc.length}`);
    if (a.circuit.transistors.length) status("#st-lvs", a.lvs.match, "LVS ✓", a.lvs.flylines.length ? `LVS : ${a.lvs.flylines.length} liaison(s) à faire` : `LVS : ${a.lvs.issues.length}`);
    else $("#st-lvs").textContent = "LVS —";
    const r = a.report;
    $("#st-size").textContent = `${r.cell} · ${r.transistors} transistors · ${r.width} × ${r.height} λ = ${r.area} λ²`;
    $("#st-hint").textContent = store.mode === "schematic"
      ? (sch.drawing ? "Clic sur une borne : relier · ailleurs : point de passage · Retour : le retirer · double-clic : terminer · clic droit : abandonner"
        : sch.tool === "wire" ? "Clic : départ du fil" : sch.tool === "select" ? "Clic sur une borne : tirer un fil" : "Clic : poser · R : tourner · X : miroir · Échap")
      : (lay.tool === "wire" ? "Clic : coude · Maj : vertical d'abord · double-clic ou Entrée : terminer" : lay.tool === "label" ? "Clic sur un conducteur : nommer · sur une étiquette : retirer" : "");
    $<HTMLButtonElement>("[data-a=undo]").disabled = !store.canUndo;
    $<HTMLButtonElement>("[data-a=redo]").disabled = !store.canRedo;
    for (const b of document.querySelectorAll<HTMLElement>("#top [data-sch]")) b.setAttribute("aria-pressed", String(b.dataset.sch === sch.tool));
    for (const b of document.querySelectorAll<HTMLElement>("#top [data-lay]")) b.setAttribute("aria-pressed", String(b.dataset.lay === lay.tool));
    $("#zoom").textContent = `${view().zoom} %`;
  };
  const render = () => { view().render(); left.render(); side.render(); chrome(); };
  const setMode = (m: Mode) => {
    store.mode = m;
    sch.visible = m === "schematic";
    lay.visible = m === "layout";
    for (const g of document.querySelectorAll<HTMLElement>("[data-tools]")) g.hidden = g.dataset.tools !== m;
    for (const b of document.querySelectorAll<HTMLElement>("[data-mode-btn]")) { b.classList.toggle("on", b.dataset.modeBtn === m); b.setAttribute("aria-selected", String(b.dataset.modeBtn === m)); }
    render();
    view().fit();
  };

  store.subscribe(docChanged => {
    if (docChanged) doc.setText(store.text);
    render();
  });
  doc.onReload(text => {
    try { store.replace(parseCell(text)); view().fit(); }
    catch (e) { ui.toast(`Rechargement impossible — ${(e as Error).message}`, { kind: "error" }); }
  });
  sch.onTool = () => { left.render(); chrome(); };
  lay.onTool = () => chrome();
  for (const v of [sch, lay]) {
    v.onView = () => { $("#zoom").textContent = `${view().zoom} %`; };
    v.onCursor = p => { $("#st-pos").textContent = !p ? "—" : `x ${Math.round(p.x)} · y ${Math.round(p.y)}${v === lay ? " λ" : ""}`; };
  }

  // Boutons.
  const menu = $(".menu .ctxmenu");
  document.addEventListener("click", e => {
    const t = e.target as HTMLElement;
    const mode = t.closest<HTMLElement>("[data-mode-btn]")?.dataset.modeBtn;
    if (mode) setMode(mode as Mode);
    const s = t.closest<HTMLElement>("#top [data-sch]")?.dataset.sch;
    if (s) sch.setTool(s as SchTool);
    const l = t.closest<HTMLElement>("[data-lay]")?.dataset.lay;
    if (l) lay.setTool(l as LayoutTool);
    const x = t.closest<HTMLElement>("[data-x]")?.dataset.x;
    if (x) { menu.hidden = true; void exportAs(x, store, doc); return; }
    const a = t.closest<HTMLElement>("[data-a]")?.dataset.a;
    if (a !== "export" && !t.closest(".menu")) menu.hidden = true;
    switch (a) {
      case "export": menu.hidden = !menu.hidden; break;
      case "undo": store.undo(); break;
      case "redo": store.redo(); break;
      case "fit": view().fit(); break;
      case "zoom+": view().zoomBy(1.25); break;
      case "zoom-": view().zoomBy(0.8); break;
      case "place": void place(store, lay); break;
      case "auto": void autoLayout(store, lay); break;
      case "routed": if (store.cell.template) void left.apply(store.cell.template).then(() => lay.fit()); break;
      case "rules": void loadRules(store); break;
    }
  });

  // Clavier.
  addEventListener("keydown", e => {
    if (isTyping(e) || document.querySelector(".fx-back")) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const schematic = store.mode === "schematic";
    let handled = true;
    const step = () => ({ dx: k === "arrowleft" ? -1 : k === "arrowright" ? 1 : 0, dy: k === "arrowup" ? -1 : k === "arrowdown" ? 1 : 0 });
    if (mod && k === "z" && !e.shiftKey) store.undo();
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) store.redo();
    else if (mod && k === "a") {
      if (schematic) { const s = store.cell.schematic; store.picked = new Set([...s.devices, ...s.pins, ...s.wires].map(i => i.id)); }
      else store.selection = new Set(store.cell.layout.shapes.filter(s => !store.hidden.has(s.layer)).map(s => s.id));
      store.changed();
    } else if (mod && k === "d") {
      if (schematic) sch.duplicate();
      else if (store.selection.size) {
        const selected = store.selected, ids: string[] = [];
        store.editLayout(shapes => {
          for (const s of selected) { const id = store.nextShapeId(ids.length); ids.push(id); const { group: _, ...copy } = s; shapes.push({ ...copy, id, x: s.x + 2, y: s.y + 2 }); }
        });
        store.selection = new Set(ids);
        store.changed();
      }
    } else if (mod) handled = false;
    else if (k === "f") view().fit();
    else if (k === "tab") setMode(schematic ? "layout" : "schematic");
    else if (k === "v") view().setTool("select");
    else if (k === "w") view().setTool("wire");
    else if (k === "backspace" && schematic && sch.backspace()) { /* dernier point de passage retiré */ }
    else if (k === "delete" || k === "backspace") { if (schematic) sch.remove(); else store.deleteShapes(); }
    else if (k === "enter") { if (schematic) sch.finishWire(); else lay.finishWire(); }
    else if (k === "escape") {
      if (!view().cancel()) { store.picked.clear(); store.selection.clear(); store.changed(); }
    } else if (k.startsWith("arrow") && schematic && store.picked.size) {
      const { dx, dy } = step();
      store.editSchematic(s => moveItems(s, store.picked, dx, dy));
    } else if (k.startsWith("arrow") && !schematic && store.selection.size) {
      const { dx, dy } = step(), n = e.shiftKey ? 5 : 1;
      store.moveShapes(store.selection, dx * n, dy * n);
    } else if (k === "+" || k === "=") view().zoomBy(1.25);
    else if (k === "-") view().zoomBy(0.8);
    else if (schematic && k === "r") sch.orient("rotate");
    else if (schematic && k === "x") sch.orient("mirror");
    else if (schematic && SCH_TOOLS.some(t => t[2].toLowerCase() === k)) sch.setTool(SCH_TOOLS.find(t => t[2].toLowerCase() === k)![0]);
    else if (!schematic && ({ r: "rect", c: "contact", x: "via", t: "label" } as const)[k as "r"]) lay.setTool(({ r: "rect", c: "contact", x: "via", t: "label" } as const)[k as "r"]);
    else handled = false;
    if (handled) e.preventDefault();
  });

  // Un fichier dont le layout est vide s'ouvre sur le schéma, comme les autres.
  setMode("schematic");
  requestAnimationFrame(() => view().fit());
}

main().catch(e => {
  console.error("[cmos]", e);
  void ui.alertBox("Cellules CMOS n'a pas pu démarrer", String((e as Error).stack ?? e));
});
