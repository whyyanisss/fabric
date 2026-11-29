import { newCell, parseCell, serializeCell } from "../core/cell.ts";
import { serializeLayout } from "../core/layout.ts";
import { defaultParams, validateRules } from "../core/params.ts";
import { layoutSvg } from "../core/svg.ts";
import type { CellParams, Rules } from "../core/types.ts";
import { fs, openDialog, openDocument, path, saveDialog, shell, ui, type DocumentSession } from "../../../../sdk/index.ts";
import { Canvas, isTyping } from "./canvas.ts";
import { deleteSelection, layersPanel, ParamsPanel, SidePanel } from "./panels.ts";
import { Store } from "./store.ts";

/**
 * Fenêtre « Cellules CMOS » dans Fabric : ouvre ou crée un fichier `*.cell.json`, puis branche l'éditeur.
 */

const SUFFIX = ".cell.json";
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

async function demoRules(): Promise<Rules> {
  return (await fetch("rules/demo.rules.json")).json() as Promise<Rules>;
}

/** Nouvelle cellule : choix du type, paramètres par défaut. */
async function create(): Promise<{ text: string; name: string } | null> {
  const rules = await demoRules();
  const choices: { id: string; label: string; description: string; p: Partial<CellParams> }[] = [
    { id: "INV", label: "Inverseur (INV)", description: "1 NMOS, 1 PMOS", p: { type: "INV" } },
    { id: "NAND2", label: "NAND", description: "NMOS en série, PMOS en parallèle (N modifiable ensuite)", p: { type: "NAND", inputs: 2 } },
    { id: "NOR2", label: "NOR", description: "NMOS en parallèle, PMOS en série (N modifiable ensuite)", p: { type: "NOR", inputs: 2 } },
    { id: "TGATE", label: "Transmission gate (TGATE)", description: "NMOS et PMOS en parallèle, commandés par CMD / CMD_bar", p: { type: "TGATE" } }
  ];
  const id = await ui.pick({ title: "Nouvelle cellule CMOS", items: choices });
  const c = choices.find(x => x.id === id);
  if (!c) return null;
  const cell = newCell(rules, { ...defaultParams(rules), ...c.p });
  return { text: serializeCell(cell), name: c.id };
}

function shell_(): void {
  $("#app").innerHTML = `
    <header id="top">
      <div class="logo"><i></i>CELLULES CMOS</div>
      <span class="doc" id="doc"></span>
      <span class="sep"></span>
      <button class="tool" data-tool="select" title="Sélection (V)">↖ Sélection</button>
      <button class="tool" data-tool="rect" title="Rectangle sur la couche active (R)">▭ Rectangle</button>
      <span class="sep"></span>
      <button data-a="undo" title="Annuler (Ctrl+Z)">↶</button>
      <button data-a="redo" title="Rétablir (Ctrl+Y)">↷</button>
      <span class="grow"></span>
      <button data-a="zoom-" title="Zoom arrière">−</button><span id="zoom">100 %</span><button data-a="zoom+" title="Zoom avant">+</button>
      <button data-a="fit" title="Cadrer la cellule (F)">Ajuster</button>
      <span class="sep"></span>
      <div class="menu"><button class="primary" data-a="export">Exporter ▾</button>
        <div class="pop" hidden>
          <button data-x="json">Layout JSON (layout-lambda)</button>
          <button data-x="svg">Layout SVG</button>
          <button data-x="cir">Netlist SPICE (.cir)</button>
          <button data-x="spice">Netlist SPICE (.spice)</button>
          <button data-x="report">Rapport (.txt)</button>
        </div>
      </div>
    </header>
    <aside id="left"><section id="params"></section><section id="layers"></section></aside>
    <main id="ws"></main>
    <aside id="right"></aside>
    <footer id="status"><span id="st-pos">—</span><span id="st-drc"></span><span id="st-edit"></span><span class="grow"></span><span id="st-size"></span></footer>`;
}

