import type { FontSet } from "../../core/text/fonts.ts";
import type { SceneItem } from "../../core/scene/scene.ts";
import { SAMPLE_ASM, asmPipeScene, createAsmPipe, depthOf, fitAsmPipe, scheduleOf, summary, type AsmPipeProps } from "../../core/asmpipe/asmpipe.ts";
import { readAsm } from "../../../../mips/src/core/schedule.ts";
import { Store } from "../../../../mips/src/app/store.ts";
import { TableView } from "../../../../mips/src/app/table.ts";
import { emptyLine, writeSource, type Line } from "../../../../mips/src/core/source.ts";
import { itemInner } from "../canvas/render.ts";

/**
 * Fenêtre « Pipeline assembleur » : le tableau de l'Atelier MIPS32 (le même module, donc les mêmes gestes), les
 * réglages au-dessus, et à droite le schéma qui sera posé sur la page. Rien ne change dans le document avant « Générer ».
 */

export interface AsmEditorOptions {
  fonts: FontSet;
  props: AsmPipeProps;
  /** Schéma à créer (sinon : à mettre à jour). */
  create: boolean;
  /** Largeur de la page (mm), pour prévenir quand le schéma déborde. */
  pageWidth: number;
  apply(props: AsmPipeProps): void;
}

const MIN_ROWS = 10;
const KEEP = ["keyup", "copy", "cut", "paste", "contextmenu", "dblclick", "pointerdown"] as const;

