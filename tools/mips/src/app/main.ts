/** Fenêtre « Atelier MIPS32 » dans Fabric : édite un fichier `.asm`, l'assemble et l'exécute. */

import { hexImage } from "../core/assembler.ts";
import { EXAMPLES } from "../core/examples.ts";
import { parseSource, writeSource } from "../core/source.ts";
import { fs, openDocument, path, saveDialog, shell, ui, type DocumentSession } from "../../../../sdk/index.ts";
import { Drawer } from "./drawer.ts";
import { Console, Inspector, Reference } from "./panels.ts";
import { Runner } from "./runner.ts";
import { Store } from "./store.ts";
import { TableView } from "./table.ts";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** Réglages d'affichage gardés d'une fois sur l'autre. */
const prefs = {
  get: (key: string) => { try { return localStorage.getItem(`mips.${key}`); } catch { return null; } },
  set: (key: string, value: string) => { try { localStorage.setItem(`mips.${key}`, value); } catch { /* stockage indisponible */ } }
};

function buildShell(): void {
  $("#app").innerHTML = `
    <header id="top">
      <span class="isle name"><span class="logo" role="link" tabindex="0" aria-label="Retour au lanceur"><i></i>MIPS32</span><span class="doc" id="doc"></span></span>
      <div class="isle">
      <button class="icon" data-view="left" title="Afficher ou masquer les instructions (Ctrl+B)">◧</button>
      <div class="menu"><button data-menu="file">Fichier ▾</button>
        <div class="ctxmenu" hidden>
          <button data-a="new">Nouveau<kbd>Ctrl+N</kbd></button>
          <button data-a="open">Ouvrir…<kbd>Ctrl+O</kbd></button>
          <button data-a="save">Enregistrer<kbd>Ctrl+S</kbd></button>
          <button data-a="saveas">Enregistrer sous…<kbd>Ctrl+Maj+S</kbd></button>
          <hr>
          <button data-a="hex-code">Exporter le code (.hex)</button>
          <button data-a="hex-data">Exporter les données (.hex)</button>
          <hr>
          <label class="check" title="Met en colonnes le fichier enregistré"><input type="checkbox" id="aligned"> Aligner les colonnes du fichier</label>
        </div>
      </div>
      <button class="icon" data-a="undo" title="Annuler (Ctrl+Z)">↶</button>
      <button class="icon" data-a="redo" title="Rétablir (Ctrl+Y)">↷</button>
      </div>
      <div class="isle">
      <button class="p" data-a="run" title="Exécuter (F5)">▶ Exécuter</button>
      <button class="icon" data-a="back" title="Reculer d'une instruction (Maj+F7)">◂</button>
      <button data-a="step" title="Une instruction (F7)">Pas à pas</button>
      <button data-a="stop" title="Arrêter (Échap)">Stop</button>
      <button data-a="reset" title="Réassembler et revenir au début (F6)">Reset</button>
      <label class="check" title="L'instruction qui suit un branchement est toujours exécutée"><input type="checkbox" id="delay"> Delay slot</label>
      </div>
      <span class="grow"></span>
      <div class="isle">
      <button data-view="focus" title="Le chronogramme du pipeline en plein écran (F8)">⤢ Pipeline</button>
      <button class="icon" data-view="right" title="Afficher ou masquer les registres et la console (Ctrl+Alt+B)">◨</button>
      </div>
    </header>
    <aside id="panel"></aside>
    <main id="ws">
      <div class="rowbar">
        <button data-a="above" title="Insérer une ligne au-dessus (Maj+Entrée)">+ Dessus</button>
        <button data-a="below" title="Insérer une ligne en dessous (Ctrl+Entrée)">+ Dessous</button>
        <button data-a="append" title="Ajouter une ligne à la fin">+ Fin</button>
        <span class="sep"></span>
        <button data-a="duplicate" title="Ctrl+D (les lignes sélectionnées)">Dupliquer</button>
        <button class="icon" data-a="up" title="Monter (Alt+↑)">↑</button>
        <button class="icon" data-a="down" title="Descendre (Alt+↓)">↓</button>
        <button data-a="remove" title="Ctrl+Suppr">Supprimer</button>
        <span class="grow"></span>
        <button data-a="breakpoint" title="F9, ou double-clic sur le numéro">● Point d'arrêt</button>
      </div>
      <div class="table sheet"></div>
      <div class="splitter" role="separator" aria-orientation="horizontal" title="Glisser pour redimensionner"></div>
      <div class="drawer sheet"></div>
    </main>
    <aside id="props"><div class="inspector"></div><div class="console"></div></aside>
    <div class="vsplit" data-side="left" title="Glisser pour redimensionner, double-clic pour masquer"></div>
    <div class="vsplit" data-side="right" title="Glisser pour redimensionner, double-clic pour masquer"></div>
    <footer id="status"><span id="st-pos"></span><span id="st-run" class="grow"></span><span>F5 exécuter · F7 pas à pas · ⇧F7 reculer · F6 reset · F9 point d'arrêt · Échap stop</span></footer>`;
}