async function exportAs(kind: string, store: Store, doc: DocumentSession): Promise<void> {
  const a = store.analysis, cell = store.cell;
  if (a.drc.length) {
    const r = await ui.choose({
      title: "Erreurs DRC",
      message: `La cellule a ${a.drc.length} erreur(s) DRC. Exporter quand même ?`,
      detail: a.drc.slice(0, 6).map(e => e.message).join("\n") + (a.drc.length > 6 ? "\n…" : ""),
      buttons: [{ id: "cancel", label: "Annuler" }, { id: "go", label: "Exporter malgré les erreurs", primary: true, danger: true }]
    });
    if (r !== "go") return;
  }
  const name = a.topology.name;
  const spec = {
    json: { ext: "json", label: "Layout (layout-lambda)", file: `${name}.layout.json`, text: () => serializeLayout(cell.layout) },
    svg: { ext: "svg", label: "SVG", file: `${name}.svg`, text: () => layoutSvg(cell.layout) },
    cir: { ext: "cir", label: "Netlist SPICE", file: `${name}.cir`, text: () => a.netlist },
    spice: { ext: "spice", label: "Netlist SPICE", file: `${name}.spice`, text: () => a.netlist },
    report: { ext: "txt", label: "Rapport", file: `${name}-rapport.txt`, text: () => a.report.text }
  }[kind];
  if (!spec) return;
  const target = await saveDialog({ defaultPath: path.join(doc.dir, spec.file), filters: [{ name: spec.label, extensions: [spec.ext] }] });
  if (!target) return;
  try {
    await fs.writeText(target, spec.text());
    ui.toast(`${path.basename(target)} exporté${a.drc.length ? " (avec erreurs DRC)" : ""}.`, {
      kind: a.drc.length ? "warn" : "ok",
      actions: [{ label: "Ouvrir", run: () => void shell.open(target) }, { label: "Dossier", run: () => void shell.reveal(target) }]
    });
  } catch (e) {
    ui.toast(`Échec de l'export — ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

async function loadRules(store: Store, params: ParamsPanel): Promise<void> {
  const f = await openDialog({ filters: [{ name: "Règles de dessin (JSON)", extensions: ["json"] }] });
  if (typeof f !== "string") return;
  let rules: Rules;
  try { rules = JSON.parse(await fs.readText(f)) as Rules; }
  catch (e) { ui.toast(`Fichier de règles illisible — ${(e as Error).message}`, { kind: "error" }); return; }
  const errs = validateRules(rules);
  if (errs.length) { await ui.alertBox("Règles refusées", `${path.basename(f)} n'est pas un fichier de règles valide.`, errs.join("\n")); return; }
  if (store.cell.edited) {
    const r = await ui.choose({ title: "Changer de règles", message: "Le layout sera généré à nouveau avec ces règles ; les retouches seront perdues (Ctrl+Z pour revenir).", buttons: [{ id: "c", label: "Annuler" }, { id: "go", label: "Continuer", primary: true }] });
    if (r !== "go") return;
  }
  try { store.regenerate(store.cell.params, rules); ui.toast(`Règles « ${rules.name} » appliquées.`, { kind: "ok" }); }
  catch (e) { ui.toast(`Paramètres incompatibles avec ces règles :\n${(e as Error).message}`, { kind: "error" }); }
  params.sync();
}

async function main(): Promise<void> {
  const doc = await openDocument({ tool: "cmos-cells", toolName: "Cellules CMOS", suffix: SUFFIX, label: "Cellule CMOS", create });
  if (!doc) return;
  let cell;
  try { cell = parseCell(doc.text); }
  catch (e) {
    await ui.alertBox("Fichier illisible", `${doc.name} n'est pas une cellule valide.`, (e as Error).message);
    return;
  }

  shell_();
  const store = new Store(cell);
  const params = new ParamsPanel($("#params"), store);
  const renderLayers = layersPanel($("#layers"), store);
  const side = new SidePanel($("#right"), store);
  const canvas = new Canvas($("#ws"), store, (x, y) => {
    $("#st-pos").textContent = x === null ? "—" : `x ${Math.round(x!)} λ · y ${Math.round(y!)} λ`;
  });
  canvas.onView = z => { $("#zoom").textContent = `${Math.round(z * 12.5)} %`; };

  const setTool = (t: "select" | "rect") => {
    canvas.tool = t;
    for (const b of document.querySelectorAll<HTMLElement>("[data-tool]")) b.classList.toggle("on", b.dataset.tool === t);
  };
  const chrome = () => {
    const a = store.analysis, l = store.cell.layout;
    $("#doc").textContent = doc.name;
    $("#st-drc").innerHTML = a.drc.length ? `<b class="bad">DRC : ${a.drc.length} erreur(s)</b>` : `<b class="ok">DRC ✓</b>`;
    $("#st-edit").textContent = store.cell.edited ? "layout retouché" : "layout généré";
    $("#st-size").textContent = `${a.topology.name} · ${a.report.transistors} transistors · ${l.width} × ${l.height} λ = ${a.report.area} λ²`;
    $<HTMLButtonElement>("[data-a=undo]").disabled = !store.canUndo;
    $<HTMLButtonElement>("[data-a=redo]").disabled = !store.canRedo;
  };
  store.subscribe(docChanged => {
    if (docChanged) { doc.setText(store.text); params.refresh(); }
    canvas.render();
    renderLayers();
    side.render();
    chrome();
  });
  doc.onReload(text => {
    try { store.replace(parseCell(text)); params.sync(); canvas.fit(); }
    catch (e) { ui.toast(`Rechargement impossible — ${(e as Error).message}`, { kind: "error" }); }
  });

  // Barre d'outils.
  const pop = $(".menu .pop");
  document.addEventListener("click", e => {
    const t = e.target as HTMLElement;
    const tool = t.closest<HTMLElement>("[data-tool]")?.dataset.tool;
    if (tool) setTool(tool as "select" | "rect");
    const x = t.closest<HTMLElement>("[data-x]")?.dataset.x;
    if (x) { pop.hidden = true; void exportAs(x, store, doc); return; }
    const a = t.closest<HTMLElement>("[data-a]")?.dataset.a;
    if (a !== "export" && !t.closest(".menu")) pop.hidden = true;
    switch (a) {
      case "export": pop.hidden = !pop.hidden; break;
      case "undo": store.undo(); params.sync(); break;
      case "redo": store.redo(); params.sync(); break;
      case "fit": canvas.fit(); break;
      case "zoom+": canvas.zoomBy(1.25); break;
      case "zoom-": canvas.zoomBy(0.8); break;
      case "generate": void params.generate(); break;
      case "rules": void loadRules(store, params); break;
    }
  });

  // Clavier.
  addEventListener("keydown", e => {
    if (isTyping(e) || document.querySelector(".fx-back")) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    let handled = true;
    if (mod && k === "z" && !e.shiftKey) { store.undo(); params.sync(); }
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { store.redo(); params.sync(); }
    else if (mod && k === "a") { store.selection = new Set(store.cell.layout.shapes.filter(s => !store.hidden.has(s.layer)).map(s => s.id)); store.changed(); }
    else if (mod && k === "d" && store.selection.size) {
      const sel = store.selected, ids: string[] = [];
      store.editLayout(sh => { for (const s of sel) { const id = `s${sh.length + 1 + ids.length}`; ids.push(id); sh.push({ ...s, id, x: s.x + 2, y: s.y + 2 }); } });
      store.selection = new Set(ids); store.changed();
    }
    else if (mod) handled = false;
    else if (k === "v") setTool("select");
    else if (k === "r") setTool("rect");
    else if (k === "f") canvas.fit();
    else if (k === "delete" || k === "backspace") deleteSelection(store);
    else if (k === "escape") { if (store.selection.size) { store.selection.clear(); store.changed(); } else setTool("select"); }
    else if (k.startsWith("arrow") && store.selection.size) {
      const step = e.shiftKey ? 5 : 1, ids = store.selection;
      const dx = k === "arrowleft" ? -step : k === "arrowright" ? step : 0, dy = k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
      store.editLayout(sh => sh.map(s => (ids.has(s.id) ? { ...s, x: s.x + dx, y: s.y + dy } : s)));
    }
    else if (k === "+" || k === "=") canvas.zoomBy(1.25);
    else if (k === "-") canvas.zoomBy(0.8);
    else handled = false;
    if (handled) e.preventDefault();
  });

  setTool("select");
  side.render();
  chrome();
  requestAnimationFrame(() => canvas.fit());
}

main().catch(e => {
  console.error("[cmos]", e);
  void ui.alertBox("Cellules CMOS n'a pas pu démarrer", String((e as Error).stack ?? e));
});