const choices = (name: string, list: [string, string][], value: string) =>
  `<div class="ae-seg" data-set="${name}">${list.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${l}</button>`).join("")}</div>`;
const check = (name: string, label: string, on: boolean) => `<label><input type="checkbox" data-set="${name}"${on ? " checked" : ""}> ${label}</label>`;

const padded = (lines: readonly Line[]): Line[] => {
  const out = [...lines];
  while (out.length < MIN_ROWS) out.push(emptyLine());
  return out;
};

export function openAsmEditor(opts: AsmEditorOptions): void {
  if (document.querySelector(".ae-back")) return;
  const p: AsmPipeProps = { depth: 5, ways: 1, taken: false, delaySlot: true, arrows: false, stats: true, cell: 8, ...opts.props };
  p.dependencies = p.dependencies === "nobypass" ? "nobypass" : "bypass";
  const store = new Store(padded(readAsm(p.source)));
  const source = () => writeSource(store.rows, true).trimEnd();
  const result = (): AsmPipeProps => ({ ...p, source: source() });
  const initial = JSON.stringify(result());
  let leaving = false;
  const opener = document.activeElement as HTMLElement | null;

  const back = document.createElement("div");
  back.className = "ae-back";
  back.innerHTML = `<div class="ae" role="dialog" aria-modal="true" aria-label="Pipeline assembleur" tabindex="-1">
    <header><h6>Pipeline assembleur</h6>
      ${choices("depth", [["5", "5 étages"], ["7", "7 étages"]], String(p.depth))}
      ${choices("ways", [["1", "Scalaire"], ["2", "Superscalaire ×2"]], String(p.ways))}
      ${choices("dependencies", [["bypass", "Avec bypass"], ["nobypass", "Sans bypass"]], p.dependencies)}
      ${choices("taken", [["no", "Branchements non pris"], ["yes", "Pris"]], p.taken ? "yes" : "no")}
      ${check("delaySlot", "Delay slot", p.delaySlot!)}
      ${check("arrows", "Flèches", p.arrows!)}
      ${check("stats", "Cycles et CPI", p.stats!)}
      <label>Case <input type="number" data-set="cell" min="4" max="20" step="0.5" value="${p.cell}"> mm</label>
    </header>
    <div class="ae-main">
      <div class="ae-code">
        <div class="ae-rowbar">
          <button type="button" data-do="above" title="Maj+Entrée">+ Au-dessus</button>
          <button type="button" data-do="below" title="Ctrl+Entrée">+ En dessous</button>
          <button type="button" data-do="duplicate" title="Ctrl+D (les lignes sélectionnées)">Dupliquer</button>
          <button type="button" data-do="up" title="Monter (Alt+↑)">↑</button>
          <button type="button" data-do="down" title="Descendre (Alt+↓)">↓</button>
          <button type="button" data-do="remove" title="Ctrl+Suppr">Supprimer</button>
          <button type="button" data-do="undo" title="Annuler (Ctrl+Z)">↶</button>
          <button type="button" data-do="redo" title="Rétablir (Ctrl+Y)">↷</button>
          <button type="button" data-do="sample">Exemple</button>
        </div>
        <div class="ae-table"></div>
      </div>
      <div class="ae-view"><div class="ae-paper"></div></div>
    </div>
    <footer><span class="ae-info" aria-live="polite"></span>
      <button type="button" data-do="cancel">Annuler</button>
      <button type="button" class="p" data-do="ok">${opts.create ? "Générer le schéma" : "Mettre à jour"} <kbd>F5</kbd></button>
    </footer></div>`;
  document.body.append(back);

  const root = back.firstElementChild as HTMLElement;
  const paper = root.querySelector<HTMLElement>(".ae-paper")!;
  const info = root.querySelector<HTMLElement>(".ae-info")!;
  const ok = root.querySelector<HTMLButtonElement>('[data-do="ok"]')!;
  const table = new TableView(root.querySelector<HTMLElement>(".ae-table")!, store, { breakpoints: false, menuHost: root });

  const preview = () => {
    leaving = false;
    const seven = root.querySelector<HTMLButtonElement>('[data-set="depth"] [data-v="7"]')!;
    seven.disabled = p.ways === 2;
    seven.title = p.ways === 2 ? "Le superscalaire SS2 a 5 étages" : "";
    root.querySelectorAll<HTMLButtonElement>('[data-set="depth"] button').forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === String(depthOf(p)))));
    const props = result(), run = scheduleOf(props);
    ok.disabled = !run.slots.length;
    const o = createAsmPipe("", 0, 0, opts.fonts, props.source);
    o.props = { ...props };
    fitAsmPipe(o, opts.fonts);
    const scene = asmPipeScene(o, opts.fonts);
    const item = { id: "preview", kind: "asmpipe", x: 0, y: 0, w: o.w, h: o.h, rot: 0, linear: false, paths: scene.paths, fragments: scene.fragments } as unknown as SceneItem;
    paper.innerHTML = `<svg viewBox="-2 -2 ${o.w + 4} ${o.h + 4}" width="${(o.w + 4) * 4.4}">${itemInner(item)}</svg>`;
    const notes = [run.instructions ? summary(props, run) : "Écrivez au moins une instruction.", run.note ?? ""];
    if (o.w > opts.pageWidth) notes.push(`plus large que la page (${Math.round(o.w)} mm) : réduisez la case`);
    info.textContent = notes.filter(Boolean).join(" — ");
  };

  store.subscribe(change => {
    if (change === "rows") {
      table.render();
      // Déplacer une ligne qui avait le curseur le fait perdre : il revient dans le tableau (après l'opération en cours).
      queueMicrotask(() => { if (back.isConnected && !root.contains(document.activeElement)) table.focus(store.cursor.row, store.cursor.col); });
    } else table.marks();
    if (change === "rows" || change === "text") preview();
  });

  const life = new AbortController();
  const close = () => { life.abort(); table.destroy(); back.remove(); opener?.focus?.(); };
  const cancel = () => {
    // Du code modifié ne se perd pas sur une seule touche : il faut confirmer.
    if (!leaving && JSON.stringify(result()) !== initial) {
      leaving = true;
      info.textContent = "Modifications non appliquées : Échap ou « Annuler » encore une fois pour les abandonner.";
      return;
    }
    close();
  };
  const submit = () => { if (ok.disabled) return; const out = result(); close(); opts.apply(out); };

  const actions: Record<string, () => void> = {
    above: () => table.insert(store.cursor.row, 1),
    below: () => table.insert(store.cursor.row + 1, 1),
    duplicate: () => table.duplicateRows(),
    up: () => table.moveRows(-1),
    down: () => table.moveRows(1),
    remove: () => table.removeRows(),
    undo: () => store.undo(),
    redo: () => store.redo(),
    sample: () => { store.load(padded(readAsm(SAMPLE_ASM))); table.focus(0, 1); },
    ok: submit,
    cancel
  };

  // Rien de ce qui se passe ici ne doit atteindre la page : Suppr, Ctrl+Z ou coller agiraient sur le dessin.
  for (const type of KEEP) root.addEventListener(type, e => e.stopPropagation());
  // La barre de lignes ne prend pas le curseur : ses boutons agissent sur la case ou la sélection en cours.
  root.querySelector(".ae-rowbar")!.addEventListener("mousedown", e => e.preventDefault());

  // Échap ferme d'abord le menu du clic droit, même quand le tableau a sa propre action sur cette touche.
  root.addEventListener("keydown", e => {
    if (e.key === "Escape" && table.closeMenu()) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  const shortcut = (e: KeyboardEvent) => {
    // Le tableau a déjà traité la touche (Entrée, flèches, Échap sur un numéro…).
    if (e.defaultPrevented || e.isComposing) return;
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, key = e.key.toLowerCase();
    if (e.key === "Escape") { e.preventDefault(); cancel(); }
    else if (e.key === "F5") { e.preventDefault(); submit(); }
    else if (mod && (key === "z" || key === "y")) { e.preventDefault(); actions[key === "y" || e.shiftKey ? "redo" : "undo"]!(); }
  };
  root.addEventListener("keydown", e => { e.stopPropagation(); shortcut(e); });
  // Curseur sorti de la fenêtre : la touche reste pour elle, jamais pour le dessin derrière.
  addEventListener("keydown", e => {
    if (root.contains(e.target as Node)) return;
    e.stopImmediatePropagation();
    root.focus();
    shortcut(e);
  }, { capture: true, signal: life.signal });

  root.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || b.disabled) return;
    const set = b.parentElement?.dataset.set;
    if (set) {
      const v = b.dataset.v!;
      if (set === "depth") p.depth = v === "7" ? 7 : 5;
      else if (set === "ways") p.ways = v === "2" ? 2 : 1;
      else if (set === "taken") p.taken = v === "yes";
      else p.dependencies = v === "nobypass" ? "nobypass" : "bypass";
      b.parentElement!.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      preview();
      return;
    }
    actions[b.dataset.do ?? ""]?.();
  });

  root.addEventListener("change", e => {
    const t = e.target as HTMLInputElement, set = t.dataset.set;
    if (set === "delaySlot") p.delaySlot = t.checked;
    else if (set === "arrows") p.arrows = t.checked;
    else if (set === "stats") p.stats = t.checked;
    else if (set === "cell") { p.cell = Math.max(4, Math.min(20, t.valueAsNumber || 8)); t.value = String(p.cell); }
    else return;
    preview();
  });

  preview();
  table.focus(0, 1);
}