async function exportHex(kind: "code" | "data", runner: Runner, doc: DocumentSession): Promise<void> {
  if (!runner.ensure()) return;
  const program = runner.program!;
  if (kind === "data" && !program.data.length) { ui.toast("Aucune donnée à exporter (pas de section .data).", { kind: "warn" }); return; }
  const file = kind === "code" ? "programme.hex" : "donnees.hex";
  const target = await saveDialog({ title: "Exporter en hexadécimal (un mot de 32 bits par ligne)", defaultPath: path.join(doc.dir, file), filters: [{ name: "Fichier hex ($readmemh)", extensions: ["hex"] }] });
  if (!target) return;
  try {
    await fs.writeText(target, hexImage(program, kind));
    ui.toast(`${path.basename(target)} exporté.`, { kind: "ok", actions: shell.actions(target) });
  } catch (e) {
    ui.toast(`Échec de l'export — ${(e as Error).message ?? e}`, { kind: "error" });
  }
}

type Side = "left" | "right";

/** Panneaux latéraux : largeur à la souris, masquage, et mode « pipeline » qui ne garde que le chronogramme. */
function panels(showPipeline: () => void): (view: Side | "focus") => void {
  const app = $("#app");
  const variable = { left: "--lw", right: "--rw" } as const;
  const hidden = { left: prefs.get("left.hidden") === "oui", right: prefs.get("right.hidden") === "oui" };
  let focus = false;
  const apply = () => {
    for (const side of ["left", "right"] as const) {
      const off = focus || hidden[side];
      const width = Number(prefs.get(`${side}.width`));
      if (off) app.style.setProperty(variable[side], "0px");
      else if (width) app.style.setProperty(variable[side], `${Math.min(width, innerWidth * .45)}px`);
      else app.style.removeProperty(variable[side]);
      app.classList.toggle(`no-${side}`, off);
      $(`[data-view=${side}]`).setAttribute("aria-pressed", String(!off));
    }
    app.classList.toggle("focus", focus);
    $("[data-view=focus]").setAttribute("aria-pressed", String(focus));
  };
  const toggle = (view: Side | "focus") => {
    if (view === "focus") { focus = !focus; if (focus) showPipeline(); }
    else {
      hidden[view] = focus ? false : !hidden[view];
      focus = false;
      prefs.set(`${view}.hidden`, hidden[view] ? "oui" : "non");
    }
    apply();
  };
  for (const b of app.querySelectorAll<HTMLElement>("[data-view]")) b.onclick = () => toggle(b.dataset.view as Side | "focus");
  for (const handle of app.querySelectorAll<HTMLElement>(".vsplit")) {
    const side = handle.dataset.side as Side;
    handle.ondblclick = () => toggle(side);
    handle.onpointerdown = e => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const from = e.clientX, width = $(side === "left" ? "#panel" : "#props").offsetWidth;
      handle.onpointermove = m => {
        const delta = side === "left" ? m.clientX - from : from - m.clientX;
        prefs.set(`${side}.width`, String(Math.round(Math.max(160, width + delta))));
        apply();
      };
      handle.onpointerup = () => { handle.onpointermove = null; };
    };
  }
  addEventListener("resize", apply);
  apply();
  return toggle;
}

