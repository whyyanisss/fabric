/** Fenêtre « Caches et mémoire » dans Fabric : étudie un fichier `*.cache.json`. */

import { parseDocument, serializeDocument } from "../core/document.ts";
import { EXAMPLES } from "../core/examples.ts";
import { fs, openDialog, openDocument, path, ui } from "../../../../sdk/index.ts";
import { Form } from "./form.ts";
import { number } from "./format.ts";
import { Side } from "./side.ts";
import { State } from "./state.ts";
import { View } from "./view.ts";

const SUFFIX = ".cache.json";
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

async function create(): Promise<{ text: string; name: string } | null> {
  const id = await ui.pick({ title: "Nouvelle étude", items: EXAMPLES.map(({ id, label, description }) => ({ id, label, description })) });
  const example = EXAMPLES.find(e => e.id === id);
  return example ? { text: serializeDocument(example.make()), name: example.name } : null;
}

function buildShell(): void {
  $("#app").innerHTML = `
    <header id="top">
      <span class="logo"><i></i>CACHES</span>
      <span class="doc" id="doc"></span>
      <span class="sep"></span>
      <div class="menu"><button data-menu>Fichier ▾</button>
        <div class="ctxmenu" hidden>
          <button data-a="new">Nouveau<kbd>Ctrl+N</kbd></button>
          <button data-a="open">Ouvrir…<kbd>Ctrl+O</kbd></button>
          <button data-a="save">Enregistrer<kbd>Ctrl+S</kbd></button>
          <button data-a="saveas">Enregistrer sous…<kbd>Ctrl+Maj+S</kbd></button>
          <button data-a="import">Importer un programme .asm…</button>
        </div>
      </div>
      <span class="sep"></span>
      <button class="icon" data-a="start" title="Revenir au début (Origine)">⏮</button>
      <button class="icon" data-a="previous" title="Accès précédent (←)">◀</button>
      <button class="p" data-a="next" title="Accès suivant (→ ou F7)">Suivant ▶</button>
      <button data-a="miss" title="Avancer jusqu'au prochain défaut (F8)">Prochain défaut</button>
      <button data-a="all" title="Rejouer toute la trace (F5)">Tout rejouer</button>
      <input type="range" id="slider" min="0" value="0" aria-label="Position dans la trace">
      <span id="position"></span>
    </header>
    <aside id="panel"></aside>
    <main id="ws"></main>
    <aside id="props"></aside>
    <footer id="status"><span id="st-trace"></span><span id="st-warn" class="grow"></span><span>← → accès · F8 prochain défaut · F5 tout · Origine début</span></footer>`;
}