/** Hauteur du tiroir, réglable à la souris. */
function splitter(handle: HTMLElement, drawer: HTMLElement): void {
  const apply = (h: number) => { drawer.style.height = `${Math.round(Math.max(90, Math.min(h, $("#ws").clientHeight - 60)))}px`; };
  apply(Number(prefs.get("drawer")) || 220);
  handle.addEventListener("pointerdown", e => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const from = e.clientY, height = drawer.offsetHeight;
    const move = (m: PointerEvent) => apply(height + from - m.clientY);
    const up = (u: PointerEvent) => {
      move(u);
      handle.removeEventListener("pointermove", move);
      prefs.set("drawer", String(drawer.offsetHeight));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
  });
  addEventListener("resize", () => apply(drawer.offsetHeight));
}

async function main(): Promise<void> {
  const doc = await openDocument({
    tool: "mips", suffix: ".asm", label: "Fichier assembleur", also: [".s", ".txt"], autosave: true,
    create: async template => {
      const example = EXAMPLES.find(e => e.id === template);
      return { text: example?.source ?? "", name: example?.id ?? "programme" };
    }
  });
  if (!doc) return;

  buildShell();
  const store = new Store(parseSource(doc.text));
  store.aligned = prefs.get("aligned") !== "non";
  // Tant que le tableau est celui du fichier ouvert, on garde son texte exact (mise en forme comprise).
  let opened: { content: string; text: string } | null = { content: store.content(), text: doc.text };
  const syncDocument = () => doc.setText(opened && store.content() === opened.content ? opened.text : writeSource(store.rows, store.aligned));

  const table = new TableView($(".table"), store);
  const terminal = new Console($(".console"));
  let drawnAt = 0;
  const runner: Runner = new Runner(store, terminal, {
    changed: running => {
      chrome();
      // Pendant une exécution continue, les panneaux suivent sans freiner le calcul.
      if (running && performance.now() - drawnAt < 100) return;
      drawnAt = performance.now();
      inspector.render();
      drawer.drawPipeline(running);
      table.showExec(runner.line, true);
    },
    failed: row => table.focus(row, 1, "all")
  });
  terminal.onAnswer = text => runner.answer(text);
  const inspector = new Inspector($(".inspector"), runner, store, kind => void exportHex(kind, runner, doc));
  new Reference($("#panel"), mnemonic => table.setMnemonic(mnemonic));
  const branches = prefs.get("branches");
  const drawer = new Drawer($(".drawer"), store, runner, {
    value: { depth: prefs.get("depth") === "7" ? 7 : 5, ways: prefs.get("ways") === "2" ? 2 : 1, branches: branches === "taken" || branches === "nottaken" ? branches : "run" },
    changed: ({ depth, ways, branches }) => { prefs.set("depth", String(depth)); prefs.set("ways", String(ways)); prefs.set("branches", branches); }
  });

  function chrome(): void {
    $("#doc").textContent = doc!.name;
    const { row, col } = store.cursor;
    $("#st-pos").textContent = `Ligne ${row + 1}/${store.rows.length} · ${["Label", "Opcode", "Paramètres", "Commentaires"][col]}`;
    const status = $("#st-run");
    status.textContent = runner.status.text;
    status.title = runner.status.text;
    status.classList.toggle("bad", runner.status.error);
    $<HTMLButtonElement>("[data-a=undo]").disabled = !store.canUndo;
    $<HTMLButtonElement>("[data-a=redo]").disabled = !store.canRedo;
    $<HTMLButtonElement>("[data-a=run]").disabled = runner.running;
    $<HTMLButtonElement>("[data-a=step]").disabled = runner.running;
    $<HTMLButtonElement>("[data-a=back]").disabled = !runner.canBack;
    $<HTMLButtonElement>("[data-a=stop]").disabled = !runner.running;
  }

  store.subscribe(change => {
    if (change === "rows") table.render();
    if (change === "rows" || change === "text") {
      syncDocument();
      drawer.drawPreview();
      runner.sourceChanged();
      if (drawer.branches !== "run") drawer.drawPipeline();
    }
    if (change === "marks" || change === "cursor") table.marks();
    if (change === "cursor") drawer.highlight();
    chrome();
  });
  doc.onReload(text => {
    const lines = parseSource(text);
    opened = null;
    store.load(lines);
    opened = { content: store.content(), text };
    syncDocument();
  });

  const delay = $<HTMLInputElement>("#delay"), aligned = $<HTMLInputElement>("#aligned");
  delay.checked = runner.delaySlot = prefs.get("delay") === "oui";
  delay.addEventListener("change", () => {
    runner.delaySlot = delay.checked;
    prefs.set("delay", delay.checked ? "oui" : "non");
    if (runner.sim) runner.reset(); else drawer.drawPipeline();
  });
  aligned.checked = store.aligned;
  aligned.addEventListener("change", () => {
    store.aligned = aligned.checked;
    prefs.set("aligned", aligned.checked ? "oui" : "non");
    // Changer la mise en forme modifie le fichier à enregistrer.
    opened = null;
    syncDocument();
    drawer.drawPreview();
  });

  const menu = $(".menu .ctxmenu");
  const actions: Record<string, () => unknown> = {
    new: () => doc.openNew(),
    open: () => doc.openOther(),
    save: () => doc.save(),
    saveas: async () => { if (await doc.saveAs()) chrome(); },
    "hex-code": () => exportHex("code", runner, doc),
    "hex-data": () => exportHex("data", runner, doc),
    undo: () => { store.undo(); table.focus(store.cursor.row, store.cursor.col); },
    redo: () => { store.redo(); table.focus(store.cursor.row, store.cursor.col); },
    run: () => runner.run(),
    step: () => runner.step(),
    back: () => runner.back(),
    stop: () => runner.stop(),
    reset: () => runner.reset(),
    above: () => table.insert(store.cursor.row),
    below: () => table.insert(store.cursor.row + 1),
    append: () => table.insert(store.rows.length),
    duplicate: () => table.duplicateRows(),
    up: () => table.moveRows(-1),
    down: () => table.moveRows(1),
    remove: () => table.removeRows(),
    breakpoint: () => store.toggleBreakpoint(store.cursor.row)
  };
  document.addEventListener("click", e => {
    const t = e.target as HTMLElement;
    if (t.closest(".menu .check")) return;
    if (t.closest("[data-menu]")) { menu.hidden = !menu.hidden; return; }
    menu.hidden = true;
    const a = t.closest<HTMLElement>("[data-a]")?.dataset.a;
    if (a) void actions[a]?.();
  });
  // Les boutons de ligne ne prennent pas le focus à la case en cours.
  $(".rowbar").addEventListener("mousedown", e => e.preventDefault());

  // Raccourcis valables partout dans la fenêtre (en capture : F5 ne doit pas recharger la page).
  addEventListener("keydown", e => {
    if (document.querySelector(".fx-back")) return;
    const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    let action: string | null = null;
    if (e.key === "F5") action = "run";
    else if (e.key === "F6") action = "reset";
    else if (e.key === "F7") action = e.shiftKey ? "back" : "step";
    else if (e.key === "F9") action = "breakpoint";
    else if (e.key === "F8") { e.preventDefault(); view("focus"); return; }
    else if (mod && key === "b") { e.preventDefault(); view(e.altKey ? "right" : "left"); return; }
    else if (mod && !e.altKey && key === "z") action = e.shiftKey ? "redo" : "undo";
    else if (mod && !e.altKey && key === "y") action = "redo";
    else if (e.key === "Escape") {
      if (!menu.hidden) menu.hidden = true;
      else if (!table.closeMenu()) runner.stop();
      return;
    }
    // Dans le filtre et les autres champs, Ctrl+Z reste celui du champ.
    if (!action || ((action === "undo" || action === "redo") && (e.target as HTMLElement).closest("input:not([data-col])"))) return;
    e.preventDefault();
    e.stopPropagation();
    void actions[action]!();
  }, true);

  splitter($(".splitter"), $(".drawer"));
  const view = panels(() => drawer.show("pipeline"));
  drawer.show("preview");
  chrome();
  table.focus(0, 0);
}

main().catch(e => {
  console.error("[mips]", e);
  void ui.alertBox("L'atelier MIPS32 n'a pas pu démarrer", String((e as Error).stack ?? e));
});