async function main(): Promise<void> {
  let side: Side | null = null;
  // Avant tout enregistrement, la source en cours de saisie est prise en compte.
  const doc = await openDocument({ tool: "caches", toolName: "Caches et mémoire", suffix: SUFFIX, label: "Étude de cache", create, flush: () => side?.flush() });
  if (!doc) return;
  let parsed;
  try { parsed = parseDocument(doc.text); }
  catch (e) {
    await ui.alertBox("Fichier illisible", `${doc.name} n'est pas une étude valide.`, (e as Error).message);
    return;
  }

  buildShell();
  const state = new State(parsed);

  async function importProgram(): Promise<void> {
    const file = await openDialog({ defaultPath: doc!.dir, filters: [{ name: "Programme assembleur", extensions: ["asm", "s", "txt"] }] });
    if (!file || Array.isArray(file)) return;
    try {
      const program = await fs.readText(file);
      state.setSource({ source: "program", program });
      ui.toast(`${path.basename(file)} importé (copie dans l'étude).`, { kind: "ok" });
    } catch (e) { ui.toast(`Import impossible — ${(e as Error).message}`, { kind: "error" }); }
  }

  const form = new Form($("#panel"), state, { importProgram: () => void importProgram() });
  const view = new View($("#ws"), state);
  const panel = side = new Side($("#props"), state);
  const slider = $<HTMLInputElement>("#slider");

  function chrome(): void {
    const { machine, trace, error } = state, total = trace.accesses.length;
    $("#doc").textContent = doc!.name;
    slider.max = String(total);
    slider.value = String(machine.position);
    $("#position").textContent = `${number(machine.position)} / ${number(total)}`;
    $("#st-trace").textContent = state.doc.source === "program" ? `${number(trace.instructions)} instructions · ${number(total)} accès` : `${number(total)} accès`;
    const warn = $("#st-warn");
    warn.textContent = error ? `${error.row === null ? "" : `Ligne ${error.row + 1} : `}${error.message}` : trace.warning ?? "";
    warn.title = warn.textContent;
    for (const a of ["start", "previous"]) $<HTMLButtonElement>(`[data-a=${a}]`).disabled = machine.position === 0;
    for (const a of ["next", "miss", "all"]) $<HTMLButtonElement>(`[data-a=${a}]`).disabled = machine.position >= total;
  }

  state.subscribe(change => {
    if (change !== "position") {
      doc.setText(serializeDocument(state.doc));
      form.render();
    }
    view.render(change);
    panel.render(change);
    chrome();
  });
  doc.onReload(text => {
    try { state.replace(parseDocument(text)); }
    catch (e) { ui.toast(`Rechargement impossible — ${(e as Error).message}`, { kind: "error" }); }
  });

  const actions: Record<string, () => unknown> = {
    new: () => doc.openNew(),
    open: () => doc.openOther(),
    save: () => doc.save(),
    saveas: async () => { if (await doc.saveAs()) chrome(); },
    import: importProgram,
    start: () => state.move(m => m.seek(0)),
    previous: () => state.move(m => m.previous()),
    next: () => state.move(m => m.next()),
    miss: () => {
      let found = false;
      state.move(m => { found = m.nextMiss(); });
      if (!found) ui.toast("Plus aucun défaut jusqu'à la fin de la trace.");
    },
    all: () => state.move(m => m.seek(state.trace.accesses.length))
  };
  const run = (name: string) => { panel.flush(); void actions[name]!(); };

  const menu = $(".menu .ctxmenu");
  document.addEventListener("click", e => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-menu]")) { menu.hidden = !menu.hidden; return; }
    menu.hidden = true;
    const a = t.closest<HTMLElement>("[data-a]")?.dataset.a;
    if (a) run(a);
  });

  // Le curseur peut bouger plus vite que l'affichage : un seul rejeu par image.
  let wanted: number | null = null;
  slider.addEventListener("input", () => {
    const first = wanted === null;
    wanted = Number(slider.value);
    if (first) requestAnimationFrame(() => {
      const position = wanted!;
      wanted = null;
      state.move(m => m.seek(position));
    });
  });

  addEventListener("keydown", e => {
    if (document.querySelector(".fx-back") || e.ctrlKey || e.metaKey || e.altKey) return;
    let action = ({ F5: "all", F7: "next", F8: "miss" } as Record<string, string>)[e.key];
    // Les flèches restent aux champs et aux listes quand on s'en sert.
    if (!action && !(e.target as HTMLElement).closest("input, textarea, select")) {
      action = ({ ArrowRight: "next", ArrowLeft: "previous", Home: "start", End: "all" } as Record<string, string>)[e.key];
    }
    if (e.key === "Escape") menu.hidden = true;
    if (!action) return;
    e.preventDefault();
    if (!$<HTMLButtonElement>(`[data-a=${action}]`).disabled) run(action);
  }, true);
  view.render("source");
  panel.render("source");
  chrome();
  if (!state.doc.program && state.doc.source === "program") panel.showSource();
}

main().catch(e => {
  console.error("[caches]", e);
  void ui.alertBox("Caches et mémoire n'a pas pu démarrer", String((e as Error).stack ?? e));
});
